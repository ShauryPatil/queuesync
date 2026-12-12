import { and, asc, avg, count, desc, eq, gt, gte, inArray, isNull, lt, lte, notInArray, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { nanoid } from "nanoid";
import { attachDatabasePool } from "@vercel/functions";
import {
  bookings,
  businesses,
  businessScheduleExceptions,
  businessMembers,
  eventLogs,
  notifications,
  profiles,
  queueEntries,
  resources,
  resourceSchedules,
  resourceServices,
  serviceSessions,
  services,
  slots,
  users,
  type InsertUser,
} from "../drizzle/schema.postgres";
import { calculateResourceUtilization, roundedMetric } from "./analytics-metrics";
import type { QueueStageColors } from "../shared/queueStageColors";
import type { BusinessPresetId } from "../shared/businessPresets";
import { DEFAULT_QUEUE_PRIORITIES } from "../shared/queuePriorities";
import type { QueuePriorityOption, ServiceIntakeField } from "../shared/types";
import { selectRestaurantTable } from "./restaurant-booking";
import { canTransitionBooking, type BookingLifecycleStatus } from "./booking-state";
import { businessDateKey, checkBookingAdvanceLimits, checkDatedBusinessExceptions, hasReachedDailyBookingLimit, isSlotWithinBusinessHoursAndExceptions, type BookingLimits } from "./business-scheduling";

let database: ReturnType<typeof drizzle> | null = null;
let pool: Pool | null = null;

class AtomicStartRollback extends Error {
  constructor(public readonly kind: "resource_unavailable" | "queue_changed") {
    super(kind);
  }
}

export async function getDb() {
  const connectionString = process.env.SUPABASE_DB_URL;
  if (!database && connectionString) {
    const caPath = process.env.SUPABASE_DB_CA_CERT;
    const ca = process.env.SUPABASE_DB_CA_CERT_PEM ?? (caPath ? readFileSync(path.resolve(process.cwd(), caPath), "utf8") : "");
    if (!ca) throw new Error("Set SUPABASE_DB_CA_CERT_PEM to the certificate contents or SUPABASE_DB_CA_CERT to a certificate file path.");
    pool = new Pool({ connectionString, ssl: { ca, rejectUnauthorized: true }, max: process.env.VERCEL === "1" ? 1 : 5 });
    if (process.env.VERCEL === "1") attachDatabasePool(pool);
    database = drizzle(pool);
  }
  return database;
}

export async function closeDb() {
  if (pool) await pool.end();
  pool = null;
  database = null;
}

async function requireDb() {
  const db = await getDb();
  if (!db) throw new Error("Database connection is unavailable.");
  return db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  const db = await requireDb();
  const values: InsertUser = { openId: user.openId, lastSignedIn: user.lastSignedIn ?? new Date() };
  const updates: Record<string, unknown> = { lastSignedIn: values.lastSignedIn };
  for (const field of ["name", "email", "loginMethod"] as const) {
    if (user[field] !== undefined) {
      values[field] = user[field];
      updates[field] = user[field];
    }
  }
  if (user.role !== undefined && user.role !== null) {
    values.role = user.role;
    updates.role = user.role;
  }
  await db.insert(users).values(values).onConflictDoUpdate({ target: users.openId, set: updates });
  const stored = (await db.select().from(users).where(eq(users.openId, user.openId)).limit(1))[0];
  if (stored) {
    if (stored.name) {
      await db.insert(profiles).values({ userId: stored.id, displayName: stored.name }).onConflictDoUpdate({ target: profiles.userId, set: { displayName: stored.name } });
    } else {
      // A missing name is normal for email/password signup. Create the profile
      // without a display name and preserve any name already set on conflict.
      await db.insert(profiles).values({ userId: stored.id }).onConflictDoNothing({ target: profiles.userId });
    }
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await requireDb();
  return (await db.select().from(users).where(eq(users.openId, openId)).limit(1))[0];
}

export async function getProfile(userId: number) {
  const db = await requireDb();
  return (await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1))[0];
}

export async function updateProfile(userId: number, changes: { displayName?: string; phone?: string }) {
  const db = await requireDb();
  await db.update(profiles).set(changes).where(eq(profiles.userId, userId));
  if (changes.displayName !== undefined) await db.update(users).set({ name: changes.displayName }).where(eq(users.id, userId));
  return getProfile(userId);
}

export async function deleteQueueSyncAccount(userId: number) {
  const db = await requireDb();
  const now = new Date();
  return db.transaction(async tx => {
    const ownedBusinesses = await tx.select({ id: businesses.id }).from(businesses).where(eq(businesses.ownerId, userId));
    const ownedBusinessIds = ownedBusinesses.map(({ id }) => id);

    const queueConditions = [and(eq(queueEntries.customerId, userId), inArray(queueEntries.status, ["waiting", "called"]))];
    if (ownedBusinessIds.length) {
      queueConditions.push(and(inArray(queueEntries.businessId, ownedBusinessIds), inArray(queueEntries.status, ["waiting", "called"])));
    }
    const cancelledQueueEntries = await tx.update(queueEntries).set({ status: "cancelled", activeKey: null, cancelledAt: now }).where(or(...queueConditions)).returning();

    const bookingConditions = [eq(bookings.customerId, userId)];
    if (ownedBusinessIds.length) bookingConditions.push(inArray(bookings.businessId, ownedBusinessIds));
    const cancelledBookings = await tx.update(bookings).set({ status: "cancelled", bookingCancelledAt: now, cancellationReason: "Account or business deletion" }).where(and(or(...bookingConditions), inArray(bookings.status, ["pending", "confirmed"]), gt(bookings.endsAt, now))).returning();

    for (const business of ownedBusinesses) {
      await tx.update(businesses).set({ name: "Deleted business", slug: `deleted-${business.id}`, category: "Other", description: null, address: null, area: null, phone: null, settings: null, isActive: "suspended" }).where(eq(businesses.id, business.id));
    }
    await tx.update(bookings).set({ notes: null }).where(eq(bookings.customerId, userId));
    await tx.update(queueEntries).set({ notes: null, intakeResponses: {} }).where(eq(queueEntries.customerId, userId));
    await tx.delete(notifications).where(eq(notifications.userId, userId));
    await tx.delete(profiles).where(eq(profiles.userId, userId));
    await tx.update(eventLogs).set({ actorId: null, metadata: null }).where(eq(eventLogs.actorId, userId));
    await tx.update(users).set({ openId: `deleted:${nanoid()}`, name: null, email: null, loginMethod: null }).where(eq(users.id, userId));

    return { cancelledBookings, cancelledQueueEntries, suspendedBusinessIds: ownedBusinessIds };
  });
}

export async function setUserRole(userId: number, role: "customer" | "merchant" | "admin") {
  const db = await requireDb();
  await db.update(users).set({ role }).where(eq(users.id, userId));
}

export async function getBusinessById(businessId: string) {
  const db = await requireDb();
  return (await db.select().from(businesses).where(eq(businesses.id, businessId)).limit(1))[0];
}

export async function getMember(businessId: string, userId: number) {
  const db = await requireDb();
  return (await db.select().from(businessMembers).where(and(eq(businessMembers.businessId, businessId), eq(businessMembers.userId, userId))).limit(1))[0];
}

export async function getBusinessMemberUserIds(businessId: string) {
  const db = await requireDb();
  return db.select({ userId: businessMembers.userId }).from(businessMembers).where(eq(businessMembers.businessId, businessId));
}

function scheduleIsOpenNow(schedule: { dayOfWeek: number; opensAt: string; closesAt: string; isOpen: "yes" | "no"; timezone: string }) {
  if (schedule.isOpen !== "yes") return false;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: schedule.timezone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const token = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  const weekday = ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as Record<string, number>)[token("weekday")];
  if (weekday !== schedule.dayOfWeek) return false;
  const now = Number(token("hour")) * 60 + Number(token("minute"));
  const [opensHour, opensMinute] = schedule.opensAt.split(":").map(Number);
  const [closesHour, closesMinute] = schedule.closesAt.split(":").map(Number);
  const opens = opensHour * 60 + opensMinute;
  const closes = closesHour * 60 + closesMinute;
  return closes >= opens ? now >= opens && now < closes : now >= opens || now < closes;
}

export async function listBusinesses(filters: { category?: string; query?: string; availableOnly?: boolean; openNow?: boolean }) {
  const db = await requireDb();
  const conditions = [eq(businesses.isActive, "active")];
  if (filters.category) conditions.push(eq(businesses.category, filters.category));
  const searchTerm = filters.query?.trim();
  if (searchTerm) {
    conditions.push(sql`position(lower(${searchTerm}) in lower(concat_ws(' ', ${businesses.name}, ${businesses.category}, ${businesses.area}, ${businesses.address}))) > 0`);
  }
  const rows = await db.select({ business: businesses, resourceCount: count(resources.id) }).from(businesses).leftJoin(resources, eq(resources.businessId, businesses.id)).where(and(...conditions)).groupBy(businesses.id).orderBy(asc(businesses.name));
  const candidateIds = rows.map(row => row.business.id);
  const openRows = filters.openNow && candidateIds.length ? await db.select({ businessId: resourceSchedules.businessId, dayOfWeek: resourceSchedules.dayOfWeek, opensAt: resourceSchedules.opensAt, closesAt: resourceSchedules.closesAt, isOpen: resourceSchedules.isOpen, timezone: businesses.timezone }).from(resourceSchedules).innerJoin(businesses, eq(businesses.id, resourceSchedules.businessId)).where(inArray(resourceSchedules.businessId, candidateIds)) : [];
  const openBusinessIds = new Set(openRows.filter(scheduleIsOpenNow).map(row => row.businessId));
  const timeFiltered = filters.openNow ? rows.filter(row => openBusinessIds.has(row.business.id)) : rows;
  if (!filters.availableOnly) return timeFiltered;
  if (!timeFiltered.length) return [];
  const availability = await db.select({ businessId: resources.businessId, available: count(resources.id) }).from(resources).where(and(eq(resources.status, "available"), inArray(resources.businessId, timeFiltered.map(row => row.business.id)))).groupBy(resources.businessId);
  const availableIds = new Set(availability.filter(row => Number(row.available) > 0).map(row => row.businessId));
  return timeFiltered.filter(row => availableIds.has(row.business.id));
}

