-- Add the service model used by the application and protect direct Supabase
-- booking writes with the same tenant, slot, resource, and capacity rules.

create type public.service_status as enum ('active', 'inactive');

create table public.services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  description text,
  duration_minutes integer not null default 30 check (duration_minutes between 5 and 480),
  capacity integer not null default 1 check (capacity > 0),
  price_cents integer check (price_cents is null or price_cents >= 0),
  status public.service_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, name)
);

create table public.resource_services (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.resources(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (resource_id, service_id)
);

alter table public.slots add column service_id uuid references public.services(id);
alter table public.bookings add column service_id uuid references public.services(id);
alter table public.queue_entries add column service_id uuid references public.services(id);
alter table public.service_sessions add column service_id uuid references public.services(id);

create index service_business_status_idx on public.services (business_id, status);
create index resource_service_service_idx on public.resource_services (service_id);
create index slots_service_idx on public.slots (service_id);
create index bookings_service_idx on public.bookings (service_id);
create index queue_service_idx on public.queue_entries (service_id, status);
create index session_service_idx on public.service_sessions (service_id, started_at);

alter table public.services enable row level security;
alter table public.resource_services enable row level security;

create policy "services_public_read" on public.services for select
  using (status = 'active' and exists (
    select 1 from public.businesses b where b.id = business_id and b.is_active
  ));
create policy "services_member_manage" on public.services for all
  using (private.is_business_member(business_id))
  with check (private.is_business_member(business_id));

create policy "resource_services_public_read" on public.resource_services for select
  using (exists (
    select 1
    from public.resources r
    join public.services s on s.id = service_id
    join public.businesses b on b.id = r.business_id
    where r.id = resource_id and r.is_public and s.status = 'active' and b.is_active
  ));
create policy "resource_services_member_manage" on public.resource_services for all
  using (exists (
    select 1 from public.resources r
    where r.id = resource_id and private.is_business_member(r.business_id)
  ))
  with check (exists (
    select 1 from public.resources r
    where r.id = resource_id and private.is_business_member(r.business_id)
  ));

create or replace function private.validate_resource_service_business()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  resource_business_id uuid;
  service_business_id uuid;
begin
  select business_id into resource_business_id from public.resources where id = new.resource_id;
  select business_id into service_business_id from public.services where id = new.service_id;
  if resource_business_id is null or service_business_id is null or resource_business_id <> service_business_id then
    raise exception 'Resource and service must belong to the same business' using errcode = '23514';
  end if;
  if auth.uid() is not null and not private.is_business_member(resource_business_id) then
    raise exception 'You are not a member of this business' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger resource_service_business_guard
  before insert or update of resource_id, service_id on public.resource_services
  for each row execute function private.validate_resource_service_business();

create or replace function private.validate_booking_capacity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  booking_resource public.resources%rowtype;
  booking_slot public.slots%rowtype;
  overlapping_bookings integer;
begin
  if auth.uid() is not null
    and new.customer_id <> auth.uid()
    and not private.is_business_member(new.business_id) then
    raise exception 'You are not authorized to create this booking' using errcode = '42501';
  end if;

  if new.status not in ('pending', 'confirmed') then
    return new;
  end if;

  select * into booking_resource
    from public.resources
    where id = new.resource_id and business_id = new.business_id
    for update;
  if not found or booking_resource.status in ('offline', 'maintenance') then
    raise exception 'Resource is not available for booking' using errcode = '23514';
  end if;

  select * into booking_slot
    from public.slots
    where id = new.slot_id
    for update;
  if not found
    or booking_slot.business_id <> new.business_id
    or booking_slot.resource_id <> new.resource_id
    or booking_slot.status <> 'available'
    or booking_slot.starts_at <> new.starts_at
    or booking_slot.ends_at <> new.ends_at
    or (booking_slot.service_id is not null and booking_slot.service_id is distinct from new.service_id)
    or not exists (select 1 from public.businesses b where b.id = new.business_id and b.is_active) then
    raise exception 'Booking slot is no longer available' using errcode = '23514';
  end if;

  if new.service_id is not null and (
    not exists (
      select 1 from public.services s
      where s.id = new.service_id and s.business_id = new.business_id and s.status = 'active'
    )
    or not exists (
      select 1 from public.resource_services rs
      where rs.resource_id = new.resource_id and rs.service_id = new.service_id
    )
  ) then
    raise exception 'Service is not available for this resource' using errcode = '23514';
  end if;

  select count(*) into overlapping_bookings
    from public.bookings b
    where b.resource_id = new.resource_id
      and b.status in ('pending', 'confirmed')
      and b.starts_at < new.ends_at
      and b.ends_at > new.starts_at
      and (tg_op <> 'UPDATE' or b.id <> new.id);

  if overlapping_bookings >= least(booking_slot.capacity, booking_resource.capacity) then
    raise exception 'Booking capacity has been reached' using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger booking_capacity_guard
  before insert or update of business_id, resource_id, service_id, slot_id, status, starts_at, ends_at
  on public.bookings
  for each row execute function private.validate_booking_capacity();

drop policy if exists "bookings_customer_create" on public.bookings;
create policy "bookings_customer_create" on public.bookings for insert
  with check (
    customer_id = auth.uid()
    and exists (select 1 from public.businesses b where b.id = business_id and b.is_active)
  );

drop policy if exists "slots_public_read" on public.slots;
create policy "slots_public_read" on public.slots for select
  using (status = 'available' and exists (
    select 1 from public.businesses b where b.id = business_id and b.is_active
  ) or private.is_business_member(business_id));

revoke all on function private.validate_resource_service_business() from public, anon, authenticated;
revoke all on function private.validate_booking_capacity() from public, anon, authenticated;
