import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  CalendarClock,
  CircleDot,
  Link2,
  Loader2,
  Plus,
  Settings2,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { startLogin } from "@/const";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { ServiceIntakeEditor } from "@/components/ServiceIntakeEditor";
import { Brand } from "@/components/CustomerNav";
import { ThemeControl } from "@/components/ThemeControl";
import { MerchantSectionNavigation, merchantSections, merchantSectionHref } from "@/components/MerchantSectionNavigation";
import type { ServiceIntakeField } from "../../../shared/types";
import { getBusinessPreset } from "@shared/businessPresets";

type ServiceForm = {
  name: string;
  description: string;
  durationMinutes: number;
  bufferMinutes: number;
  capacity: number;
  priceCents: string;
  intakeFields: ServiceIntakeField[];
};
const emptyService: ServiceForm = {
  name: "",
  description: "",
  durationMinutes: 30,
  bufferMinutes: 0,
  capacity: 1,
  priceCents: "",
  intakeFields: [],
};

export default function MerchantServices() {
  const { user, isAuthenticated, loading } = useAuth();
  const [, setLocation] = useLocation();
  const businesses = trpc.businesses.mine.useQuery(undefined, {
    enabled: isAuthenticated,
  });
  const [chosenBusiness, setChosenBusiness] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get("businessId")
  );
  const businessId =
    chosenBusiness ?? businesses.data?.[0]?.business.id ?? null;
  const activeBusiness = businesses.data?.find(item => item.business.id === businessId)?.business ?? businesses.data?.[0]?.business;
  const preset = getBusinessPreset(activeBusiness?.preset);
  const catalog = trpc.services.list.useQuery(
    { businessId: businessId ?? "" },
    { enabled: Boolean(businessId) }
  );
  const resources = trpc.resources.list.useQuery(
    { businessId: businessId ?? "" },
    { enabled: Boolean(businessId) }
  );
  const utils = trpc.useUtils();
  const [serviceForm, setServiceForm] = useState<ServiceForm>(emptyService);
  const [editingTiming, setEditingTiming] = useState<{ serviceId: string; durationMinutes: number; bufferMinutes: number } | null>(null);
  const [editingIntake, setEditingIntake] = useState<{ serviceId: string; fields: ServiceIntakeField[] } | null>(null);
  const [assignment, setAssignment] = useState({
    serviceId: "",
    resourceId: "",
  });
  const [slot, setSlot] = useState({
    serviceId: "",
    resourceId: "",
    date: "",
    time: "09:00",
    endTime: "10:00",
    blocked: false,
  });
  const refresh = () => {
    if (!businessId) return;
    void Promise.all([
      utils.services.list.invalidate({ businessId }),
      utils.resources.list.invalidate({ businessId }),
      utils.businesses.get.invalidate({ businessId }),
      utils.slots.listPublic.invalidate(),
    ]);
  };
  const createService = trpc.services.create.useMutation({
    onSuccess: service => {
      toast.success(`${service.name} is ready to assign.`);
      setServiceForm(emptyService);
      refresh();
    },
    onError: error => toast.error(error.message),
  });
  const updateService = trpc.services.update.useMutation({
    onSuccess: () => {
      toast.success("Service updated.");
      setEditingIntake(null);
      refresh();
    },
    onError: error => toast.error(error.message),
  });
  const assignService = trpc.services.assignResource.useMutation({
    onSuccess: () => {
      toast.success("Service assigned to resource.");
      setAssignment({ serviceId: "", resourceId: "" });
      refresh();
    },
    onError: error => toast.error(error.message),
  });
  const publishSlot = trpc.slots.create.useMutation({
    onSuccess: (_createdSlot, input) => {
      toast.success(input.status === "blocked" ? "Unavailable time blocked." : "Service-specific booking slot published.");
      setSlot({ serviceId: "", resourceId: "", date: "", time: "09:00", endTime: "10:00", blocked: false });
      refresh();
    },
    onError: error => toast.error(error.message),
  });
  const resourceIdsByService = useMemo(() => {
    const mapped = new Map<string, string[]>();
    catalog.data?.assignments.forEach(({ service, resource }) =>
      mapped.set(service.id, [...(mapped.get(service.id) ?? []), resource.id])
    );
    return mapped;
  }, [catalog.data?.assignments]);
  const eligibleResources =
    resources.data?.filter(resource =>
      resourceIdsByService.get(slot.serviceId)?.includes(resource.id)
    ) ?? [];
  const selectedSlotService = catalog.data?.services.find(
    service => service.id === slot.serviceId
  );

  if (loading || businesses.isLoading)
    return (
      <div className="grid min-h-screen place-items-center mesh-bg" role="status" aria-live="polite">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
        <span className="sr-only">Loading services workspace</span>
      </div>
    );
  if (!isAuthenticated) return <Gate />;
  if (businesses.isError && !businesses.data) return <div className="grid min-h-screen place-items-center mesh-bg p-5"><section role="alert" className="surface-card max-w-md rounded-2xl p-6"><h1 className="text-lg font-bold">Services could not load</h1><p className="mt-2 text-sm text-muted-foreground">{businesses.error.message}</p><Button className="mt-4" onClick={() => void businesses.refetch()}>Try again</Button></section></div>;
  if (!businessId) return <NoBusiness />;

  return (
    <div className="queue-stage-color-scope merchant-workspace-layout min-h-screen overflow-x-clip bg-background">
      <div className="flex min-h-screen">
        <aside className="merchant-rail hidden w-[17.5rem] shrink-0 border-r p-4 lg:sticky lg:top-0 lg:flex lg:h-screen lg:self-start lg:flex-col lg:overflow-y-auto">
          <Brand href="/merchant" />
          <div className="mt-8">
            <p className="px-3 text-[10px] font-extrabold uppercase tracking-[.16em] text-muted-foreground">Operations console</p>
            <div className="mt-3"><MerchantSectionNavigation activeSection="services" businessId={businessId} showAdmin={user?.role === "admin"} /></div>
          </div>
          <div className="surface-card mt-auto rounded-[1.3rem] p-4">
            <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-muted-foreground">Active business</p>
            <p className="mt-2 truncate text-sm font-bold">{businesses.data?.find(item => item.business.id === businessId)?.business.name}</p>
            <select aria-label="Select active business" value={businessId} onChange={event => {
              const nextBusinessId = event.target.value;
              setChosenBusiness(nextBusinessId);
              const url = new URL(window.location.href);
              url.searchParams.set("businessId", nextBusinessId);
              window.history.replaceState(null, "", url);
            }} className="field-polish mt-3 w-full border bg-background px-3 py-2 text-xs font-bold">
              {businesses.data?.map(({ business }) => <option key={business.id} value={business.id}>{business.name}</option>)}
            </select>
            <Button asChild variant="ghost" size="sm" className="mt-3 w-full"><Link href="/">Customer view</Link></Button>
          </div>
        </aside>
        <main className="merchant-content-shell min-w-0 flex-1">
          <header className="sticky top-0 z-40 border-b bg-background/80 px-4 py-3 backdrop-blur-xl sm:px-6 lg:flex lg:h-[4.5rem] lg:items-center lg:justify-between lg:px-8 lg:py-0">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 lg:hidden">
              <Brand href="/merchant" />
              <div className="flex items-center gap-2">
                <ThemeControl iconOnly />
                <Button asChild variant="outline" size="sm"><Link href="/merchant">Overview</Link></Button>
              </div>
              <select aria-label="Select merchant section" className="field-polish col-span-2 w-full border bg-card px-3 py-2 text-sm font-bold" value="services" onChange={event => setLocation(merchantSectionHref(event.target.value as typeof merchantSections[number]["id"], businessId))}>
                {merchantSections.filter(item => item.id !== "admin" || user?.role === "admin").map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </div>
            <div className="hidden lg:block">
              <p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-primary">Merchant workspace</p>
              <h1 className="mt-0.5 text-sm font-bold">Services and resource coverage</h1>
            </div>
            <div className="hidden items-center gap-3 lg:flex">
              <span className="text-sm font-bold">{user?.name ?? "Merchant"}</span>
              <ThemeControl />
              <Button asChild variant="outline" size="sm"><Link href="/merchant">Back to overview</Link></Button>
            </div>
          </header>
          <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
        <section className="flex flex-col gap-3 rounded-[1.35rem] border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-bold">{businesses.data?.find(item => item.business.id === businessId)?.business.name}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Services, resource coverage, and slots are isolated to this
              business record.
            </p>
          </div>
        </section>
        <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(20rem,.85fr)]">
          <section className="surface-card rounded-[1.55rem] p-5 sm:p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-bold">Service catalog</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Only active services become customer-visible.
                </p>
              </div>
              <Badge variant="secondary">
                {catalog.data?.services.length ?? 0} saved
              </Badge>
            </div>
            <div className="mt-5 space-y-3">
              {catalog.isLoading ? (
                <div className="h-32 animate-pulse rounded-xl bg-muted" />
              ) : catalog.isError && !catalog.data ? (
                <div role="alert" className="rounded-xl border border-destructive/35 bg-destructive/5 p-4">
                  <p className="text-sm font-bold">Service catalog could not load.</p>
                  <p className="mt-1 text-sm text-muted-foreground">{catalog.error.message}</p>
                  <Button className="mt-3" size="sm" variant="outline" onClick={() => void catalog.refetch()}>Retry catalog</Button>
                </div>
              ) : catalog.data?.services.length ? (
                catalog.data.services.map(service => (
                  <article
                    key={service.id}
                    className="rounded-xl border bg-background/55 p-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-bold">{service.name}</p>
                          <Badge
                            variant={
                              service.status === "active"
                                ? "default"
                                : "secondary"
                            }
                            className="capitalize"
                          >
                            {service.status}
                          </Badge>
                        </div>
                        {service.description ? (
                          <p className="mt-2 text-sm leading-6 text-muted-foreground">
                            {service.description}
                          </p>
                        ) : null}
                        <p className="mt-3 text-xs font-bold uppercase tracking-[.12em] text-muted-foreground">
                          {service.durationMinutes} min{preset.id === "RESTAURANT" || preset.id === "CLINIC" || preset.id === "SALON" ? ` + ${service.bufferMinutes} min buffer` : ""} · capacity{" "}
                          {service.capacity}
                          {service.priceCents !== null
                            ? ` · ₹${(service.priceCents / 100).toFixed(2)}`
                            : ""}
                        </p>
                        <p className="mt-2 text-xs text-muted-foreground">
                          Resources:{" "}
                          {catalog.data.assignments
                            .filter(
                              ({ service: assigned }) =>
                                assigned.id === service.id
                            )
                            .map(({ resource }) => resource.name)
                            .join(", ") || "Not assigned yet"}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => setEditingTiming(current => current?.serviceId === service.id ? null : { serviceId: service.id, durationMinutes: service.durationMinutes, bufferMinutes: service.bufferMinutes })}>{editingTiming?.serviceId === service.id ? "Close timing" : "Edit timing"}</Button>
                      <Button size="sm" variant="outline" onClick={() => setEditingIntake(current => current?.serviceId === service.id ? null : { serviceId: service.id, fields: service.intakeFields ?? [] })}>
                        {editingIntake?.serviceId === service.id ? "Close form" : `Customer form (${service.intakeFields?.length ?? 0})`}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        loading={updateService.isPending}
                        onClick={() =>
                          updateService.mutate({
                            businessId,
                            serviceId: service.id,
                            changes: {
                              status:
                                service.status === "active"
                                  ? "inactive"
                                  : "active",
                            },
                          })
                        }
                      >
                        {service.status === "active"
                          ? "Deactivate"
                          : "Activate"}
                      </Button>
                      </div>
                    </div>
                    {editingTiming?.serviceId === service.id ? <div className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border bg-secondary/25 p-3"><Field label="Duration (minutes)"><Input type="number" min="5" max="480" value={editingTiming.durationMinutes} onChange={event => setEditingTiming({ ...editingTiming, durationMinutes: Number(event.target.value) })} /></Field>{preset.id === "RESTAURANT" || preset.id === "CLINIC" || preset.id === "SALON" ? <Field label="Buffer (minutes)"><Input type="number" min="0" max="240" value={editingTiming.bufferMinutes} onChange={event => setEditingTiming({ ...editingTiming, bufferMinutes: Number(event.target.value) })} /></Field> : null}<Button size="sm" loading={updateService.isPending} onClick={() => updateService.mutate({ businessId, serviceId: service.id, changes: { durationMinutes: editingTiming.durationMinutes, bufferMinutes: editingTiming.bufferMinutes } }, { onSuccess: () => setEditingTiming(null) })}>Save timing</Button></div> : null}
                    {editingIntake?.serviceId === service.id ? <div className="mt-4 space-y-3"><ServiceIntakeEditor fields={editingIntake.fields} onChange={fields => setEditingIntake({ serviceId: service.id, fields })} /><Button size="sm" loading={updateService.isPending} onClick={() => updateService.mutate({ businessId, serviceId: service.id, changes: { intakeFields: editingIntake.fields } })}>Save customer form</Button></div> : null}
                  </article>
                ))
              ) : (
                <div className="empty-illustration rounded-xl border border-dashed bg-secondary/25 p-7 text-center text-sm leading-6 text-muted-foreground">
                  No services are configured yet. Add a genuine offering before
                  publishing service-specific slots.
                </div>
              )}
            </div>
          </section>
          <aside className="space-y-6">
            <form
              className="surface-card rounded-[1.55rem] p-5"
              onSubmit={event => {
                event.preventDefault();
                createService.mutate({
                  businessId,
                  service: {
                    name: serviceForm.name,
                    description: serviceForm.description || undefined,
                    durationMinutes: serviceForm.durationMinutes,
                    bufferMinutes: serviceForm.bufferMinutes,
                    capacity: serviceForm.capacity,
                    priceCents: serviceForm.priceCents
                      ? Number(serviceForm.priceCents)
                      : undefined,
                    intakeFields: serviceForm.intakeFields,
                  },
                });
              }}
            >
              <PanelTitle
                icon={Plus}
                title={`Add ${preset.serviceLabel.toLowerCase().replace(/s$/, "")}`}
                detail="Choose a suggestion or enter your own. Save to create the real customer-visible service."
              />
              <div className="mt-5 grid gap-3">
                {preset.suggestedServices.length ? <div className="flex flex-wrap gap-2" aria-label="Suggested service names">{preset.suggestedServices.map(name => <button key={name} type="button" onClick={() => setServiceForm(current => ({ ...current, name }))} className="rounded-full border bg-secondary/50 px-3 py-1.5 text-xs font-semibold hover:border-primary/45 hover:bg-primary/5">{name}</button>)}</div> : null}
                <Field label="Name">
                  <Input
                    required
                    className="field-polish"
                    value={serviceForm.name}
                    onChange={event =>
                      setServiceForm({
                        ...serviceForm,
                        name: event.target.value,
                      })
                    }
                    placeholder="Service name"
                  />
                </Field>
                <Field label="Description">
                  <Textarea
                    className="field-polish min-h-20"
                    value={serviceForm.description}
                    onChange={event =>
                      setServiceForm({
                        ...serviceForm,
                        description: event.target.value,
                      })
                    }
                    placeholder="What this service includes"
                  />
                </Field>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Field label="Minutes">
                    <Input
                      required
                      min="5"
                      max="480"
                      className="field-polish"
                      type="number"
                      value={serviceForm.durationMinutes}
                      onChange={event =>
                        setServiceForm({
                          ...serviceForm,
                          durationMinutes: Number(event.target.value),
                        })
                      }
                    />
                  </Field>
                  {preset.id === "RESTAURANT" || preset.id === "CLINIC" || preset.id === "SALON" ? <Field label="Buffer minutes"><Input min="0" max="240" className="field-polish" type="number" value={serviceForm.bufferMinutes} onChange={event => setServiceForm({ ...serviceForm, bufferMinutes: Number(event.target.value) })} /></Field> : null}
                  <Field label="Capacity">
                    <Input
                      required
                      min="1"
                      max="100"
                      className="field-polish"
                      type="number"
                      value={serviceForm.capacity}
                      onChange={event =>
                        setServiceForm({
                          ...serviceForm,
                          capacity: Number(event.target.value),
                        })
                      }
                    />
                  </Field>
                  <Field label="Price (paise)">
                    <Input
                      min="0"
                      className="field-polish"
                      type="number"
                      value={serviceForm.priceCents}
                      onChange={event =>
                        setServiceForm({
                          ...serviceForm,
                          priceCents: event.target.value,
                        })
                      }
                    />
                  </Field>
                </div>
                <ServiceIntakeEditor
                  fields={serviceForm.intakeFields}
                  onChange={intakeFields =>
                    setServiceForm({ ...serviceForm, intakeFields })
                  }
                />
                <Button loading={createService.isPending}>
                  {createService.isPending ? "Saving service…" : "Save service"}
                </Button>
              </div>
            </form>
            <form
              className="surface-card rounded-[1.55rem] p-5"
              onSubmit={event => {
                event.preventDefault();
                assignService.mutate({ businessId, ...assignment });
              }}
            >
              <PanelTitle
                icon={Link2}
                title={preset.id === "CLINIC" ? "Assign professionals and rooms" : preset.id === "SALON" ? "Assign staff and resources" : "Assign resource coverage"}
                detail={preset.id === "CLINIC" ? "Assign eligible doctors. Assign a room only when every appointment for this service needs one." : preset.id === "SALON" ? "Assign eligible stylists and any resource required for each appointment." : "Allow an owned resource to serve a real service."}
              />
              <div className="mt-5 grid gap-3">
                <ServiceSelect
                  services={catalog.data?.services ?? []}
                  value={assignment.serviceId}
                  onChange={serviceId =>
                    setAssignment({ ...assignment, serviceId })
                  }
                />
                <select
                  required
                  aria-label="Select resource"
                  className="field-polish border bg-background px-3 py-2.5 text-sm font-bold"
                  value={assignment.resourceId}
                  onChange={event =>
                    setAssignment({
                      ...assignment,
                      resourceId: event.target.value,
                    })
                  }
                >
                  <option value="">Select a resource</option>
                  {resources.data?.map(resource => (
                    <option key={resource.id} value={resource.id}>
                      {resource.name}{preset.id === "CLINIC" ? resource.specialty ? ` · Professional · ${resource.specialty}` : " · Required room/equipment" : ""}
                    </option>
                  ))}
                </select>
                <Button loading={assignService.isPending}>
                  {assignService.isPending
                    ? "Assigning…"
                    : "Assign service to resource"}
                  <CircleDot className="h-4 w-4" />
                </Button>
              </div>
            </form>
            <form
              className="surface-card rounded-[1.55rem] p-5"
              onSubmit={event => {
                event.preventDefault();
                const startsAt = new Date(`${slot.date}T${slot.time}:00`);
                const duration = (selectedSlotService?.durationMinutes ?? 30) + (preset.id === "RESTAURANT" || preset.id === "CLINIC" || preset.id === "SALON" ? selectedSlotService?.bufferMinutes ?? 0 : 0);
                const endsAt = slot.blocked ? new Date(`${slot.date}T${slot.endTime}:00`) : new Date(startsAt.getTime() + duration * 60_000);
                if (endsAt <= startsAt) { toast.error("Choose an end time after the start time."); return; }
                publishSlot.mutate({
                  businessId,
                  resourceId: slot.resourceId,
                  serviceId: slot.serviceId,
                  startsAt,
                  endsAt,
                  capacity: selectedSlotService?.capacity ?? 1,
                  status: slot.blocked ? "blocked" : "available",
                });
              }}
            >
              <PanelTitle
                icon={CalendarClock}
                title={slot.blocked ? "Block an unavailable time" : "Publish service slot"}
                detail={preset.id === "SALON" ? "Publish staff times and required resource availability, or block a staff/resource period." : preset.id === "CLINIC" ? "Publish provider appointment times, and room times when rooms are required." : "Make a persisted service bookable on an assigned resource."}
              />
              {resources.isError && !resources.data ? <div role="alert" className="mt-4 rounded-xl border border-destructive/35 bg-destructive/5 p-3 text-sm"><p className="font-bold">Resources could not load.</p><p className="mt-1 text-muted-foreground">{resources.error.message}</p><Button className="mt-3" size="sm" variant="outline" onClick={() => void resources.refetch()}>Retry resources</Button></div> : null}
              <div className="mt-5 grid gap-3">
                <ServiceSelect
                  services={catalog.data?.services ?? []}
                  value={slot.serviceId}
                  onChange={serviceId =>
                    setSlot({ ...slot, serviceId, resourceId: "" })
                  }
                />
                <select
                  required
                  aria-label="Select assigned resource"
                  className="field-polish border bg-background px-3 py-2.5 text-sm font-bold"
                  value={slot.resourceId}
                  onChange={event =>
                    setSlot({ ...slot, resourceId: event.target.value })
                  }
                  disabled={!slot.serviceId}
                >
                  <option value="">
                    {slot.serviceId
                      ? "Select an assigned resource"
                      : "Select a service first"}
                  </option>
                  {eligibleResources.map(resource => (
                    <option key={resource.id} value={resource.id}>
                      {resource.name}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    required
                    className="field-polish"
                    type="date"
                    value={slot.date}
                    onChange={event =>
                      setSlot({ ...slot, date: event.target.value })
                    }
                  />
                  <Input
                    required
                    className="field-polish"
                    type="time"
                    value={slot.time}
                    onChange={event =>
                      setSlot({ ...slot, time: event.target.value })
                    }
                  />
                </div>
                {preset.id === "SALON" ? <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={slot.blocked} onChange={event => setSlot({ ...slot, blocked: event.target.checked })} />Block unavailable time instead of publishing it</label> : null}
                {preset.id === "SALON" && slot.blocked ? <label className="grid gap-2 text-sm font-semibold">Unavailable until<Input required className="field-polish" type="time" value={slot.endTime} onChange={event => setSlot({ ...slot, endTime: event.target.value })} /></label> : null}
                <Button
                  loading={publishSlot.isPending}
                  disabled={!slot.serviceId || !slot.resourceId}
                >
                  {publishSlot.isPending
                    ? "Publishing slot…"
                    : slot.blocked ? "Block this time" : "Publish service slot"}
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </form>
          </aside>
        </div>
          </div>
      </main>
      </div>
    </div>
  );
}

function Gate() {
  return (
    <div className="grid min-h-screen place-items-center mesh-bg p-5">
      <section className="surface-card w-full max-w-md rounded-[1.8rem] p-7 text-center">
        <span className="signal-orb mx-auto h-12 w-12">
          <Settings2 className="h-5 w-5" />
        </span>
        <h1 className="display-font mt-5 text-3xl font-bold tracking-[-.05em]">
          Configure real services.
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Sign in to define services and connect them to resources in your
          authorized business.
        </p>
        <Button className="mt-6 w-full" onClick={startLogin}>
          Sign in to continue
        </Button>
      </section>
    </div>
  );
}
function NoBusiness() {
  return (
    <div className="grid min-h-screen place-items-center mesh-bg p-5">
      <section className="surface-card w-full max-w-md rounded-[1.8rem] p-7 text-center">
        <p className="text-sm font-bold">
          Create a business before configuring services.
        </p>
        <Button asChild className="mt-5">
          <Link href="/merchant">Open merchant workspace</Link>
        </Button>
      </section>
    </div>
  );
}
function PanelTitle({
  icon: Icon,
  title,
  detail,
}: {
  icon: typeof Plus;
  title: string;
  detail: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="signal-orb h-10 w-10">
        <Icon className="h-4 w-4" />
      </span>
      <div>
        <p className="font-bold">{title}</p>
        <p className="text-sm text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}
function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="grid gap-2">
      <Label>{label}</Label>
      {children}
    </label>
  );
}
function ServiceSelect({
  services,
  value,
  onChange,
}: {
  services: Array<{ id: string; name: string; status: "active" | "inactive" }>;
  value: string;
  onChange: (serviceId: string) => void;
}) {
  return (
    <select
      required
      aria-label="Select service"
      className="field-polish border bg-background px-3 py-2.5 text-sm font-bold"
      value={value}
      onChange={event => onChange(event.target.value)}
    >
      <option value="">Select a service</option>
      {services
        .filter(service => service.status === "active")
        .map(service => (
          <option key={service.id} value={service.id}>
            {service.name}
          </option>
        ))}
    </select>
  );
}