export async function listBusinessResources(businessId: string, includePrivate = false) {
  const db = await requireDb();
  return db.select().from(resources).where(includePrivate ? eq(resources.businessId, businessId) : and(eq(resources.businessId, businessId), eq(resources.isPublic, "yes"))).orderBy(asc(resources.name));
}

export async function listBusinessServices(businessId: string, includeInactive = false) {
  const db = await requireDb();
  return db.select().from(services).where(includeInactive ? eq(services.businessId, businessId) : and(eq(services.businessId, businessId), eq(services.status, "active"))).orderBy(asc(services.name));
}

export async function getBusinessService(businessId: string, serviceId: string, includeInactive = false) {
  const db = await requireDb();
  const conditions = [eq(services.id, serviceId), eq(services.businessId, businessId)];
  if (!includeInactive) conditions.push(eq(services.status, "active"));
  return (await db.select().from(services).where(and(...conditions)).limit(1))[0];
}

export async function listResourceServiceLinks(businessId: string) {
  const db = await requireDb();
  return db.select({ link: resourceServices, resource: resources, service: services }).from(resourceServices).innerJoin(resources, eq(resources.id, resourceServices.resourceId)).innerJoin(services, eq(services.id, resourceServices.serviceId)).where(eq(resources.businessId, businessId)).orderBy(asc(services.name), asc(resources.name));
}

export async function listPublicResourceServiceLinks(businessId: string) {
  const db = await requireDb();
  return db.select({ link: resourceServices, resource: resources, service: services })
    .from(resourceServices)
    .innerJoin(resources, eq(resources.id, resourceServices.resourceId))
    .innerJoin(services, eq(services.id, resourceServices.serviceId))
    .where(and(eq(resources.businessId, businessId), eq(resources.isPublic, "yes"), eq(services.status, "active")))
    .orderBy(asc(services.name), asc(resources.name));
}

export async function isResourceAssignedToService(resourceId: string, serviceId: string) {
  const db = await requireDb();
  return Boolean((await db.select({ id: resourceServices.id }).from(resourceServices).where(and(eq(resourceServices.resourceId, resourceId), eq(resourceServices.serviceId, serviceId))).limit(1))[0]);
}

export async function hasProfessionalForService(businessId: string, serviceId: string) {
  const db = await requireDb();
  const [match] = await db.select({ id: resourceServices.id }).from(resourceServices)
    .innerJoin(resources, eq(resources.id, resourceServices.resourceId))
    .where(and(eq(resources.businessId, businessId), eq(resources.isPublic, "yes"), notInArray(resources.status, ["offline", "maintenance"]), sql`${resources.specialty} IS NOT NULL`, eq(resourceServices.serviceId, serviceId)))
    .limit(1);
  return Boolean(match);
}

export const hasClinicProfessionalForService = hasProfessionalForService;

export async function hasAvailableProfessionalForServiceNow(businessId: string, serviceId: string) {
  const db = await requireDb();
  const professionals = await db.select({ id: resources.id }).from(resourceServices)
    .innerJoin(resources, eq(resources.id, resourceServices.resourceId))
    .where(and(eq(resources.businessId, businessId), eq(resources.isPublic, "yes"), eq(resources.status, "available"), sql`${resources.specialty} IS NOT NULL`, eq(resourceServices.serviceId, serviceId)));
  for (const professional of professionals) if (await isResourceOpenNow(businessId, professional.id)) return true;
  return false;
}

export async function createService(input: { businessId: string; name: string; description?: string; durationMinutes: number; bufferMinutes?: number; capacity: number; priceCents?: number; intakeFields?: ServiceIntakeField[] }) {
  const db = await requireDb();
  const serviceId = nanoid(20);
  await db.insert(services).values({ id: serviceId, ...input, status: "active" });
  return (await db.select().from(services).where(eq(services.id, serviceId)).limit(1))[0];
}

export async function updateService(serviceId: string, changes: Partial<{ name: string; description: string; durationMinutes: number; bufferMinutes: number; capacity: number; priceCents: number | null; status: "active" | "inactive"; intakeFields: ServiceIntakeField[] }>) {
  const db = await requireDb();
  await db.update(services).set(changes).where(eq(services.id, serviceId));
  return (await db.select().from(services).where(eq(services.id, serviceId)).limit(1))[0];
}

export async function assignServiceToResource(resourceId: string, serviceId: string) {
  const db = await requireDb();
  await db.insert(resourceServices).values({ resourceId, serviceId }).onConflictDoUpdate({ target: [resourceServices.resourceId, resourceServices.serviceId], set: { updatedAt: new Date() } });
  return (await db.select().from(resourceServices).where(and(eq(resourceServices.resourceId, resourceId), eq(resourceServices.serviceId, serviceId))).limit(1))[0];
}

export async function listBusinessSchedules(businessId: string) {
  const db = await requireDb();
  return db.select().from(resourceSchedules).where(eq(resourceSchedules.businessId, businessId)).orderBy(asc(resourceSchedules.dayOfWeek));
}

export async function listBusinessScheduleExceptions(businessId: string, from?: Date, to?: Date, includeInactive = true) {
  const db = await requireDb();
  const filters = [eq(businessScheduleExceptions.businessId, businessId)];
  if (!includeInactive) filters.push(eq(businessScheduleExceptions.isActive, "yes"));
  if (from) filters.push(gt(businessScheduleExceptions.endsAt, from));
  if (to) filters.push(lt(businessScheduleExceptions.startsAt, to));
  return db.select().from(businessScheduleExceptions).where(and(...filters)).orderBy(asc(businessScheduleExceptions.startsAt));
}

export async function createBusinessScheduleException(input: { businessId: string; kind: "closed" | "special_hours"; startsAt: Date; endsAt: Date; reason?: string; createdBy: number }) {
  const db = await requireDb();
  const id = nanoid(20);
  return db.transaction(async tx => {
    const [business] = await tx.select({ id: businesses.id }).from(businesses).where(eq(businesses.id, input.businessId)).for("update").limit(1);
    if (!business) return undefined;
    await tx.insert(businessScheduleExceptions).values({ id, ...input, isActive: "yes" });
    return (await tx.select().from(businessScheduleExceptions).where(eq(businessScheduleExceptions.id, id)).limit(1))[0];
  });
}

export async function deactivateBusinessScheduleException(businessId: string, exceptionId: string) {
  const db = await requireDb();
  return db.transaction(async tx => {
    const [business] = await tx.select({ id: businesses.id }).from(businesses).where(eq(businesses.id, businessId)).for("update").limit(1);
    if (!business) return undefined;
    await tx.update(businessScheduleExceptions).set({ isActive: "no", updatedAt: new Date() }).where(and(eq(businessScheduleExceptions.businessId, businessId), eq(businessScheduleExceptions.id, exceptionId), eq(businessScheduleExceptions.isActive, "yes")));
    return (await tx.select().from(businessScheduleExceptions).where(and(eq(businessScheduleExceptions.businessId, businessId), eq(businessScheduleExceptions.id, exceptionId))).limit(1))[0];
  });
}

function configuredBookingLimits(value: unknown): BookingLimits {
  if (!value || typeof value !== "object") return {};
  const record = value as Record<string, unknown>;
  const limits: BookingLimits = {};
  if (Number.isInteger(record.minimumAdvanceMinutes) && Number(record.minimumAdvanceMinutes) >= 0) limits.minimumAdvanceMinutes = Number(record.minimumAdvanceMinutes);
  if (Number.isInteger(record.maximumAdvanceDays) && Number(record.maximumAdvanceDays) >= 0) limits.maximumAdvanceDays = Number(record.maximumAdvanceDays);
  if (Number.isInteger(record.maximumBookingsPerCustomerPerDay) && Number(record.maximumBookingsPerCustomerPerDay) >= 1) limits.maximumBookingsPerCustomerPerDay = Number(record.maximumBookingsPerCustomerPerDay);
  return limits;
}

async function updateBusinessSettingsField(businessId: string, key: string, value: unknown) {
  const db = await requireDb();
  return db.transaction(async tx => {
    const [business] = await tx.select({ id: businesses.id, settings: businesses.settings }).from(businesses).where(eq(businesses.id, businessId)).for("update").limit(1);
    if (!business) return undefined;
    const settings = { ...(business.settings ?? {}), [key]: value };
    await tx.update(businesses).set({ settings, updatedAt: new Date() }).where(eq(businesses.id, businessId));
    return settings;
  });
}

export async function updateBusinessBookingLimits(businessId: string, limits: BookingLimits) {
  return updateBusinessSettingsField(businessId, "bookingLimits", limits);
}

export async function isBusinessOpenNow(businessId: string) {
  const business = await getBusinessById(businessId);
  if (!business) return false;
  const now = new Date();
  const exceptions = await listBusinessScheduleExceptions(businessId, new Date(now.getTime() - 2 * 86_400_000), new Date(now.getTime() + 2 * 86_400_000), false);
  const dated = checkDatedBusinessExceptions(exceptions, now, new Date(now.getTime() + 1), business.timezone);
  if (!dated.allowed) return false;
  if (dated.specialHoursOverride) return true;
  const schedules = await listBusinessSchedules(businessId);
  const hours = business.preset === "CLINIC" || business.preset === "SALON" ? schedules.filter(schedule => !schedule.resourceId) : schedules;
  return hours.some(schedule => scheduleIsOpenNow({ ...schedule, timezone: business.timezone }));
}

export async function isResourceOpenNow(businessId: string, resourceId: string) {
  const business = await getBusinessById(businessId);
  if (!business) return false;
  const now = new Date();
  const schedules = await listBusinessSchedules(businessId);
  const exceptions = await listBusinessScheduleExceptions(businessId, new Date(now.getTime() - 2 * 86_400_000), new Date(now.getTime() + 2 * 86_400_000), false);
  const dated = checkDatedBusinessExceptions(exceptions, now, new Date(now.getTime() + 1), business.timezone);
  if (!dated.allowed) return false;
  const resourceHours = schedules.filter(schedule => schedule.resourceId === resourceId);
  if (business.preset === "SALON" && !resourceHours.length) return false;
  const hours = resourceHours.length ? resourceHours : schedules.filter(schedule => !schedule.resourceId);
  const businessOpen = dated.specialHoursOverride || schedules.some(schedule => !schedule.resourceId && scheduleIsOpenNow({ ...schedule, timezone: business.timezone }));
  const resourceOpen = hours.some(schedule => scheduleIsOpenNow({ ...schedule, timezone: business.timezone }));
  return businessOpen && resourceOpen;
}

export async function listSlots(businessId: string, from: Date, to: Date, serviceId?: string, partySize = 1, diningSection?: string, professionalResourceId?: string) {
  const db = await requireDb();
  const conditions = [
    eq(slots.businessId, businessId),
    gte(slots.startsAt, from),
    lte(slots.endsAt, to),
    eq(slots.status, "available"),
    eq(resources.businessId, businessId),
    sql`((SELECT ${businesses.preset} FROM ${businesses} WHERE ${businesses.id} = ${slots.businessId}) <> 'RESTAURANT' OR ${resources.capacity} >= ${partySize})`,
    eq(resources.isPublic, "yes"),
    notInArray(resources.status, ["offline", "maintenance"]),
    sql`((SELECT ${businesses.preset} FROM ${businesses} WHERE ${businesses.id} = ${slots.businessId}) <> 'CLINIC' OR ${resources.specialty} IS NOT NULL)`,
    sql`((SELECT ${businesses.preset} FROM ${businesses} WHERE ${businesses.id} = ${slots.businessId}) <> 'SALON' OR ${resources.specialty} IS NOT NULL)`,
    sql`NOT EXISTS (SELECT 1 FROM ${slots} AS resource_block WHERE resource_block."resourceId" = ${slots.resourceId} AND resource_block."status" IN ('blocked', 'closed') AND resource_block."startsAt" < ${slots.endsAt} AND resource_block."endsAt" > ${slots.startsAt})`,
    sql`(
      SELECT COUNT(*)
      FROM ${bookings} AS existing_booking
      LEFT JOIN ${services} AS existing_service ON existing_service.id = existing_booking."serviceId"
      WHERE (existing_booking."resourceId" = ${slots.resourceId}
        OR ((SELECT ${businesses.preset} FROM ${businesses} WHERE ${businesses.id} = ${slots.businessId}) IN ('CLINIC', 'SALON') AND existing_booking."roomResourceId" = ${slots.resourceId}))
        AND existing_booking."status" IN ('pending', 'confirmed', 'arrived', 'seated')
        AND existing_booking."startsAt" < ${slots.endsAt} + (CASE WHEN (SELECT ${businesses.preset} FROM ${businesses} WHERE ${businesses.id} = ${slots.businessId}) IN ('RESTAURANT', 'CLINIC', 'SALON') THEN COALESCE((SELECT ${services.bufferMinutes} FROM ${services} WHERE ${services.id} = ${slots.serviceId}), 0) ELSE 0 END * interval '1 minute')
        AND existing_booking."endsAt" + (COALESCE(existing_service."bufferMinutes", 0) * interval '1 minute') > ${slots.startsAt}
    ) < CASE WHEN (SELECT ${businesses.preset} FROM ${businesses} WHERE ${businesses.id} = ${slots.businessId}) = 'RESTAURANT' THEN 1 ELSE LEAST(${slots.capacity}, ${resources.capacity}) END`,
    or(
      isNull(slots.serviceId),
      and(
        eq(services.businessId, businessId),
        eq(services.status, "active"),
        sql`((SELECT ${businesses.preset} FROM ${businesses} WHERE ${businesses.id} = ${slots.businessId}) NOT IN ('RESTAURANT', 'SALON') OR EXISTS (SELECT 1 FROM ${resourceServices} AS assigned_service WHERE assigned_service."resourceId" = ${slots.resourceId} AND assigned_service."serviceId" = ${slots.serviceId}))`,
      ),
    ),
    sql`(
      ${slots.endsAt} - ${slots.startsAt}
    ) >= CASE WHEN (SELECT ${businesses.preset} FROM ${businesses} WHERE ${businesses.id} = ${slots.businessId}) IN ('RESTAURANT', 'CLINIC', 'SALON') THEN (COALESCE(${services.durationMinutes}, 0) + COALESCE(${services.bufferMinutes}, 0)) * interval '1 minute' ELSE interval '0 minute' END`,
  ];
  if (serviceId) conditions.push(eq(slots.serviceId, serviceId));
  if (diningSection) conditions.push(eq(resources.diningSection, diningSection));
  if (professionalResourceId) conditions.push(eq(resources.id, professionalResourceId));
  conditions.push(sql`((SELECT ${businesses.preset} FROM ${businesses} WHERE ${businesses.id} = ${slots.businessId}) NOT IN ('CLINIC', 'SALON') OR (${slots.serviceId} IS NOT NULL AND EXISTS (SELECT 1 FROM ${resourceServices} WHERE ${resourceServices.resourceId} = ${slots.resourceId} AND ${resourceServices.serviceId} = ${slots.serviceId})))`);
  const rows = await db.select({ slot: slots, resource: resources, service: services }).from(slots).innerJoin(resources, eq(resources.id, slots.resourceId)).leftJoin(services, eq(services.id, slots.serviceId)).where(and(...conditions)).orderBy(asc(slots.startsAt));
  const business = await getBusinessById(businessId);
  if (!business) return [];
  const schedules = await listBusinessSchedules(businessId);
  const exceptions = await listBusinessScheduleExceptions(businessId, new Date(from.getTime() - 2 * 86_400_000), new Date(to.getTime() + 2 * 86_400_000), false);
  const limits = configuredBookingLimits(business.settings?.bookingLimits);
  const now = new Date();
  const scheduled = rows.filter(({ slot, resource }) =>
    isSlotWithinBusinessHoursAndExceptions(business, schedules, exceptions, resource.id, slot.startsAt, slot.endsAt) &&
    checkBookingAdvanceLimits(limits, slot.startsAt, now, business.timezone) === null,
  );
  if (business.preset !== "CLINIC" && business.preset !== "SALON") return scheduled;
  const activeBookings = await db.select({ booking: bookings, bufferMinutes: services.bufferMinutes }).from(bookings).leftJoin(services, eq(services.id, bookings.serviceId)).where(and(eq(bookings.businessId, businessId), inArray(bookings.status, ["pending", "confirmed", "arrived", "seated"])));
  const assignedRoomIdsByService = new Map<string, Set<string>>();
  const roomLinks = await db.select({ resourceId: resourceServices.resourceId, serviceId: resourceServices.serviceId }).from(resourceServices).innerJoin(resources, eq(resources.id, resourceServices.resourceId)).where(and(eq(resources.businessId, businessId), isNull(resources.specialty)));
  for (const link of roomLinks) assignedRoomIdsByService.set(link.serviceId, new Set([...(assignedRoomIdsByService.get(link.serviceId) ?? []), link.resourceId]));
  const roomSlots = await db.select({ slot: slots, resource: resources }).from(slots).innerJoin(resources, eq(resources.id, slots.resourceId)).where(and(
    eq(slots.businessId, businessId), eq(slots.status, "available"), isNull(resources.specialty), notInArray(resources.status, ["offline", "maintenance"]),
    sql`NOT EXISTS (SELECT 1 FROM ${slots} AS room_block WHERE room_block."resourceId" = ${slots.resourceId} AND room_block."status" IN ('blocked', 'closed') AND room_block."startsAt" < ${slots.endsAt} AND room_block."endsAt" > ${slots.startsAt})`,
  ));
  return scheduled.filter(({ slot, resource, service }) => {
    if (!service) return false;
    const end = new Date(slot.startsAt.getTime() + service.durationMinutes * 60_000);
    const bufferEnd = new Date(end.getTime() + service.bufferMinutes * 60_000);
    const busy = (candidateId: string) => activeBookings.some(({ booking, bufferMinutes }) =>
      (booking.resourceId === candidateId || booking.roomResourceId === candidateId) &&
      booking.startsAt < bufferEnd && new Date(booking.endsAt.getTime() + (bufferMinutes ?? 0) * 60_000) > slot.startsAt,
    );
    if (busy(resource.id)) return false;
    const requiredRooms = assignedRoomIdsByService.get(service.id);
    if (!requiredRooms?.size) return true;
    return roomSlots.some(({ slot: roomSlot, resource: room }) =>
      requiredRooms.has(room.id) && roomSlot.serviceId === service.id && roomSlot.startsAt.getTime() === slot.startsAt.getTime() &&
      roomSlot.endsAt.getTime() >= bufferEnd.getTime() && !busy(room.id) &&
      isSlotWithinBusinessHoursAndExceptions(business, schedules, exceptions, room.id, slot.startsAt, bufferEnd, false),
    );
  });
}

export async function isSlotWithinBusinessSchedule(businessId: string, resourceId: string, startsAt: Date, endsAt: Date) {
  const business = await getBusinessById(businessId);
  if (!business) return false;
  const schedules = await listBusinessSchedules(businessId);
  const exceptions = await listBusinessScheduleExceptions(businessId, new Date(startsAt.getTime() - 2 * 86_400_000), new Date(endsAt.getTime() + 2 * 86_400_000), false);
  return isSlotWithinBusinessHoursAndExceptions(business, schedules, exceptions, resourceId, startsAt, endsAt);
}

export async function createBusiness(input: { ownerId: number; name: string; slug: string; category: string; preset: BusinessPresetId; description?: string; address?: string; area?: string; phone?: string; timezone: string; defaultServiceDurationMinutes: number }) {
  const db = await requireDb();
  const businessId = nanoid(20);
  await db.insert(businesses).values({ id: businessId, ownerId: input.ownerId, name: input.name, slug: input.slug, category: input.category, preset: input.preset, description: input.description, address: input.address, area: input.area, phone: input.phone, timezone: input.timezone, defaultServiceDurationMinutes: input.defaultServiceDurationMinutes });
  await db.insert(businessMembers).values({ businessId, userId: input.ownerId, role: "owner" });
  return getBusinessById(businessId);
}

export async function updateBusiness(businessId: string, changes: Partial<{ name: string; category: string; preset: BusinessPresetId; description: string; address: string; area: string; phone: string; timezone: string; defaultServiceDurationMinutes: number; isActive: "active" | "suspended" }>) {
  const db = await requireDb();
  await db.update(businesses).set(changes).where(eq(businesses.id, businessId));
  return getBusinessById(businessId);
}

export async function updateBusinessQueueStageColors(businessId: string, queueStageColors: QueueStageColors) {
  if (!await updateBusinessSettingsField(businessId, "queueStageColors", queueStageColors)) return undefined;
  return getBusinessById(businessId);
}

export async function getBusinessQueuePriorities(businessId: string): Promise<QueuePriorityOption[]> {
  const business = await getBusinessById(businessId);
  const configured = business?.settings?.queuePriorities;
  if (!Array.isArray(configured)) return DEFAULT_QUEUE_PRIORITIES;
  const valid = configured.filter((option): option is QueuePriorityOption => Boolean(option) && typeof option === "object" && typeof option.id === "string" && typeof option.label === "string" && typeof option.weight === "number");
  return valid.some(option => option.weight === 0) ? valid : DEFAULT_QUEUE_PRIORITIES;
}

export async function updateBusinessQueuePriorities(businessId: string, queuePriorities: QueuePriorityOption[]) {
  if (!await updateBusinessSettingsField(businessId, "queuePriorities", queuePriorities)) return undefined;
  return getBusinessById(businessId);
}

export async function createResource(input: { businessId: string; name: string; resourceType: string; specialty?: string; diningSection?: string; description?: string; capacity: number; configuredServiceDurationMinutes: number; isPublic: "yes" | "no" }) {
  const db = await requireDb();
  const resourceId = nanoid(20);
  await db.insert(resources).values({ id: resourceId, ...input, status: "available", occupied: "no" });
  return (await db.select().from(resources).where(eq(resources.id, resourceId)).limit(1))[0];
}

export async function updateResource(resourceId: string, changes: Partial<{ name: string; resourceType: string; specialty: string | null; diningSection: string | null; description: string; capacity: number; status: "available" | "busy" | "offline" | "maintenance"; configuredServiceDurationMinutes: number; isPublic: "yes" | "no" }>) {
  const db = await requireDb();
  await db.update(resources).set(changes).where(eq(resources.id, resourceId));
  return (await db.select().from(resources).where(eq(resources.id, resourceId)).limit(1))[0];
}

export async function reserveAvailableResource(resourceId: string) {
  const db = await requireDb();
  const result = await db.update(resources).set({ status: "busy" }).where(and(eq(resources.id, resourceId), eq(resources.status, "available"), eq(resources.occupied, "no"))).returning({ id: resources.id });
  if (!result.length) return undefined;
  return (await db.select().from(resources).where(eq(resources.id, resourceId)).limit(1))[0];
}

export async function releaseResource(resourceId: string) {
  const db = await requireDb();
  await db.update(resources).set({ status: "available" }).where(and(eq(resources.id, resourceId), eq(resources.status, "busy")));
  return (await db.select().from(resources).where(eq(resources.id, resourceId)).limit(1))[0];
}

export async function createSchedule(input: { businessId: string; resourceId?: string; dayOfWeek: number; opensAt: string; closesAt: string; isOpen: "yes" | "no" }) {
  const db = await requireDb();
  await db.transaction(async tx => {
    if (input.resourceId) {
      const [resource] = await tx.select({ id: resources.id }).from(resources).where(and(eq(resources.id, input.resourceId), eq(resources.businessId, input.businessId))).for("update").limit(1);
      if (!resource) return;
    } else {
      const [business] = await tx.select({ id: businesses.id }).from(businesses).where(eq(businesses.id, input.businessId)).for("update").limit(1);
      if (!business) return;
    }
    await tx.insert(resourceSchedules).values(input);
  });
}

export async function createSlot(input: { businessId: string; resourceId: string; serviceId?: string; startsAt: Date; endsAt: Date; capacity: number; status: "available" | "blocked" | "closed" }) {
  const db = await requireDb();
  const slotId = nanoid(20);
  return db.transaction(async tx => {
    const [resource] = await tx.select({ id: resources.id }).from(resources).where(and(eq(resources.id, input.resourceId), eq(resources.businessId, input.businessId))).for("update").limit(1);
    if (!resource) return undefined;
    await tx.insert(slots).values({ id: slotId, ...input });
    return (await tx.select().from(slots).where(eq(slots.id, slotId)).limit(1))[0];
  });
}

export async function getSlot(slotId: string) {
  const db = await requireDb();
  return (await db.select().from(slots).where(eq(slots.id, slotId)).limit(1))[0];
}

export async function createBookingIfAvailable(input: { businessId: string; customerId: number; resourceId?: string; serviceId?: string; slotId: string; startsAt: Date; endsAt: Date; partySize?: number; diningSection?: string; notes?: string }) {
  const db = await requireDb();
  const bookingId = nanoid(20);
  const now = new Date();
  return db.transaction(async tx => {
    const [business] = await tx.select({ preset: businesses.preset, timezone: businesses.timezone, settings: businesses.settings }).from(businesses).where(eq(businesses.id, input.businessId)).for("share").limit(1);
    if (!business) return undefined;
    const limits = configuredBookingLimits(business.settings?.bookingLimits);
    if (checkBookingAdvanceLimits(limits, input.startsAt, now, business.timezone)) return undefined;
    if (limits.maximumBookingsPerCustomerPerDay) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`queuesync-booking-limit:${input.businessId}:${input.customerId}`}))`);
      const localDate = businessDateKey(input.startsAt, business.timezone);
      const [dailyBookings] = await tx.select({ total: count(bookings.id) }).from(bookings).where(and(
        eq(bookings.businessId, input.businessId), eq(bookings.customerId, input.customerId),
        sql`TO_CHAR(${bookings.startsAt} AT TIME ZONE ${business.timezone}, 'YYYY-MM-DD') = ${localDate}`,
        notInArray(bookings.status, ["cancelled"]),
      ));
      if (hasReachedDailyBookingLimit(limits.maximumBookingsPerCustomerPerDay, Number(dailyBookings?.total ?? 0))) return undefined;
    }
    const exceptions = await tx.select().from(businessScheduleExceptions).where(and(
      eq(businessScheduleExceptions.businessId, input.businessId), eq(businessScheduleExceptions.isActive, "yes"),
      lt(businessScheduleExceptions.startsAt, new Date(input.endsAt.getTime() + 2 * 86_400_000)),
      gt(businessScheduleExceptions.endsAt, new Date(input.startsAt.getTime() - 2 * 86_400_000)),
    ));
    if (!checkDatedBusinessExceptions(exceptions, input.startsAt, input.endsAt, business.timezone).allowed) return undefined;
    const [anchor] = await tx.select().from(slots).where(eq(slots.id, input.slotId)).limit(1);
    if (!anchor || anchor.businessId !== input.businessId || anchor.status !== "available" || anchor.startsAt.getTime() !== input.startsAt.getTime() || anchor.endsAt.getTime() !== input.endsAt.getTime()) return undefined;
    const isRestaurant = business?.preset === "RESTAURANT";
    const isClinic = business?.preset === "CLINIC";
    const isSalon = business?.preset === "SALON";
    if (isClinic && !input.serviceId && !anchor.serviceId) return undefined;
    if (isSalon && !input.serviceId && !anchor.serviceId) return undefined;
    if (isClinic || isSalon) {
      const [blocked] = await tx.select({ id: slots.id }).from(slots).where(and(eq(slots.resourceId, anchor.resourceId), inArray(slots.status, ["blocked", "closed"]), lt(slots.startsAt, input.endsAt), gt(slots.endsAt, input.startsAt))).limit(1);
      if (blocked) return undefined;
    }
    if (!isRestaurant && !isClinic && !input.resourceId) return undefined;
    if (!isRestaurant && input.resourceId && anchor.resourceId !== input.resourceId) return undefined;
    if (input.serviceId && anchor.serviceId !== input.serviceId) return undefined;
    const partySize = input.partySize ?? 1;
    const serviceId = input.serviceId ?? anchor.serviceId ?? undefined;
    let requestedBufferMinutes = 0;
    let persistedEndsAt = input.endsAt;
    let reservationServiceId: string | undefined;
    if (serviceId) {
      const [service] = await tx.select().from(services).where(and(eq(services.id, serviceId), eq(services.businessId, input.businessId), eq(services.status, "active"))).for("share").limit(1);
      if (!service) return undefined;
      reservationServiceId = service.id;
      if (isRestaurant || isClinic || isSalon) {
        requestedBufferMinutes = service.bufferMinutes;
        if (input.endsAt.getTime() - input.startsAt.getTime() < (service.durationMinutes + service.bufferMinutes) * 60_000) return undefined;
        persistedEndsAt = new Date(input.startsAt.getTime() + service.durationMinutes * 60_000);
      }
    }
    let candidates: Array<{ slotId: string; resourceId: string }>;
    if (isRestaurant) {
      const rows = await tx.select({ slotId: slots.id, resourceId: resources.id }).from(slots).innerJoin(resources, eq(resources.id, slots.resourceId)).where(and(
        eq(slots.businessId, input.businessId), eq(slots.startsAt, anchor.startsAt), eq(slots.endsAt, anchor.endsAt), eq(slots.status, "available"),
        eq(resources.businessId, input.businessId), eq(resources.isPublic, "yes"), gte(resources.capacity, partySize), notInArray(resources.status, ["offline", "maintenance"]),
        input.diningSection ? eq(resources.diningSection, input.diningSection) : sql`true`,
        input.resourceId ? eq(resources.id, input.resourceId) : sql`true`,
        reservationServiceId ? eq(slots.serviceId, reservationServiceId) : isNull(slots.serviceId),
        reservationServiceId ? sql`EXISTS (SELECT 1 FROM ${resourceServices} WHERE ${resourceServices.resourceId} = ${resources.id} AND ${resourceServices.serviceId} = ${reservationServiceId})` : sql`true`,
      )).orderBy(asc(resources.id));
      candidates = rows;
    } else if (isSalon && !input.resourceId && reservationServiceId) {
      candidates = await tx.select({ slotId: slots.id, resourceId: resources.id }).from(slots)
        .innerJoin(resources, eq(resources.id, slots.resourceId))
        .innerJoin(resourceServices, and(eq(resourceServices.resourceId, resources.id), eq(resourceServices.serviceId, reservationServiceId)))
        .where(and(eq(slots.businessId, input.businessId), eq(slots.serviceId, reservationServiceId), eq(slots.startsAt, anchor.startsAt), eq(slots.endsAt, anchor.endsAt), eq(slots.status, "available"), eq(resources.businessId, input.businessId), eq(resources.isPublic, "yes"), sql`${resources.specialty} IS NOT NULL`, notInArray(resources.status, ["offline", "maintenance"])))
        .orderBy(asc(resources.id));
    } else {
      candidates = [{ slotId: anchor.id, resourceId: anchor.resourceId }];
    }
    if (!candidates.length) return undefined;

    let roomCandidates: Array<{ slotId: string; resourceId: string }> = [];
    if ((isClinic || isSalon) && reservationServiceId) {
      const [doctor] = await tx.select().from(resources).where(and(eq(resources.id, anchor.resourceId), eq(resources.businessId, input.businessId), sql`${resources.specialty} IS NOT NULL`, notInArray(resources.status, ["offline", "maintenance"]))).limit(1);
      const eligible = await tx.select({ id: resourceServices.id }).from(resourceServices).where(and(eq(resourceServices.resourceId, anchor.resourceId), eq(resourceServices.serviceId, reservationServiceId))).limit(1);
      if (!doctor || !eligible.length) return undefined;
      roomCandidates = await tx.select({ slotId: slots.id, resourceId: resources.id }).from(resourceServices)
        .innerJoin(resources, eq(resources.id, resourceServices.resourceId))
        .innerJoin(slots, and(eq(slots.resourceId, resources.id), eq(slots.businessId, input.businessId), eq(slots.serviceId, reservationServiceId), eq(slots.status, "available"), eq(slots.startsAt, anchor.startsAt), gte(slots.endsAt, new Date(persistedEndsAt.getTime() + requestedBufferMinutes * 60_000))))
        .where(and(eq(resourceServices.serviceId, reservationServiceId), eq(resources.businessId, input.businessId), isNull(resources.specialty), notInArray(resources.status, ["offline", "maintenance"]), sql`NOT EXISTS (SELECT 1 FROM ${slots} AS room_block WHERE room_block."resourceId" = ${resources.id} AND room_block."status" IN ('blocked', 'closed') AND room_block."startsAt" < ${slots.endsAt} AND room_block."endsAt" > ${slots.startsAt})`))
        .orderBy(asc(resources.id));
      const roomScheduleRows = await tx.select().from(resourceSchedules).where(eq(resourceSchedules.businessId, input.businessId));
      const roomScheduleEligibleIds = new Set(roomCandidates.filter(candidate => isSlotWithinBusinessHoursAndExceptions(business, roomScheduleRows, exceptions, candidate.resourceId, anchor.startsAt, new Date(persistedEndsAt.getTime() + requestedBufferMinutes * 60_000), false)).map(candidate => candidate.resourceId));
      roomCandidates = roomCandidates.filter(candidate => roomScheduleEligibleIds.has(candidate.resourceId));
      const anyRequiredRoom = await tx.select({ id: resourceServices.id }).from(resourceServices).innerJoin(resources, eq(resources.id, resourceServices.resourceId)).where(and(eq(resourceServices.serviceId, reservationServiceId), eq(resources.businessId, input.businessId), isNull(resources.specialty))).limit(1);
      if (anyRequiredRoom.length && !roomCandidates.length) return undefined;
    }

    // All reservation paths acquire table/resource locks in stable ID order. This
    // serializes automatic and explicitly addressed table bookings without a race.
    const resourceIds = [...new Set([...candidates.map(candidate => candidate.resourceId), ...roomCandidates.map(candidate => candidate.resourceId)])].sort();
    const lockedResources = await tx.select().from(resources).where(and(eq(resources.businessId, input.businessId), inArray(resources.id, resourceIds))).orderBy(asc(resources.id)).for("update");
    const slotIds = [...new Set([...candidates.map(candidate => candidate.slotId), ...roomCandidates.map(candidate => candidate.slotId)])].sort();
    const lockedSlots = await tx.select().from(slots).where(inArray(slots.id, slotIds)).orderBy(asc(slots.id)).for("update");
    const resourceById = new Map(lockedResources.map(resource => [resource.id, resource]));
    const slotById = new Map(lockedSlots.map(slot => [slot.id, slot]));
    const blockedRows = await tx.select({ resourceId: slots.resourceId }).from(slots).where(and(
      inArray(slots.resourceId, resourceIds), inArray(slots.status, ["blocked", "closed"]),
      lt(slots.startsAt, input.endsAt), gt(slots.endsAt, input.startsAt),
    ));
    const blockedResourceIds = new Set(blockedRows.map(row => row.resourceId));
    const schedules = await tx.select().from(resourceSchedules).where(eq(resourceSchedules.businessId, input.businessId));
    const restaurantOptions = [];
    let chosen: { resourceId: string; slotId: string; roomResourceId?: string } | undefined;
    for (const candidate of candidates) {
      const resource = resourceById.get(candidate.resourceId);
      const slot = slotById.get(candidate.slotId);
      if (!resource || !slot || slot.status !== "available" || resource.status === "offline" || resource.status === "maintenance" || blockedResourceIds.has(resource.id)) continue;
      if ((isRestaurant || isClinic || isSalon) && resource.isPublic !== "yes") continue;
      if (!isSlotWithinBusinessHoursAndExceptions(business, schedules, exceptions, resource.id, slot.startsAt, new Date(persistedEndsAt.getTime() + requestedBufferMinutes * 60_000))) continue;
      if (reservationServiceId && (slot.serviceId !== reservationServiceId || !await tx.select({ id: resourceServices.id }).from(resourceServices).where(and(eq(resourceServices.resourceId, resource.id), eq(resourceServices.serviceId, reservationServiceId))).limit(1).then(rows => Boolean(rows[0])))) continue;
      const [overlap] = await tx.select({ total: count(bookings.id) }).from(bookings).where(and(
        or(eq(bookings.resourceId, resource.id), ...(isClinic || isSalon ? [eq(bookings.roomResourceId, resource.id)] : [])), inArray(bookings.status, ["pending", "confirmed", "arrived", "seated"]),
        sql`${bookings.startsAt} < ${persistedEndsAt} + (${requestedBufferMinutes} * interval '1 minute')`,
        sql`${bookings.endsAt} + (COALESCE((SELECT ${services.bufferMinutes} FROM ${services} WHERE ${services.id} = ${bookings.serviceId}), 0) * interval '1 minute') > ${input.startsAt}`,
      ));
      const concurrentCapacity = isRestaurant ? slot.capacity : Math.min(slot.capacity, resource.capacity);
      if (isRestaurant) {
        restaurantOptions.push({ resourceId: resource.id, slotId: slot.id, tableCapacity: resource.capacity, slotCapacity: 1, activeReservations: Number(overlap?.total ?? 0), section: resource.diningSection, active: resource.status === "available" || resource.status === "busy" });
      } else if (isClinic || isSalon ? Number(overlap?.total ?? 0) === 0 : Number(overlap?.total ?? 0) < concurrentCapacity) {
        if (isClinic || isSalon) {
          const candidateRooms = roomCandidates.filter(item => {
            const roomResource = resourceById.get(item.resourceId);
            const roomSlot = slotById.get(item.slotId);
            return roomResource && roomSlot && roomSlot.status === "available" && !blockedResourceIds.has(roomResource.id) && roomResource.status !== "offline" && roomResource.status !== "maintenance";
          });
          let room: (typeof roomCandidates)[number] | undefined;
          for (const candidateRoom of candidateRooms) {
            const [roomOverlap] = await tx.select({ total: count(bookings.id) }).from(bookings).where(and(or(eq(bookings.resourceId, candidateRoom.resourceId), eq(bookings.roomResourceId, candidateRoom.resourceId)), inArray(bookings.status, ["pending", "confirmed", "arrived", "seated"]), sql`${bookings.startsAt} < ${persistedEndsAt} + (${requestedBufferMinutes} * interval '1 minute')`, sql`${bookings.endsAt} + (COALESCE((SELECT ${services.bufferMinutes} FROM ${services} WHERE ${services.id} = ${bookings.serviceId}), 0) * interval '1 minute') > ${input.startsAt}`));
            if (Number(roomOverlap?.total ?? 0) === 0) { room = candidateRoom; break; }
          }
          if (roomCandidates.length && !room) continue;
          chosen = { ...candidate, ...(room ? { roomResourceId: room.resourceId } : {}) };
        } else chosen = candidate;
        break;
      }
    }
    if (isRestaurant) chosen = selectRestaurantTable(restaurantOptions, partySize, input.diningSection);
    if (!chosen) return undefined;

    const initialStatus = isRestaurant ? "pending" : "confirmed";
    await tx.insert(bookings).values({ id: bookingId, businessId: input.businessId, customerId: input.customerId, resourceId: chosen.resourceId, roomResourceId: chosen.roomResourceId ?? null, serviceId: reservationServiceId, slotId: chosen.slotId, startsAt: input.startsAt, endsAt: persistedEndsAt, partySize, notes: input.notes, status: initialStatus, bookingConfirmedAt: initialStatus === "confirmed" ? now : null });
    return (await tx.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1))[0];
  });
}

export async function getBookingForBusiness(bookingId: string, businessId: string) {
  const db = await requireDb();
  return (await db.select().from(bookings).where(and(eq(bookings.id, bookingId), eq(bookings.businessId, businessId))).limit(1))[0];
}

export async function transitionRestaurantBooking(bookingId: string, businessId: string, to: BookingLifecycleStatus) {
  const db = await requireDb();
  return db.transaction(async tx => {
    const [business] = await tx.select({ preset: businesses.preset }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (business?.preset !== "RESTAURANT") return undefined;
    const [booking] = await tx.select().from(bookings).where(and(eq(bookings.id, bookingId), eq(bookings.businessId, businessId))).for("update");
    if (!booking || !canTransitionBooking(booking.status as BookingLifecycleStatus, to)) return undefined;
    const [resource] = await tx.select({ id: resources.id }).from(resources).where(and(eq(resources.id, booking.resourceId), eq(resources.businessId, businessId))).for("update").limit(1);
    if (!resource) return undefined;
    if (to === "seated") {
      const [occupiedByAnotherReservation] = await tx.select({ id: bookings.id }).from(bookings).where(and(
        eq(bookings.businessId, businessId), eq(bookings.resourceId, booking.resourceId), eq(bookings.status, "seated"),
        sql`${bookings.id} <> ${booking.id}`,
      )).limit(1);
      if (occupiedByAnotherReservation) return undefined;
    }
    const now = new Date();
    await tx.update(bookings).set({ status: to, bookingConfirmedAt: to === "confirmed" ? now : booking.bookingConfirmedAt, bookingCompletedAt: to === "completed" ? now : booking.bookingCompletedAt, bookingCancelledAt: to === "cancelled" ? now : booking.bookingCancelledAt, updatedAt: now }).where(eq(bookings.id, bookingId));
    if (to === "seated") await tx.update(resources).set({ occupied: "yes", updatedAt: now }).where(and(eq(resources.id, booking.resourceId), eq(resources.businessId, businessId)));
    if (to === "completed") {
      const [anotherSeatedBooking] = await tx.select({ id: bookings.id }).from(bookings).where(and(eq(bookings.businessId, businessId), eq(bookings.resourceId, booking.resourceId), eq(bookings.status, "seated"))).limit(1);
      await tx.update(resources).set({ occupied: anotherSeatedBooking ? "yes" : "no", updatedAt: now }).where(and(eq(resources.id, booking.resourceId), eq(resources.businessId, businessId)));
    }
    return (await tx.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1))[0];
  });
}

export async function transitionClinicBooking(bookingId: string, businessId: string, to: BookingLifecycleStatus) {
  const db = await requireDb();
  return db.transaction(async tx => {
    const [business] = await tx.select({ preset: businesses.preset }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (business?.preset !== "CLINIC") return undefined;
    const [booking] = await tx.select().from(bookings).where(and(eq(bookings.id, bookingId), eq(bookings.businessId, businessId))).for("update");
    if (!booking || !canTransitionBooking(booking.status as BookingLifecycleStatus, to)) return undefined;
    const now = new Date();
    await tx.update(bookings).set({ status: to, bookingCompletedAt: to === "completed" ? now : booking.bookingCompletedAt, bookingCancelledAt: to === "cancelled" ? now : booking.bookingCancelledAt, updatedAt: now }).where(eq(bookings.id, bookingId));
    return (await tx.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1))[0];
  });
}

export async function setProfessionalBookingEndStatus(bookingId: string, businessId: string, to: "cancelled" | "no_show") {
  const db = await requireDb();
  return db.transaction(async tx => {
    const [business] = await tx.select({ preset: businesses.preset }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (business?.preset !== "CLINIC" && business?.preset !== "SALON") return undefined;
    const [booking] = await tx.select().from(bookings).where(and(eq(bookings.id, bookingId), eq(bookings.businessId, businessId))).for("update");
    if (!booking || !canTransitionBooking(booking.status as BookingLifecycleStatus, to)) return undefined;
    const now = new Date();
    await tx.update(bookings).set({ status: to, bookingCancelledAt: to === "cancelled" ? now : booking.bookingCancelledAt, updatedAt: now }).where(eq(bookings.id, bookingId));
    return (await tx.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1))[0];
  });
}

export const setClinicBookingEndStatus = setProfessionalBookingEndStatus;

export async function checkInProfessionalBooking(bookingId: string, businessId: string, priorityLabel = "Normal") {
  const db = await requireDb();
  return db.transaction(async tx => {
    const [business] = await tx.select({ preset: businesses.preset }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (business?.preset !== "CLINIC" && business?.preset !== "SALON") return undefined;
    const [booking] = await tx.select().from(bookings).where(and(eq(bookings.id, bookingId), eq(bookings.businessId, businessId))).for("update");
    if (!booking || booking.status !== "confirmed") return undefined;
    const [active] = await tx.select({ id: queueEntries.id }).from(queueEntries).where(and(eq(queueEntries.bookingId, bookingId), inArray(queueEntries.status, ["waiting", "called", "in_service"]))).limit(1);
    if (active) return undefined;
    const [otherActive] = await tx.select({ id: queueEntries.id }).from(queueEntries).where(and(eq(queueEntries.activeKey, `${businessId}:${booking.customerId}`), inArray(queueEntries.status, ["waiting", "called", "in_service"]))).limit(1);
    if (otherActive) return undefined;
    const now = new Date();
    await tx.update(bookings).set({ status: "arrived", updatedAt: now }).where(eq(bookings.id, bookingId));
    const id = nanoid(20);
    await tx.insert(queueEntries).values({ id, businessId, customerId: booking.customerId, resourceId: booking.resourceId, serviceId: booking.serviceId, bookingId: booking.id, activeKey: `${businessId}:${booking.customerId}`, status: "waiting", partySize: 1, priorityLabel, priorityWeight: 0 });
    return (await tx.select().from(queueEntries).where(eq(queueEntries.id, id)).limit(1))[0];
  });
}

export const checkInClinicBooking = checkInProfessionalBooking;

export async function getCustomerBooking(bookingId: string, customerId: number) {
  const db = await requireDb();
  return (await db.select().from(bookings).where(and(eq(bookings.id, bookingId), eq(bookings.customerId, customerId))).limit(1))[0];
}

export async function listCustomerBookings(customerId: number) {
  const db = await requireDb();
  return db.select({ booking: bookings, business: businesses, resource: resources }).from(bookings).innerJoin(businesses, eq(businesses.id, bookings.businessId)).innerJoin(resources, eq(resources.id, bookings.resourceId)).where(eq(bookings.customerId, customerId)).orderBy(desc(bookings.startsAt));
}

export async function listMerchantBookings(businessId: string, from?: Date, to?: Date) {
  const db = await requireDb();
  const conditions = [eq(bookings.businessId, businessId)];
  if (from) conditions.push(gte(bookings.startsAt, from));
  if (to) conditions.push(lte(bookings.startsAt, to));
  return db.select({ booking: bookings, customer: users, resource: resources, service: services }).from(bookings).innerJoin(users, eq(users.id, bookings.customerId)).innerJoin(resources, eq(resources.id, bookings.resourceId)).leftJoin(services, eq(services.id, bookings.serviceId)).where(and(...conditions)).orderBy(asc(bookings.startsAt));
}

export async function cancelBooking(bookingId: string, customerId: number, reason?: string) {
  const db = await requireDb();
  await db.update(bookings).set({ status: "cancelled", bookingCancelledAt: new Date(), cancellationReason: reason }).where(and(eq(bookings.id, bookingId), eq(bookings.customerId, customerId), inArray(bookings.status, ["pending", "confirmed"])));
  return (await db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1))[0];
}

export async function getQueueEntry(queueEntryId: string) {
  const db = await requireDb();
  return (await db.select().from(queueEntries).where(eq(queueEntries.id, queueEntryId)).limit(1))[0];
}

export async function getActiveCustomerQueue(businessId: string, customerId: number) {
  const db = await requireDb();
  return (await db.select().from(queueEntries).where(and(eq(queueEntries.businessId, businessId), eq(queueEntries.customerId, customerId), inArray(queueEntries.status, ["waiting", "called", "in_service"]))).orderBy(desc(queueEntries.joinedAt)).limit(1))[0];
}

export async function getLatestCustomerQueue(businessId: string, customerId: number) {
  const db = await requireDb();
  return (await db.select().from(queueEntries).where(and(eq(queueEntries.businessId, businessId), eq(queueEntries.customerId, customerId))).orderBy(desc(queueEntries.joinedAt), desc(queueEntries.id)).limit(1))[0];
}

export async function listCustomerQueueHistory(customerId: number) {
  const db = await requireDb();
  return db.select({ entry: queueEntries, business: businesses, service: services, resource: resources })
    .from(queueEntries)
    .innerJoin(businesses, eq(businesses.id, queueEntries.businessId))
    .leftJoin(services, eq(services.id, queueEntries.serviceId))
    .leftJoin(resources, eq(resources.id, queueEntries.resourceId))
    .where(eq(queueEntries.customerId, customerId))
    .orderBy(desc(queueEntries.joinedAt), desc(queueEntries.id))
    .limit(50);
}

export async function createQueueEntry(input: { businessId: string; customerId?: number | null; walkInName?: string; walkInContact?: string; activeKey?: string; resourceId?: string; serviceId?: string; bookingId?: string; partySize?: number; notes?: string; intakeResponses?: Record<string, string | boolean>; priorityLabel?: string; priorityWeight?: number }) {
  const db = await requireDb();
  const queueEntryId = nanoid(20);
  await db.insert(queueEntries).values({ id: queueEntryId, ...input, activeKey: input.activeKey ?? (input.customerId ? `${input.businessId}:${input.customerId}` : `${input.businessId}:walkin:${queueEntryId}`), status: "waiting", priorityLabel: input.priorityLabel ?? "Normal", priorityWeight: input.priorityWeight ?? 0 });
  return getQueueEntry(queueEntryId);
}

export async function listLiveQueue(businessId: string) {
  const db = await requireDb();
  return db.select({ entry: queueEntries, customer: users, resource: resources, service: services }).from(queueEntries).leftJoin(users, eq(users.id, queueEntries.customerId)).leftJoin(resources, eq(resources.id, queueEntries.resourceId)).leftJoin(services, eq(services.id, queueEntries.serviceId)).where(and(eq(queueEntries.businessId, businessId), inArray(queueEntries.status, ["waiting", "called", "in_service"]))).orderBy(desc(queueEntries.priorityWeight), asc(queueEntries.joinedAt), asc(queueEntries.id));
}

export async function updateQueueEntry(queueEntryId: string, changes: Partial<{ status: "waiting" | "called" | "in_service" | "completed" | "no_show" | "cancelled"; resourceId: string; activeKey: string | null; calledAt: Date; startedAt: Date; completedAt: Date; noShowAt: Date; cancelledAt: Date; estimatedWaitMinutes: number; estimationBasis: string; intakeResponses: Record<string, string | boolean>; priorityLabel: string; priorityWeight: number; priorityChangedAt: Date; priorityChangedBy: number; priorityReason: string | null }>) {
  const db = await requireDb();
  await db.update(queueEntries).set(changes).where(eq(queueEntries.id, queueEntryId));
  return getQueueEntry(queueEntryId);
}

export async function transitionQueueEntry(queueEntryId: string, from: "waiting" | "called" | "in_service", changes: Partial<{ status: "called" | "in_service" | "completed" | "no_show" | "cancelled"; resourceId: string; activeKey: string | null; calledAt: Date; startedAt: Date; completedAt: Date; noShowAt: Date; cancelledAt: Date }>) {
  const db = await requireDb();
  const result = await db.update(queueEntries).set(changes).where(and(eq(queueEntries.id, queueEntryId), eq(queueEntries.status, from))).returning({ id: queueEntries.id });
  if (!result.length) return undefined;
  return getQueueEntry(queueEntryId);
}

export async function transitionProfessionalQueueEntryAtomically(input: { queueEntryId: string; businessId: string; from: "waiting" | "called" | "in_service"; to: "called" | "completed" | "no_show" | "cancelled"; changes: Partial<{ resourceId: string; activeKey: string | null; calledAt: Date; completedAt: Date; noShowAt: Date; cancelledAt: Date }> }) {
  const db = await requireDb();
  return db.transaction(async tx => {
    const [business] = await tx.select({ preset: businesses.preset }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1);
    if (business?.preset !== "CLINIC" && business?.preset !== "SALON") return undefined;
    const [entry] = await tx.select().from(queueEntries).where(and(eq(queueEntries.id, input.queueEntryId), eq(queueEntries.businessId, input.businessId), eq(queueEntries.status, input.from))).for("update");
    if (!entry) return undefined;
    if (entry.bookingId) {
      const bookingStatus = input.to === "completed" ? "completed" : input.to === "no_show" ? "no_show" : input.to === "cancelled" ? "cancelled" : undefined;
      if (bookingStatus) {
        const [booking] = await tx.select().from(bookings).where(and(eq(bookings.id, entry.bookingId), eq(bookings.businessId, input.businessId))).for("update");
        if (!booking || !canTransitionBooking(booking.status as BookingLifecycleStatus, bookingStatus)) return undefined;
        const now = new Date();
        await tx.update(bookings).set({ status: bookingStatus, bookingCompletedAt: bookingStatus === "completed" ? now : booking.bookingCompletedAt, bookingCancelledAt: bookingStatus === "cancelled" ? now : booking.bookingCancelledAt, updatedAt: now }).where(eq(bookings.id, booking.id));
      }
    }
    await tx.update(queueEntries).set({ ...input.changes, status: input.to, updatedAt: new Date() }).where(eq(queueEntries.id, entry.id));
    return (await tx.select().from(queueEntries).where(eq(queueEntries.id, entry.id)).limit(1))[0];
  });
}

export const transitionClinicQueueEntryAtomically = transitionProfessionalQueueEntryAtomically;

export async function startQueueEntryAtomically(input: { queueEntryId: string; from: "called"; resourceId: string; businessId: string; serviceId?: string; customerId?: number | null; bookingId?: string; startedAt: Date }) {
  const db = await requireDb();
  try {
    return await db.transaction(async tx => {
      const reserved = await tx.update(resources)
        .set({ status: "busy" })
        .where(and(eq(resources.id, input.resourceId), eq(resources.status, "available"), eq(resources.occupied, "no")))
        .returning({ id: resources.id });
      if (!reserved.length) throw new AtomicStartRollback("resource_unavailable");

      const transitioned = await tx.update(queueEntries)
        .set({ status: "in_service", resourceId: input.resourceId, startedAt: input.startedAt })
        .where(and(eq(queueEntries.id, input.queueEntryId), eq(queueEntries.status, input.from)))
        .returning({ id: queueEntries.id });
      if (!transitioned.length) throw new AtomicStartRollback("queue_changed");

      if (input.bookingId) {
        const [booking] = await tx.select().from(bookings).where(and(eq(bookings.id, input.bookingId), eq(bookings.businessId, input.businessId))).for("update");
        if (!booking || !canTransitionBooking(booking.status as BookingLifecycleStatus, "seated")) throw new AtomicStartRollback("queue_changed");
        await tx.update(bookings).set({ status: "seated", updatedAt: input.startedAt }).where(eq(bookings.id, booking.id));
      }

      const sessionId = nanoid(20);
      await tx.insert(serviceSessions).values({
        id: sessionId,
        businessId: input.businessId,
        queueEntryId: input.queueEntryId,
        resourceId: input.resourceId,
        serviceId: input.serviceId,
        customerId: input.customerId,
        startedAt: input.startedAt,
      });
      const queueEntry = (await tx.select().from(queueEntries).where(eq(queueEntries.id, input.queueEntryId)).limit(1))[0];
      const serviceSession = (await tx.select().from(serviceSessions).where(eq(serviceSessions.id, sessionId)).limit(1))[0];
      return { kind: "started" as const, queueEntry, serviceSession };
    });
  } catch (error) {
    if (error instanceof AtomicStartRollback) return { kind: error.kind };
    throw error;
  }
}

export async function createServiceSession(input: { businessId: string; queueEntryId: string; resourceId: string; serviceId?: string; customerId: number; startedAt: Date }) {
  const db = await requireDb();
  const sessionId = nanoid(20);
  await db.insert(serviceSessions).values({ id: sessionId, ...input });
  return (await db.select().from(serviceSessions).where(eq(serviceSessions.id, sessionId)).limit(1))[0];
}

export async function getServiceSession(queueEntryId: string) {
  const db = await requireDb();
  return (await db.select().from(serviceSessions).where(eq(serviceSessions.queueEntryId, queueEntryId)).limit(1))[0];
}

export async function completeServiceSession(queueEntryId: string, completedAt: Date) {
  const db = await requireDb();
  const current = (await db.select().from(serviceSessions).where(eq(serviceSessions.queueEntryId, queueEntryId)).limit(1))[0];
  if (!current) return undefined;
  const durationMinutes = Math.max(1, Math.ceil((completedAt.getTime() - current.startedAt.getTime()) / 60000));
  await db.update(serviceSessions).set({ completedAt, durationMinutes }).where(eq(serviceSessions.id, current.id));
  return (await db.select().from(serviceSessions).where(eq(serviceSessions.id, current.id)).limit(1))[0];
}

export async function getHistoricalAverageDuration(businessId: string, resourceId?: string) {
  const db = await requireDb();
  const conditions = [eq(serviceSessions.businessId, businessId), sql`${serviceSessions.durationMinutes} IS NOT NULL`];
  if (resourceId) conditions.push(eq(serviceSessions.resourceId, resourceId));
  const row = (await db.select({ average: avg(serviceSessions.durationMinutes), samples: count(serviceSessions.id) }).from(serviceSessions).where(and(...conditions)))[0];
  return { averageMinutes: row?.average ? Math.round(Number(row.average)) : null, samples: Number(row?.samples ?? 0) };
}

export async function getQueueEntriesAhead(businessId: string, joinedAt: Date, queueEntryId: string, resourceId?: string, priorityWeight = 0) {
  const db = await requireDb();
  const joinedEarlier = or(lt(queueEntries.joinedAt, joinedAt), and(eq(queueEntries.joinedAt, joinedAt), lt(queueEntries.id, queueEntryId)));
  const hasHigherPriority = or(sql`${queueEntries.priorityWeight} > ${priorityWeight}`, and(eq(queueEntries.priorityWeight, priorityWeight), joinedEarlier));
  const conditions = [eq(queueEntries.businessId, businessId), hasHigherPriority, inArray(queueEntries.status, ["waiting", "called", "in_service"])];
  if (resourceId) conditions.push(sql`(${queueEntries.resourceId} = ${resourceId} OR ${queueEntries.resourceId} IS NULL)`);
  return db.select().from(queueEntries).where(and(...conditions)).orderBy(desc(queueEntries.priorityWeight), asc(queueEntries.joinedAt), asc(queueEntries.id));
}

export async function listAvailableResources(businessId: string, resourceId?: string) {
  const db = await requireDb();
  return db.select().from(resources).where(resourceId ? and(eq(resources.businessId, businessId), eq(resources.id, resourceId), inArray(resources.status, ["available", "busy"]), eq(resources.occupied, "no")) : and(eq(resources.businessId, businessId), inArray(resources.status, ["available", "busy"]), eq(resources.occupied, "no")));
}

export async function createEvent(input: { businessId?: string; actorId?: number; resourceId?: string; bookingId?: string; queueEntryId?: string; eventType: string; metadata?: Record<string, unknown> }) {
  const db = await requireDb();
  await db.insert(eventLogs).values({ id: nanoid(20), ...input });
}

export async function createNotification(input: { userId: number; businessId?: string; type: string; title: string; message: string; metadata?: Record<string, unknown>; eventKey?: string }) {
  const db = await requireDb();
  const notificationId = nanoid(20);
  const values = { ...input, id: notificationId };
  const [created] = await db.insert(notifications).values(values).onConflictDoNothing({ target: notifications.eventKey }).returning();
  if (created) return { notification: created, inserted: true };
  if (input.eventKey) return { notification: (await db.select().from(notifications).where(eq(notifications.eventKey, input.eventKey)).limit(1))[0], inserted: false };
  return { notification: (await db.select().from(notifications).where(eq(notifications.id, notificationId)).limit(1))[0], inserted: false };
}

export async function listNotifications(userId: number, businessId?: string) {
  const db = await requireDb();
  return db.select().from(notifications).where(businessId ? and(eq(notifications.userId, userId), eq(notifications.businessId, businessId)) : eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt)).limit(100);
}

export async function markNotificationRead(notificationId: string, userId: number) {
  const db = await requireDb();
  await db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)));
}

export async function listEventLogs(businessId: string, limit = 80) {
  const db = await requireDb();
  return db.select({ event: eventLogs, actor: users }).from(eventLogs).leftJoin(users, eq(users.id, eventLogs.actorId)).where(eq(eventLogs.businessId, businessId)).orderBy(desc(eventLogs.occurredAt)).limit(limit);
}

export async function getAnalytics(businessId: string, from: Date, to: Date) {
  const db = await requireDb();
  const [business] = await db.select({ timezone: businesses.timezone }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  let timezone = business?.timezone || "Asia/Kolkata";
  try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date()); }
  catch { timezone = "UTC"; }
  const queueHour = sql<number>`EXTRACT(HOUR FROM (${queueEntries.joinedAt} AT TIME ZONE ${timezone}))`;
  const bookingDay = sql<string>`TO_CHAR(${bookings.createdAt} AT TIME ZONE ${timezone}, 'YYYY-MM-DD')`;
  const [bookingSummaryRows, queueSummaryRows, serviceSummaryRows, resourceCountRows, queueByHourRows, bookingsByDayRows, currentQueueRows] = await Promise.all([
    db.select({ total: count(bookings.id), confirmed: sql<number>`SUM(CASE WHEN ${bookings.status} = 'confirmed' THEN 1 ELSE 0 END)`, completed: sql<number>`SUM(CASE WHEN ${bookings.status} = 'completed' THEN 1 ELSE 0 END)`, cancelled: sql<number>`SUM(CASE WHEN ${bookings.status} = 'cancelled' THEN 1 ELSE 0 END)`, noShows: sql<number>`SUM(CASE WHEN ${bookings.status} = 'no_show' THEN 1 ELSE 0 END)` }).from(bookings).where(and(eq(bookings.businessId, businessId), gte(bookings.createdAt, from), lte(bookings.createdAt, to))),
    db.select({ averageWait: sql<number | null>`AVG(CASE WHEN ${queueEntries.calledAt} IS NOT NULL THEN EXTRACT(EPOCH FROM (${queueEntries.calledAt} - ${queueEntries.joinedAt})) / 60 END)`, volume: count(queueEntries.id), noShows: sql<number>`SUM(CASE WHEN ${queueEntries.status} = 'no_show' THEN 1 ELSE 0 END)` }).from(queueEntries).where(and(eq(queueEntries.businessId, businessId), gte(queueEntries.joinedAt, from), lte(queueEntries.joinedAt, to))),
    db.select({ averageDuration: avg(serviceSessions.durationMinutes), completed: count(serviceSessions.id), totalDuration: sql<number>`COALESCE(SUM(${serviceSessions.durationMinutes}), 0)` }).from(serviceSessions).where(and(eq(serviceSessions.businessId, businessId), gte(serviceSessions.startedAt, from), lte(serviceSessions.startedAt, to), sql`${serviceSessions.completedAt} IS NOT NULL`)),
    db.select({ total: count(resources.id) }).from(resources).where(and(eq(resources.businessId, businessId), inArray(resources.status, ["available", "busy"]))),
    db.select({ hour: queueHour, volume: count(queueEntries.id) }).from(queueEntries).where(and(eq(queueEntries.businessId, businessId), gte(queueEntries.joinedAt, from), lte(queueEntries.joinedAt, to))).groupBy(queueHour).orderBy(queueHour),
    db.select({ day: bookingDay, volume: count(bookings.id) }).from(bookings).where(and(eq(bookings.businessId, businessId), gte(bookings.createdAt, from), lte(bookings.createdAt, to))).groupBy(bookingDay).orderBy(bookingDay),
    db.select({ total: count(queueEntries.id) }).from(queueEntries).where(and(eq(queueEntries.businessId, businessId), inArray(queueEntries.status, ["waiting", "called", "in_service"]))),
  ]);
  const bookingSummary = bookingSummaryRows[0];
  const queueSummary = queueSummaryRows[0];
  const serviceSummary = serviceSummaryRows[0];
  const resourceCount = resourceCountRows[0];
  const totalResources = Number(resourceCount?.total ?? 0);
  const utilization = calculateResourceUtilization(Number(serviceSummary?.totalDuration ?? 0), totalResources, from, to);
  const queueByHour = queueByHourRows.map(row => ({ hour: Number(row.hour), volume: Number(row.volume) }));
  const bookingsByDay = bookingsByDayRows.map(row => ({ day: row.day, volume: Number(row.volume) }));
  return { totalBookings: Number(bookingSummary?.total ?? 0), confirmedBookings: Number(bookingSummary?.confirmed ?? 0), completedServices: Number(serviceSummary?.completed ?? 0), cancelledBookings: Number(bookingSummary?.cancelled ?? 0), noShows: Number(queueSummary?.noShows ?? 0) + Number(bookingSummary?.noShows ?? 0), queueVolume: Number(queueSummary?.volume ?? 0), averageWaitMinutes: roundedMetric(queueSummary?.averageWait), averageServiceDurationMinutes: roundedMetric(serviceSummary?.averageDuration), currentQueueLength: Number(currentQueueRows[0]?.total ?? 0), resourceUtilizationPercent: utilization, queueByHour, bookingsByDay };
}

export async function getPlatformStatistics() {
  const db = await requireDb();
  const [userCount, businessCount, liveQueueCount, bookingCount] = await Promise.all([
    db.select({ total: count(users.id) }).from(users),
    db.select({ total: count(businesses.id) }).from(businesses),
    db.select({ total: count(queueEntries.id) }).from(queueEntries).where(inArray(queueEntries.status, ["waiting", "called", "in_service"])),
    db.select({ total: count(bookings.id) }).from(bookings),
  ]);
  return { users: Number(userCount[0]?.total ?? 0), businesses: Number(businessCount[0]?.total ?? 0), liveQueueEntries: Number(liveQueueCount[0]?.total ?? 0), bookings: Number(bookingCount[0]?.total ?? 0) };
}

export async function getAdminRecords() {
  const db = await requireDb();
  const [accountRows, businessRows] = await Promise.all([
    db.select({ id: users.id, name: users.name, email: users.email, role: users.role, createdAt: users.createdAt, lastSignedIn: users.lastSignedIn }).from(users).orderBy(desc(users.createdAt)).limit(100),
    db.select({ business: businesses, owner: users }).from(businesses).innerJoin(users, eq(users.id, businesses.ownerId)).orderBy(desc(businesses.createdAt)).limit(100),
  ]);
  return { accounts: accountRows, businesses: businessRows };
}
