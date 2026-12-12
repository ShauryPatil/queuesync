import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { ENV } from "./_core/env";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import * as db from "./db";
import { canTransitionQueue, transitionEvent } from "./queue-state";
import { canTransitionBooking, type BookingLifecycleStatus } from "./booking-state";
import { emitMerchantEvent, emitPublicBusinessEvent, emitUserEvent } from "./realtime";
import { deriveWaitEstimate } from "./wait-time";
import type { QueueStatus, RealtimeEventName } from "../shared/types";
import { QUEUE_STAGE_KEYS, resolveQueueStageColors } from "../shared/queueStageColors";
import { SERVICE_INTAKE_FIELD_TYPES } from "../shared/types";
import { validateIntakeResponses } from "./service-intake";
import { BUSINESS_PRESET_IDS } from "../shared/businessPresets";
import { businessLocalDateTimeToUtc } from "./business-scheduling";
import { notificationEventKey } from "./notification-idempotency";
import { analyticsRangeIssue } from "./analytics-metrics";

const businessInput = z.object({
  name: z.string().min(2).max(160),
  slug: z.string().min(3).max(180).regex(/^[a-z0-9-]+$/),
  category: z.string().min(2).max(80),
  preset: z.enum(BUSINESS_PRESET_IDS).default("CUSTOM"),
  description: z.string().max(1200).optional(),
  address: z.string().max(500).optional(),
  area: z.string().max(120).optional(),
  phone: z.string().max(40).optional(),
  timezone: z.string().min(3).max(80).default("Asia/Kolkata"),
  defaultServiceDurationMinutes: z.number().int().min(5).max(480).default(30),
});

const resourceInput = z.object({
  name: z.string().min(2).max(160),
  resourceType: z.string().min(2).max(100),
  specialty: z.string().trim().max(120).optional(),
  diningSection: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(600).optional(),
  capacity: z.number().int().min(1).max(100).default(1),
  configuredServiceDurationMinutes: z.number().int().min(5).max(480).default(30),
  isPublic: z.enum(["yes", "no"]).default("yes"),
});

const serviceInput = z.object({
  name: z.string().min(2).max(160),
  description: z.string().max(600).optional(),
  durationMinutes: z.number().int().min(5).max(480).default(30),
  bufferMinutes: z.number().int().min(0).max(240).default(0),
  capacity: z.number().int().min(1).max(100).default(1),
  priceCents: z.number().int().min(0).max(10_000_000).optional(),
  intakeFields: z.array(z.object({ id: z.string().regex(/^[a-z0-9_-]{1,64}$/), label: z.string().trim().min(1).max(100), type: z.enum(SERVICE_INTAKE_FIELD_TYPES), required: z.boolean(), options: z.array(z.string().trim().min(1).max(100)).max(20).optional() }).superRefine((field, ctx) => {
    if (field.type === "select" && !field.options?.length) ctx.addIssue({ code: "custom", message: "Select fields need at least one option.", path: ["options"] });
    if (field.type !== "select" && field.options?.length) ctx.addIssue({ code: "custom", message: "Only select fields can have options.", path: ["options"] });
  })).max(12).default([]),
});

const queuePrioritiesInput = z.array(z.object({ id: z.string().regex(/^[a-z0-9-]{1,40}$/), label: z.string().trim().min(1).max(40), weight: z.number().int().min(0).max(100) })).min(2).max(8).superRefine((items, ctx) => {
  if (!items.some(item => item.weight === 0)) ctx.addIssue({ code: "custom", message: "Keep one normal-priority level with weight 0." });
  if (new Set(items.map(item => item.id)).size !== items.length) ctx.addIssue({ code: "custom", message: "Priority level identifiers must be unique." });
  if (new Set(items.map(item => item.label.toLocaleLowerCase())).size !== items.length) ctx.addIssue({ code: "custom", message: "Priority level names must be unique." });
  if (new Set(items.map(item => item.weight)).size !== items.length) ctx.addIssue({ code: "custom", message: "Each priority level needs a distinct weight." });
});

const intakeResponsesInput = z.record(z.string().min(1).max(64), z.union([z.string().max(2000), z.boolean()])).superRefine((responses, ctx) => {
  if (Object.keys(responses).length > 12) ctx.addIssue({ code: "custom", message: "A service can ask for at most 12 information fields." });
}).default({});

const queueStageColorsInput = z.object(Object.fromEntries(QUEUE_STAGE_KEYS.map(stage => [stage, z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit hexadecimal color.")])) as Record<(typeof QUEUE_STAGE_KEYS)[number], z.ZodString>);

function event<T extends Record<string, unknown>>(name: RealtimeEventName, businessId: string, payload: T) {
  return { event: name, businessId, payload, emittedAt: new Date().toISOString() };
}

async function assertBusinessMember(userId: number, role: string, businessId: string) {
  if (role === "admin") return;
  const member = await db.getMember(businessId, userId);
  if (!member) throw new TRPCError({ code: "FORBIDDEN", message: "You are not authorized to access this business." });
}

async function assertBusinessScheduler(userId: number, role: string, businessId: string) {
  if (role === "admin") return;
  const member = await db.getMember(businessId, userId);
  if (!member || member.role === "staff") throw new TRPCError({ code: "FORBIDDEN", message: "Only business owners and managers can change scheduling settings." });
}

async function getOwnedResource(businessId: string, resourceId: string) {
  const resources = await db.listBusinessResources(businessId, true);
  const resource = resources.find(candidate => candidate.id === resourceId);
  if (!resource) throw new TRPCError({ code: "NOT_FOUND", message: "Resource not found in this business." });
  return resource;
}

async function getOwnedService(businessId: string, serviceId: string, includeInactive = false) {
  const service = await db.getBusinessService(businessId, serviceId, includeInactive);
  if (!service) throw new TRPCError({ code: "NOT_FOUND", message: "Service not found in this business." });
  return service;
}

async function publishNotification(input: { userId: number; businessId: string; type: string; title: string; message: string; metadata?: Record<string, unknown> }) {
  const eventKey = notificationEventKey(input);
  const result = await db.createNotification({ ...input, eventKey });
  const notification = result.notification;
  if (!notification) return notification;
  // Only the insert winner should broadcast; a replay can read the row but must
  // not create another realtime or native notification.
  if (!result.inserted) return notification;
  emitUserEvent(input.userId, event("notification:created", input.businessId, { notification }));
  return notification;
}

async function publishBusinessNotification(input: { businessId: string; type: string; title: string; message: string; metadata?: Record<string, unknown> }) {
  const members = await db.getBusinessMemberUserIds(input.businessId);
  return Promise.all(members.map(member => publishNotification({ userId: member.userId, ...input })));
}

async function getQueueSnapshot(queueEntryId: string) {
  const entry = await db.getQueueEntry(queueEntryId);
  if (!entry) throw new TRPCError({ code: "NOT_FOUND", message: "Queue entry not found." });
  const business = await db.getBusinessById(entry.businessId);
  if (!business) throw new TRPCError({ code: "NOT_FOUND", message: "Business not found." });
  const service = entry.serviceId ? await db.getBusinessService(entry.businessId, entry.serviceId, true) : undefined;
  const peopleAhead = await db.getQueueEntriesAhead(entry.businessId, entry.joinedAt, entry.id, entry.resourceId ?? undefined, entry.priorityWeight);
  const historical = await db.getHistoricalAverageDuration(entry.businessId, entry.resourceId ?? undefined);
  const eligibleResources = await db.listAvailableResources(entry.businessId, entry.resourceId ?? undefined);
  const activeServiceCount = peopleAhead.filter(item => item.status === "called" || item.status === "in_service").length;
  const estimatedWait = deriveWaitEstimate({ peopleAhead: peopleAhead.length, activeServiceCount, availableResourceCount: eligibleResources.length, historicalAverageMinutes: historical.averageMinutes, configuredDurationMinutes: eligibleResources[0]?.configuredServiceDurationMinutes ?? business.defaultServiceDurationMinutes });
  if (entry.status === "waiting" || entry.status === "called") await db.updateQueueEntry(entry.id, { estimatedWaitMinutes: estimatedWait.minutes ?? undefined, estimationBasis: estimatedWait.basis });
  const position = entry.status === "waiting" ? peopleAhead.filter(item => item.status === "waiting" || item.status === "called").length + 1 : null;
  return { queueEntryId: entry.id, businessId: entry.businessId, status: entry.status, position, peopleAhead: peopleAhead.length, estimatedWait, resourceId: entry.resourceId, priorityLabel: entry.priorityLabel, intakeResponses: entry.intakeResponses, service: service ? { id: service.id, name: service.name, intakeFields: service.intakeFields } : null, joinedAt: entry.joinedAt, updatedAt: entry.updatedAt };
}

async function publishWaitTimeUpdates(businessId: string, previousPositions?: Map<number, number | null>) {
  const entries = await db.listLiveQueue(businessId);
  await Promise.all(entries.map(async ({ entry }) => {
    const snapshot = await getQueueSnapshot(entry.id);
    await emitMerchantEvent(event("wait-time:updated", businessId, { snapshot }));
    if (entry.customerId !== null) emitUserEvent(entry.customerId, event("wait-time:updated", businessId, { snapshot }));
    const previousPosition = entry.customerId === null ? undefined : previousPositions?.get(entry.customerId);
    if (entry.customerId !== null && previousPositions && previousPosition !== undefined && previousPosition !== snapshot.position && snapshot.status === "waiting") {
      await publishNotification({ userId: entry.customerId, businessId, type: "queue_position_changed", title: "Queue position updated", message: `Your position changed from ${previousPosition === null ? "—" : `#${previousPosition}`} to #${snapshot.position}.`, metadata: { queueEntryId: entry.id, previousPosition, position: snapshot.position } });
    }
  }));
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      ctx.res.clearCookie(COOKIE_NAME, { ...getSessionCookieOptions(ctx.req), maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  businesses: router({
    list: publicProcedure.input(z.object({ category: z.string().optional(), query: z.string().max(160).optional(), availableOnly: z.boolean().optional(), openNow: z.boolean().optional() }).default({})).query(({ input }) => db.listBusinesses(input)),
    mine: protectedProcedure.query(async ({ ctx }) => {
      const all = await db.listBusinesses({});
      const memberships = await Promise.all(all.map(async item => ({ item, member: await db.getMember(item.business.id, ctx.user.id) })));
      return memberships.filter(record => ctx.user.role === "admin" || Boolean(record.member)).map(record => record.item);
    }),
    get: publicProcedure.input(z.object({ businessId: z.string() })).query(async ({ input }) => {
      const business = await db.getBusinessById(input.businessId);
      if (!business || business.isActive !== "active") throw new TRPCError({ code: "NOT_FOUND", message: "Business not found." });
      const [resourceRows, scheduleRows, services, assignmentRows] = await Promise.all([db.listBusinessResources(input.businessId), db.listBusinessSchedules(input.businessId), db.listBusinessServices(input.businessId), db.listPublicResourceServiceLinks(input.businessId)]);
      const hasProfessionalResources = business.preset === "CLINIC" || business.preset === "SALON";
      const resources = hasProfessionalResources ? resourceRows.filter(resource => Boolean(resource.specialty)) : resourceRows;
      const schedules = hasProfessionalResources ? scheduleRows.filter(schedule => !schedule.resourceId) : scheduleRows;
      const assignments = hasProfessionalResources ? assignmentRows.filter(assignment => Boolean(assignment.resource.specialty)) : assignmentRows;
      return { business, resources, schedules, services, assignments };
    }),
    create: protectedProcedure.input(businessInput).mutation(async ({ ctx, input }) => {
      const business = await db.createBusiness({ ownerId: ctx.user.id, ...input });
      await db.setUserRole(ctx.user.id, "merchant");
      await db.createEvent({ businessId: business?.id, actorId: ctx.user.id, eventType: "BUSINESS_CREATED" });
      return business;
    }),
    update: protectedProcedure.input(z.object({ businessId: z.string(), changes: businessInput.partial().omit({ slug: true }) })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      const business = await db.updateBusiness(input.businessId, input.changes);
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, eventType: "BUSINESS_UPDATED" });
      return business;
    }),
    updateBookingLimits: protectedProcedure.input(z.object({
      businessId: z.string(),
      minimumAdvanceMinutes: z.number().int().min(0).max(10_080).nullable(),
      maximumAdvanceDays: z.number().int().min(0).max(365).nullable(),
      maximumBookingsPerCustomerPerDay: z.number().int().min(1).max(30).nullable(),
    })).mutation(async ({ ctx, input }) => {
      await assertBusinessScheduler(ctx.user.id, ctx.user.role, input.businessId);
      const limits = {
        ...(input.minimumAdvanceMinutes === null ? {} : { minimumAdvanceMinutes: input.minimumAdvanceMinutes }),
        ...(input.maximumAdvanceDays === null ? {} : { maximumAdvanceDays: input.maximumAdvanceDays }),
        ...(input.maximumBookingsPerCustomerPerDay === null ? {} : { maximumBookingsPerCustomerPerDay: input.maximumBookingsPerCustomerPerDay }),
      };
      if (!await db.updateBusinessBookingLimits(input.businessId, limits)) throw new TRPCError({ code: "NOT_FOUND", message: "Business not found." });
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, eventType: "BOOKING_LIMITS_UPDATED" });
      return { success: true, limits };
    }),
    queueStageColors: protectedProcedure.input(z.object({ businessId: z.string(), colors: queueStageColorsInput })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      const business = await db.updateBusinessQueueStageColors(input.businessId, resolveQueueStageColors({ queueStageColors: input.colors }));
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, eventType: "QUEUE_STAGE_COLORS_UPDATED", metadata: { queueStageColors: input.colors } });
      return business;
    }),
  }),
  resources: router({
    list: protectedProcedure.input(z.object({ businessId: z.string() })).query(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      return db.listBusinessResources(input.businessId, true);
    }),
    create: protectedProcedure.input(z.object({ businessId: z.string(), resource: resourceInput })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      const resource = await db.createResource({ businessId: input.businessId, ...input.resource });
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, resourceId: resource.id, eventType: "RESOURCE_CREATED" });
      await emitMerchantEvent(event("resource:updated", input.businessId, { resource }));
      if (resource.isPublic === "yes") emitPublicBusinessEvent(event("resource:updated", input.businessId, { catalog: "resource" }));
      return resource;
    }),
    update: protectedProcedure.input(z.object({ businessId: z.string(), resourceId: z.string(), changes: resourceInput.partial().extend({ specialty: z.string().trim().max(120).nullable().optional(), diningSection: z.string().trim().max(120).nullable().optional(), status: z.enum(["available", "busy", "offline", "maintenance"]).optional() }) })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      const previousResource = await getOwnedResource(input.businessId, input.resourceId);
      const resource = await db.updateResource(input.resourceId, input.changes);
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, resourceId: input.resourceId, eventType: "RESOURCE_STATUS_CHANGED", metadata: { status: resource?.status } });
      await emitMerchantEvent(event("resource:updated", input.businessId, { resource }));
      if (resource && (previousResource.isPublic === "yes" || resource.isPublic === "yes")) {
        emitPublicBusinessEvent(event("resource:updated", input.businessId, { catalog: "resource" }));
      }
      await publishWaitTimeUpdates(input.businessId);
      return resource;
    }),
  }),
  services: router({
    list: protectedProcedure.input(z.object({ businessId: z.string() })).query(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      const [serviceRows, assignments] = await Promise.all([db.listBusinessServices(input.businessId, true), db.listResourceServiceLinks(input.businessId)]);
      return { services: serviceRows, assignments };
    }),
    create: protectedProcedure.input(z.object({ businessId: z.string(), service: serviceInput })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      const service = await db.createService({ businessId: input.businessId, ...input.service });
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, eventType: "SERVICE_CREATED", metadata: { serviceId: service.id } });
      await emitMerchantEvent(event("resource:updated", input.businessId, { service }));
      if (service.status === "active") emitPublicBusinessEvent(event("resource:updated", input.businessId, { catalog: "service" }));
      return service;
    }),
    update: protectedProcedure.input(z.object({ businessId: z.string(), serviceId: z.string(), changes: serviceInput.partial().extend({ status: z.enum(["active", "inactive"]).optional(), priceCents: z.number().int().min(0).max(10_000_000).nullable().optional() }) })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      const previousService = await getOwnedService(input.businessId, input.serviceId, true);
      const service = await db.updateService(input.serviceId, input.changes);
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, eventType: "SERVICE_UPDATED", metadata: { serviceId: input.serviceId, status: service?.status } });
      await emitMerchantEvent(event("resource:updated", input.businessId, { service }));
      if (service && (previousService.status === "active" || service.status === "active")) {
        emitPublicBusinessEvent(event("resource:updated", input.businessId, { catalog: "service" }));
      }
      return service;
    }),
    assignResource: protectedProcedure.input(z.object({ businessId: z.string(), serviceId: z.string(), resourceId: z.string() })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      await Promise.all([getOwnedService(input.businessId, input.serviceId, true), getOwnedResource(input.businessId, input.resourceId)]);
      const assignment = await db.assignServiceToResource(input.resourceId, input.serviceId);
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, resourceId: input.resourceId, eventType: "SERVICE_ASSIGNED_TO_RESOURCE", metadata: { serviceId: input.serviceId } });
      emitPublicBusinessEvent(event("resource:updated", input.businessId, { catalog: "service" }));
      return assignment;
    }),
  }),
  schedules: router({
    list: protectedProcedure.input(z.object({ businessId: z.string() })).query(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      return db.listBusinessSchedules(input.businessId);
    }),
    create: protectedProcedure.input(z.object({ businessId: z.string(), resourceId: z.string().optional(), dayOfWeek: z.number().int().min(0).max(6), opensAt: z.string().regex(/^\d{2}:\d{2}$/), closesAt: z.string().regex(/^\d{2}:\d{2}$/), isOpen: z.enum(["yes", "no"]).default("yes") })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      if (input.resourceId) {
        const resource = await getOwnedResource(input.businessId, input.resourceId);
        if (resource.status !== "available") throw new TRPCError({ code: "CONFLICT", message: "The selected resource is not currently available for the live queue." });
      }
      await db.createSchedule(input);
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, resourceId: input.resourceId, eventType: "SCHEDULE_CREATED" });
      emitPublicBusinessEvent(event("resource:updated", input.businessId, { catalog: "resource" }));
      return { success: true };
    }),
  }),
  scheduleExceptions: router({
    list: protectedProcedure.input(z.object({ businessId: z.string() })).query(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      return db.listBusinessScheduleExceptions(input.businessId);
    }),
    create: protectedProcedure.input(z.object({
      businessId: z.string(),
      kind: z.enum(["closed", "special_hours"]),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      startsAt: z.string().regex(/^\d{2}:\d{2}$/),
      endsAt: z.string().regex(/^\d{2}:\d{2}$/),
      allDay: z.boolean().default(false),
      reason: z.string().trim().max(240).optional(),
    })).mutation(async ({ ctx, input }) => {
      await assertBusinessScheduler(ctx.user.id, ctx.user.role, input.businessId);
      const business = await db.getBusinessById(input.businessId);
      if (!business) throw new TRPCError({ code: "NOT_FOUND", message: "Business not found." });
      if (input.kind === "special_hours" && input.allDay) throw new TRPCError({ code: "BAD_REQUEST", message: "Special opening hours need a start and end time." });
      const start = businessLocalDateTimeToUtc(input.date, input.allDay ? "00:00" : input.startsAt, business.timezone);
      const endDate = input.allDay ? new Date(`${input.date}T12:00:00Z`) : null;
      if (endDate) endDate.setUTCDate(endDate.getUTCDate() + 1);
      const nextDate = endDate ? endDate.toISOString().slice(0, 10) : input.date;
      const end = businessLocalDateTimeToUtc(nextDate, input.allDay ? "00:00" : input.endsAt, business.timezone);
      if (!start || !end || end <= start) throw new TRPCError({ code: "BAD_REQUEST", message: "Enter a valid time range in the business timezone." });
      const exception = await db.createBusinessScheduleException({ businessId: input.businessId, kind: input.kind, startsAt: start, endsAt: end, reason: input.reason || undefined, createdBy: ctx.user.id });
      if (!exception) throw new TRPCError({ code: "NOT_FOUND", message: "Business not found." });
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, eventType: input.kind === "closed" ? "BUSINESS_CLOSURE_CREATED" : "SPECIAL_HOURS_CREATED", metadata: { exceptionId: exception.id } });
      emitPublicBusinessEvent(event("resource:updated", input.businessId, { catalog: "availability" }));
      return exception;
    }),
    deactivate: protectedProcedure.input(z.object({ businessId: z.string(), exceptionId: z.string() })).mutation(async ({ ctx, input }) => {
      await assertBusinessScheduler(ctx.user.id, ctx.user.role, input.businessId);
      const exception = await db.deactivateBusinessScheduleException(input.businessId, input.exceptionId);
      if (!exception) throw new TRPCError({ code: "NOT_FOUND", message: "Scheduling exception not found." });
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, eventType: "BUSINESS_SCHEDULE_EXCEPTION_DEACTIVATED", metadata: { exceptionId: exception.id } });
      emitPublicBusinessEvent(event("resource:updated", input.businessId, { catalog: "availability" }));
      return { success: true };
    }),
  }),
  slots: router({
    listPublic: publicProcedure.input(z.object({ businessId: z.string(), from: z.coerce.date(), to: z.coerce.date(), serviceId: z.string().optional(), partySize: z.number().int().min(1).max(100).default(1), diningSection: z.string().trim().min(1).max(120).optional(), professionalResourceId: z.string().optional() })).query(({ input }) => db.listSlots(input.businessId, input.from, input.to, input.serviceId, input.partySize, input.diningSection, input.professionalResourceId)),
    create: protectedProcedure.input(z.object({ businessId: z.string(), resourceId: z.string(), serviceId: z.string().optional(), startsAt: z.coerce.date(), endsAt: z.coerce.date(), capacity: z.number().int().min(1).max(100).default(1), status: z.enum(["available", "blocked", "closed"]).default("available") })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      if (!input.serviceId) throw new TRPCError({ code: "BAD_REQUEST", message: "Create service-specific booking slots from Manage services so customer bookings retain their service context." });
      const business = await db.getBusinessById(input.businessId);
      await getOwnedResource(input.businessId, input.resourceId);
      const service = await getOwnedService(input.businessId, input.serviceId);
      if (!await db.isResourceAssignedToService(input.resourceId, input.serviceId)) throw new TRPCError({ code: "CONFLICT", message: "Assign this service to the selected resource before publishing a slot." });
      if (input.endsAt <= input.startsAt) throw new TRPCError({ code: "BAD_REQUEST", message: "Slot end time must be after its start time." });
      if ((business.preset === "RESTAURANT" || business.preset === "SALON") && input.endsAt.getTime() - input.startsAt.getTime() < (service.durationMinutes + service.bufferMinutes) * 60_000) throw new TRPCError({ code: "BAD_REQUEST", message: business.preset === "SALON" ? "The published time must cover the service duration and buffer." : "The published time must cover the dining service duration and buffer." });
      if (!await db.isSlotWithinBusinessSchedule(input.businessId, input.resourceId, input.startsAt, input.endsAt)) throw new TRPCError({ code: "BAD_REQUEST", message: business.preset === "SALON" ? "This appointment time is outside salon or staff working hours." : business.preset === "CLINIC" ? "This appointment time is outside the clinic or professional schedule." : "This time is outside the configured restaurant opening hours or table schedule." });
      const slot = await db.createSlot(input);
      if (!slot) throw new TRPCError({ code: "NOT_FOUND", message: "The selected resource is no longer available." });
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, resourceId: input.resourceId, eventType: "SLOT_CREATED", metadata: { slotId: slot.id } });
      emitPublicBusinessEvent(event("resource:updated", input.businessId, { catalog: "resource" }));
      return slot;
    }),
  }),
  bookings: router({
    create: protectedProcedure.input(z.object({ businessId: z.string(), resourceId: z.string().optional(), serviceId: z.string().optional(), slotId: z.string(), startsAt: z.coerce.date(), endsAt: z.coerce.date(), partySize: z.number().int().min(1).max(100).default(1), diningSection: z.string().trim().min(1).max(120).optional(), notes: z.string().max(800).optional() })).mutation(async ({ ctx, input }) => {
      const business = await db.getBusinessById(input.businessId);
      if (!business || business.isActive !== "active") throw new TRPCError({ code: "NOT_FOUND", message: "Business is not available for booking." });
      if (business.preset === "RESTAURANT" && input.resourceId) throw new TRPCError({ code: "BAD_REQUEST", message: "Tables are assigned automatically by this restaurant." });
      if (business.preset !== "RESTAURANT" && business.preset !== "CLINIC" && business.preset !== "SALON" && !input.resourceId) throw new TRPCError({ code: "BAD_REQUEST", message: "Select an available resource for this booking." });
      if ((business.preset === "CLINIC" || business.preset === "SALON") && !input.serviceId) throw new TRPCError({ code: "BAD_REQUEST", message: business.preset === "SALON" ? "Select a salon service." : "Select an appointment service." });
      const resource = input.resourceId ? await getOwnedResource(input.businessId, input.resourceId) : undefined;
      if (resource && (resource.status === "offline" || resource.status === "maintenance")) throw new TRPCError({ code: "CONFLICT", message: "This resource is not currently bookable." });
      if (business.preset === "CLINIC" && resource && !resource.specialty) throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a clinic professional, not a room or equipment resource." });
      if (business.preset === "SALON" && resource && !resource.specialty) throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a salon professional, not a chair or treatment resource." });
      if (input.endsAt <= input.startsAt || input.startsAt <= new Date()) throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a valid future time range." });
      if (input.serviceId) {
        const service = await getOwnedService(input.businessId, input.serviceId);
        if ((business.preset === "RESTAURANT" || business.preset === "SALON") && input.endsAt.getTime() - input.startsAt.getTime() < (service.durationMinutes + service.bufferMinutes) * 60_000) throw new TRPCError({ code: "BAD_REQUEST", message: business.preset === "SALON" ? "This time slot is shorter than the service duration and buffer." : "This time slot is shorter than the dining service duration and buffer." });
        if (input.resourceId && !await db.isResourceAssignedToService(input.resourceId, input.serviceId)) throw new TRPCError({ code: "CONFLICT", message: "The selected resource cannot provide this service." });
        if (business.preset === "SALON" && !await db.hasProfessionalForService(input.businessId, input.serviceId)) throw new TRPCError({ code: "CONFLICT", message: "Assign this service to at least one active stylist or professional before taking bookings." });
      }
      const booking = await db.createBookingIfAvailable({ ...input, customerId: ctx.user.id });
      if (!booking) throw new TRPCError({ code: "CONFLICT", message: "This time is unavailable or outside the business booking limits. Refresh availability and choose another time." });
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, resourceId: booking.resourceId, bookingId: booking.id, eventType: "BOOKING_CREATED" });
      const isRestaurant = business.preset === "RESTAURANT";
      const isProfessionalPreset = business.preset === "CLINIC" || business.preset === "SALON";
      await publishNotification({ userId: ctx.user.id, businessId: input.businessId, type: isRestaurant ? "reservation_pending" : "booking_confirmed", title: isRestaurant ? "Reservation request sent" : isProfessionalPreset ? `${business.preset === "SALON" ? "Appointment" : "Appointment"} confirmed` : "Booking confirmed", message: isRestaurant ? `Your reservation request was sent to ${business.name}.` : isProfessionalPreset ? `Your appointment with ${business.name} is confirmed.` : `Your booking with ${business.name} is confirmed.`, metadata: { bookingId: booking.id } });
      await publishBusinessNotification({ businessId: input.businessId, type: isRestaurant ? "reservation_received" : "booking_received", title: isRestaurant ? "Reservation request received" : isProfessionalPreset ? "New appointment booked" : "New booking received", message: isRestaurant ? "A customer requested a reservation." : business.preset === "CLINIC" ? "A patient booked an appointment." : isProfessionalPreset ? "A customer booked a salon service." : "A customer created a confirmed booking.", metadata: { bookingId: booking.id } });
      await emitMerchantEvent(event("booking:created", input.businessId, { changed: "bookings" }));
      return isRestaurant ? { ...booking, resourceId: "", slotId: null } : booking;
    }),
    mine: protectedProcedure.query(({ ctx }) => db.listCustomerBookings(ctx.user.id)),
    merchantList: protectedProcedure.input(z.object({ businessId: z.string(), from: z.coerce.date().optional(), to: z.coerce.date().optional() })).query(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      return db.listMerchantBookings(input.businessId, input.from, input.to);
    }),
    checkIn: protectedProcedure.input(z.object({ businessId: z.string(), bookingId: z.string() })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      const business = await db.getBusinessById(input.businessId);
      if (business?.preset !== "CLINIC" && business?.preset !== "SALON") throw new TRPCError({ code: "BAD_REQUEST", message: "Appointment check-in is available for clinic and salon workspaces only." });
      const booking = await db.getBookingForBusiness(input.bookingId, input.businessId);
      if (!booking) throw new TRPCError({ code: "NOT_FOUND", message: "Appointment not found." });
      let entry;
      try {
        entry = await db.checkInProfessionalBooking(booking.id, input.businessId);
      } catch (error) {
        if ((error as { code?: string }).code === "23505") throw new TRPCError({ code: "CONFLICT", message: "This customer already has an active queue entry." });
        throw error;
      }
      if (!entry) throw new TRPCError({ code: "CONFLICT", message: "This appointment is already checked in or is no longer eligible for check-in." });
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, resourceId: booking.resourceId, bookingId: booking.id, queueEntryId: entry.id, eventType: business.preset === "SALON" ? "SALON_CUSTOMER_CHECKED_IN" : "CLINIC_PATIENT_CHECKED_IN" });
      await emitMerchantEvent(event("queue:joined", input.businessId, { changed: "queue" }));
      emitUserEvent(booking.customerId, event("booking:updated", input.businessId, { bookingId: booking.id, status: "arrived" }));
      await publishNotification({ userId: booking.customerId, businessId: input.businessId, type: business.preset === "SALON" ? "salon_checked_in" : "clinic_checked_in", title: "You are checked in", message: business.preset === "SALON" ? `You are checked in at ${business.name}. Staff will call you when it is your turn.` : `You have checked in at ${business.name}. Please wait for clinic staff to call you.`, metadata: { bookingId: booking.id } });
      return { entry, snapshot: await getQueueSnapshot(entry.id) };
    }),
    clinicEndStatus: protectedProcedure.input(z.object({ businessId: z.string(), bookingId: z.string(), to: z.enum(["cancelled", "no_show"]) })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      const business = await db.getBusinessById(input.businessId);
      if (business?.preset !== "CLINIC" && business?.preset !== "SALON") throw new TRPCError({ code: "BAD_REQUEST", message: "This appointment action is available for clinic and salon workspaces only." });
      const booking = await db.getBookingForBusiness(input.bookingId, input.businessId);
      if (!booking) throw new TRPCError({ code: "NOT_FOUND", message: "Appointment not found." });
      const updated = await db.setProfessionalBookingEndStatus(booking.id, input.businessId, input.to);
      if (!updated) throw new TRPCError({ code: "CONFLICT", message: "This appointment cannot move to that status." });
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, resourceId: updated.resourceId, bookingId: updated.id, eventType: `${business.preset}_APPOINTMENT_${input.to.toUpperCase()}` });
      await emitMerchantEvent(event("booking:updated", input.businessId, { changed: "bookings" }));
      emitUserEvent(updated.customerId, event("booking:updated", input.businessId, { bookingId: updated.id, status: updated.status }));
      await publishNotification({ userId: updated.customerId, businessId: input.businessId, type: `${business.preset.toLowerCase()}_appointment_${input.to}`, title: `Appointment ${input.to.replace("_", " ")}`, message: `Your appointment with ${business.name} was ${input.to.replace("_", " ")}.`, metadata: { bookingId: updated.id } });
      return updated;
    }),
    transition: protectedProcedure.input(z.object({ businessId: z.string(), bookingId: z.string(), to: z.enum(["confirmed", "arrived", "seated", "completed", "cancelled", "no_show"]) })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      const business = await db.getBusinessById(input.businessId);
      if (business?.preset !== "RESTAURANT") throw new TRPCError({ code: "BAD_REQUEST", message: "This reservation workflow is only enabled for restaurants." });
      const existing = await db.getBookingForBusiness(input.bookingId, input.businessId);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND", message: "Reservation not found in this business." });
      if (!canTransitionBooking(existing.status as BookingLifecycleStatus, input.to)) throw new TRPCError({ code: "CONFLICT", message: "That reservation status change is not allowed." });
      const booking = await db.transitionRestaurantBooking(input.bookingId, input.businessId, input.to as BookingLifecycleStatus);
      if (!booking) throw new TRPCError({ code: "CONFLICT", message: "The reservation changed or cannot move to that status." });
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, resourceId: booking.resourceId, bookingId: booking.id, eventType: `BOOKING_${input.to.toUpperCase()}` });
      await emitMerchantEvent(event("booking:updated", input.businessId, { booking: { id: booking.id, status: booking.status, startsAt: booking.startsAt, endsAt: booking.endsAt, partySize: booking.partySize, resourceId: booking.resourceId } }));
      emitUserEvent(booking.customerId, event("booking:updated", input.businessId, { bookingId: booking.id, status: booking.status, startsAt: booking.startsAt, endsAt: booking.endsAt, partySize: booking.partySize }));
      await publishNotification({ userId: booking.customerId, businessId: input.businessId, type: `reservation_${booking.status}`, title: `Reservation ${booking.status.replace("_", " ")}`, message: `Your reservation with ${business.name} is now ${booking.status.replace("_", " ")}.`, metadata: { bookingId: booking.id } });
      return booking;
    }),
    cancel: protectedProcedure.input(z.object({ bookingId: z.string(), reason: z.string().max(500).optional() })).mutation(async ({ ctx, input }) => {
      const existing = (await db.listCustomerBookings(ctx.user.id)).find(record => record.booking.id === input.bookingId);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND", message: "Booking not found." });
      if (!["pending", "confirmed"].includes(existing.booking.status)) throw new TRPCError({ code: "CONFLICT", message: "This booking can no longer be cancelled." });
      const booking = await db.cancelBooking(input.bookingId, ctx.user.id, input.reason);
      await db.createEvent({ businessId: existing.booking.businessId, actorId: ctx.user.id, resourceId: existing.booking.resourceId, bookingId: input.bookingId, eventType: "BOOKING_CANCELLED" });
      await emitMerchantEvent(event("booking:updated", existing.booking.businessId, { booking }));
      emitUserEvent(ctx.user.id, event("booking:updated", existing.booking.businessId, { bookingId: booking.id, status: booking.status }));
      await publishNotification({ userId: ctx.user.id, businessId: existing.booking.businessId, type: "booking_cancelled", title: "Booking cancelled", message: "Your booking was cancelled.", metadata: { bookingId: booking.id } });
      await publishBusinessNotification({ businessId: existing.booking.businessId, type: "booking_cancelled", title: "Booking cancelled", message: "A customer cancelled a booking.", metadata: { bookingId: booking.id } });
      return booking;
    }),
  }),
  queue: router({
    priorityOptions: protectedProcedure.input(z.object({ businessId: z.string() })).query(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      return db.getBusinessQueuePriorities(input.businessId);
    }),
    configurePriorities: protectedProcedure.input(z.object({ businessId: z.string(), priorities: queuePrioritiesInput })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      if ((await db.getBusinessById(input.businessId))?.preset === "CLINIC") throw new TRPCError({ code: "BAD_REQUEST", message: "Clinic queue position is administrative only; use staff check-in order rather than priority levels." });
      await db.updateBusinessQueuePriorities(input.businessId, input.priorities);
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, eventType: "QUEUE_PRIORITY_LEVELS_UPDATED", metadata: { priorities: input.priorities } });
      await emitMerchantEvent(event("resource:updated", input.businessId, { priorityOptions: input.priorities }));
      return input.priorities;
    }),
    setPriority: protectedProcedure.input(z.object({ queueEntryId: z.string(), priorityId: z.string(), reason: z.string().trim().max(300).optional() })).mutation(async ({ ctx, input }) => {
      const entry = await db.getQueueEntry(input.queueEntryId);
      if (!entry) throw new TRPCError({ code: "NOT_FOUND", message: "Queue entry not found." });
      await assertBusinessMember(ctx.user.id, ctx.user.role, entry.businessId);
      if ((await db.getBusinessById(entry.businessId))?.preset === "CLINIC") throw new TRPCError({ code: "BAD_REQUEST", message: "Clinic queue position is administrative only; clinical priority must be managed by qualified staff." });
      if (entry.status !== "waiting" && entry.status !== "called") throw new TRPCError({ code: "CONFLICT", message: "Priority can only be changed before service starts." });
      const options = await db.getBusinessQueuePriorities(entry.businessId);
      const selected = options.find(option => option.id === input.priorityId);
      if (!selected) throw new TRPCError({ code: "BAD_REQUEST", message: "Select a priority level configured for this business." });
      const liveEntries = await db.listLiveQueue(entry.businessId);
      const previousPositions = new Map<number, number | null>();
      await Promise.all(liveEntries.filter(item => item.entry.customerId !== null).map(async item => previousPositions.set(item.entry.customerId!, (await getQueueSnapshot(item.entry.id)).position)));
      const oldPriority = { label: entry.priorityLabel, weight: entry.priorityWeight };
      const queueEntry = await db.updateQueueEntry(entry.id, { priorityLabel: selected.label, priorityWeight: selected.weight, priorityChangedAt: new Date(), priorityChangedBy: ctx.user.id, priorityReason: input.reason || null });
      if (!queueEntry) throw new TRPCError({ code: "NOT_FOUND", message: "Queue entry not found." });
      await db.createEvent({ businessId: entry.businessId, actorId: ctx.user.id, resourceId: entry.resourceId ?? undefined, queueEntryId: entry.id, eventType: "QUEUE_PRIORITY_CHANGED", metadata: { oldPriority, newPriority: selected, reason: input.reason || null } });
      if (entry.customerId !== null) await publishNotification({ userId: entry.customerId, businessId: entry.businessId, type: "queue_priority_changed", title: "Your queue priority changed", message: `Your entry is now marked ${selected.label}.`, metadata: { queueEntryId: entry.id, oldPriority, newPriority: selected, reason: input.reason || null } });
      const snapshot = await getQueueSnapshot(entry.id);
      await emitMerchantEvent(event("queue:updated", entry.businessId, { queueEntry, snapshot }));
      if (entry.customerId !== null) emitUserEvent(entry.customerId, event("queue:updated", entry.businessId, { queueEntry, snapshot }));
      await publishWaitTimeUpdates(entry.businessId, previousPositions);
      return { queueEntry, snapshot };
    }),
    join: protectedProcedure.input(z.object({ businessId: z.string(), resourceId: z.string().optional(), serviceId: z.string().optional(), bookingId: z.string().optional(), partySize: z.number().int().min(1).max(100).default(1), notes: z.string().max(800).optional(), intakeResponses: intakeResponsesInput })).mutation(async ({ ctx, input }) => {
      const business = await db.getBusinessById(input.businessId);
      if (!business || business.isActive !== "active") throw new TRPCError({ code: "NOT_FOUND", message: "Business is unavailable." });
      if (!await db.isBusinessOpenNow(input.businessId)) throw new TRPCError({ code: "CONFLICT", message: "This business is currently closed to new queue entries." });
      if (business.preset === "CLINIC" && !input.serviceId) throw new TRPCError({ code: "BAD_REQUEST", message: "Select an appointment service before joining the clinic queue." });
      if (business.preset === "SALON" && !input.serviceId) throw new TRPCError({ code: "BAD_REQUEST", message: "Select a salon service before joining the walk-in queue." });
      const booking = input.bookingId ? await db.getCustomerBooking(input.bookingId, ctx.user.id) : undefined;
      if (input.bookingId && (!booking || booking.businessId !== input.businessId || booking.status !== "confirmed")) throw new TRPCError({ code: "NOT_FOUND", message: "A confirmed booking for this business is required." });
      const resourceId = input.resourceId ?? booking?.resourceId ?? undefined;
      const serviceId = input.serviceId ?? booking?.serviceId ?? undefined;
      if (input.resourceId && booking && booking.resourceId !== input.resourceId) throw new TRPCError({ code: "CONFLICT", message: "The selected resource does not match this booking." });
      if (input.serviceId && booking?.serviceId && booking.serviceId !== input.serviceId) throw new TRPCError({ code: "CONFLICT", message: "The selected service does not match this booking." });
      if (resourceId) {
        const resource = await getOwnedResource(input.businessId, resourceId);
        if (business.preset === "CLINIC" && (!resource.specialty || !await db.isResourceOpenNow(input.businessId, resourceId))) throw new TRPCError({ code: "CONFLICT", message: "Choose a professional who is currently scheduled for the clinic." });
        if (business.preset === "SALON" && (!resource.specialty || !await db.isResourceOpenNow(input.businessId, resourceId))) throw new TRPCError({ code: "CONFLICT", message: "Choose a salon professional who is currently scheduled." });
      }
      let service;
      if (serviceId) {
        service = await getOwnedService(input.businessId, serviceId);
        if (!resourceId || !await db.isResourceAssignedToService(resourceId, serviceId)) throw new TRPCError({ code: "CONFLICT", message: "Choose a resource that is configured for this service." });
      }
      if (business.preset === "CLINIC" && serviceId && !await db.hasClinicProfessionalForService(input.businessId, serviceId)) throw new TRPCError({ code: "CONFLICT", message: "This appointment type has no active professional assigned yet." });
      if (business.preset === "SALON" && serviceId && !await db.hasAvailableProfessionalForServiceNow(input.businessId, serviceId)) throw new TRPCError({ code: "CONFLICT", message: "No professional assigned to this service is currently available." });
      const intakeResponses = validateIntakeResponses(service?.intakeFields ?? [], input.intakeResponses);
      const existing = await db.getActiveCustomerQueue(input.businessId, ctx.user.id);
      if (existing) throw new TRPCError({ code: "CONFLICT", message: "You already have an active queue entry for this business." });
      const normalPriority = (await db.getBusinessQueuePriorities(input.businessId)).find(option => option.weight === 0)!;
      let queueEntry;
      try {
        queueEntry = await db.createQueueEntry({ businessId: input.businessId, resourceId, serviceId, bookingId: input.bookingId, partySize: business.preset === "RESTAURANT" ? input.partySize : 1, notes: input.notes, intakeResponses, customerId: ctx.user.id, priorityLabel: normalPriority.label, priorityWeight: normalPriority.weight });
      } catch (error) {
        if ((error as { code?: string }).code === "ER_DUP_ENTRY") throw new TRPCError({ code: "CONFLICT", message: "You already have an active queue entry for this business." });
        throw error;
      }
      const snapshot = await getQueueSnapshot(queueEntry.id);
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, resourceId: input.resourceId, bookingId: input.bookingId, queueEntryId: queueEntry.id, eventType: "QUEUE_JOINED" });
      await publishNotification({ userId: ctx.user.id, businessId: input.businessId, type: "queue_joined", title: "You joined the queue", message: "Your live queue position is now available.", metadata: { queueEntryId: queueEntry.id } });
      await publishBusinessNotification({ businessId: input.businessId, type: "queue_joined", title: "Customer joined the live queue", message: "A customer is waiting for service.", metadata: { queueEntryId: queueEntry.id } });
      await emitMerchantEvent(event("queue:joined", input.businessId, { queueEntry, snapshot }));
      emitUserEvent(ctx.user.id, event("queue:updated", input.businessId, { queueEntry, snapshot }));
      await publishWaitTimeUpdates(input.businessId);
      return { queueEntry, snapshot };
    }),
    registerProfessionalWalkIn: protectedProcedure.input(z.object({ businessId: z.string(), name: z.string().trim().min(2).max(160), contact: z.string().trim().max(100).optional(), serviceId: z.string(), resourceId: z.string().optional() })).mutation(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      const business = await db.getBusinessById(input.businessId);
      if (business?.preset !== "CLINIC" && business?.preset !== "SALON") throw new TRPCError({ code: "BAD_REQUEST", message: "Staff-managed walk-in registration is available for clinic and salon workspaces only." });
      if (!await db.isBusinessOpenNow(input.businessId)) throw new TRPCError({ code: "CONFLICT", message: `The ${business.preset.toLowerCase()} is currently closed to new walk-ins.` });
      const service = await getOwnedService(input.businessId, input.serviceId);
      if (!await db.hasAvailableProfessionalForServiceNow(input.businessId, service.id)) throw new TRPCError({ code: "CONFLICT", message: "No professional assigned to this service is currently available." });
      if (input.resourceId) {
        const professional = await getOwnedResource(input.businessId, input.resourceId);
        if (!professional.specialty || professional.status !== "available" || !await db.isResourceOpenNow(input.businessId, professional.id) || !await db.isResourceAssignedToService(professional.id, service.id)) throw new TRPCError({ code: "CONFLICT", message: "Choose an available professional configured for this service." });
      }
      const queueEntry = await db.createQueueEntry({ businessId: input.businessId, customerId: null, walkInName: input.name, walkInContact: input.contact || undefined, resourceId: input.resourceId, serviceId: service.id, priorityLabel: "Normal", priorityWeight: 0 });
      await db.createEvent({ businessId: input.businessId, actorId: ctx.user.id, resourceId: input.resourceId, queueEntryId: queueEntry?.id, eventType: `${business.preset}_WALK_IN_REGISTERED` });
      await emitMerchantEvent(event("queue:joined", input.businessId, { changed: "queue" }));
      await publishBusinessNotification({ businessId: input.businessId, type: `${business.preset.toLowerCase()}_walkin_registered`, title: "Walk-in registered", message: business.preset === "SALON" ? "A customer was added to the salon queue." : "A walk-in patient was added to the waiting queue.", metadata: { queueEntryId: queueEntry?.id } });
      await publishWaitTimeUpdates(input.businessId);
      return { queueEntry, snapshot: queueEntry ? await getQueueSnapshot(queueEntry.id) : null };
    }),
    mine: protectedProcedure.input(z.object({ businessId: z.string() })).query(async ({ ctx, input }) => {
      const entry = await db.getActiveCustomerQueue(input.businessId, ctx.user.id) ?? await db.getLatestCustomerQueue(input.businessId, ctx.user.id);
      return entry ? getQueueSnapshot(entry.id) : null;
    }),
    historyMine: protectedProcedure.query(({ ctx }) => db.listCustomerQueueHistory(ctx.user.id)),
    listLive: protectedProcedure.input(z.object({ businessId: z.string() })).query(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      return db.listLiveQueue(input.businessId);
    }),
    transition: protectedProcedure.input(z.object({ queueEntryId: z.string(), to: z.enum(["called", "in_service", "completed", "no_show", "cancelled"]), resourceId: z.string().optional() })).mutation(async ({ ctx, input }) => {
      const entry = await db.getQueueEntry(input.queueEntryId);
      if (!entry) throw new TRPCError({ code: "NOT_FOUND", message: "Queue entry not found." });
      await assertBusinessMember(ctx.user.id, ctx.user.role, entry.businessId);
      const destination = input.to;
      if (destination === "in_service" && entry.status === "in_service") {
        const assignedResourceId = input.resourceId ?? entry.resourceId;
        if (assignedResourceId && assignedResourceId === entry.resourceId && await db.getServiceSession(entry.id)) {
          const snapshot = await getQueueSnapshot(entry.id);
          return { queueEntry: entry, snapshot };
        }
      }
      if (!canTransitionQueue(entry.status, destination)) throw new TRPCError({ code: "CONFLICT", message: `Cannot transition from ${entry.status} to ${destination}.` });
      if (destination === "called") {
        const liveQueue = await db.listLiveQueue(entry.businessId);
        const nextEligible = liveQueue.find(item => item.entry.status === "waiting" && (!item.entry.resourceId || item.resource?.status === "available"));
        if (nextEligible && nextEligible.entry.id !== entry.id) throw new TRPCError({ code: "CONFLICT", message: `Call the next eligible customer (${nextEligible.entry.priorityLabel}) first, or adjust priority with an audit reason.` });
      }
      const transition = transitionEvent(entry.status, destination)!;
      const assignedResourceId = input.resourceId ?? entry.resourceId;
      if (destination === "in_service" && !assignedResourceId) throw new TRPCError({ code: "BAD_REQUEST", message: "A resource must be assigned before starting service." });
      const queueBusiness = await db.getBusinessById(entry.businessId);
      if (assignedResourceId) {
        const assigned = await getOwnedResource(entry.businessId, assignedResourceId);
        if ((queueBusiness?.preset === "CLINIC" || queueBusiness?.preset === "SALON") && (destination === "in_service" || destination === "called")) {
          if (!assigned.specialty || (entry.serviceId && !await db.isResourceAssignedToService(assigned.id, entry.serviceId))) throw new TRPCError({ code: "CONFLICT", message: "Choose a professional assigned to this service." });
          if (assigned.status !== "available" || !await db.isResourceOpenNow(entry.businessId, assigned.id)) throw new TRPCError({ code: "CONFLICT", message: "This professional is not currently available during business hours." });
        }
      }
      const now = new Date();
      const timestampChanges = destination === "called" ? { calledAt: now } : destination === "in_service" ? { startedAt: now } : destination === "completed" ? { completedAt: now } : destination === "no_show" ? { noShowAt: now } : { cancelledAt: now };
      let queueEntry;
      if (destination === "in_service" && assignedResourceId) {
        const started = await db.startQueueEntryAtomically({ queueEntryId: entry.id, from: entry.status as "called", resourceId: assignedResourceId, businessId: entry.businessId, serviceId: entry.serviceId ?? undefined, customerId: entry.customerId, ...((queueBusiness?.preset === "CLINIC" || queueBusiness?.preset === "SALON") && entry.bookingId ? { bookingId: entry.bookingId } : {}), startedAt: now });
        if (started.kind === "resource_unavailable") throw new TRPCError({ code: "CONFLICT", message: "This resource was just assigned elsewhere. Choose another available resource." });
        if (started.kind !== "started" || !started.queueEntry) throw new TRPCError({ code: "CONFLICT", message: "This queue entry changed before the action could be completed. Refresh the live queue and try again." });
        queueEntry = started.queueEntry;
      } else {
        const changes = { ...(assignedResourceId ? { resourceId: assignedResourceId } : {}), ...(["completed", "no_show", "cancelled"].includes(destination) ? { activeKey: null } : {}), ...timestampChanges };
        if (queueBusiness?.preset === "CLINIC" || queueBusiness?.preset === "SALON") {
          queueEntry = await db.transitionProfessionalQueueEntryAtomically({ queueEntryId: entry.id, businessId: entry.businessId, from: entry.status as "waiting" | "called" | "in_service", to: destination as "called" | "completed" | "no_show" | "cancelled", changes });
        } else {
          queueEntry = await db.transitionQueueEntry(entry.id, entry.status as "waiting" | "called" | "in_service", { status: destination, ...changes });
        }
      }
      if (!queueEntry) {
        throw new TRPCError({ code: "CONFLICT", message: "This queue entry changed before the action could be completed. Refresh the live queue and try again." });
      }
      if (destination === "completed") {
        await db.completeServiceSession(entry.id, now);
        if (assignedResourceId) await db.releaseResource(assignedResourceId);
      }
      await db.createEvent({ businessId: entry.businessId, actorId: ctx.user.id, resourceId: assignedResourceId ?? undefined, bookingId: entry.bookingId ?? undefined, queueEntryId: entry.id, eventType: transition.eventType });
      const snapshot = await getQueueSnapshot(entry.id);
      const notificationText = destination === "called" ? "It is your turn. Please proceed to the service area." : destination === "in_service" ? "Your service has started." : destination === "completed" ? "Your service is complete. Thank you for visiting." : destination === "no_show" ? "Your queue entry was marked as no-show." : "Your queue entry was cancelled.";
      if (entry.customerId !== null) await publishNotification({ userId: entry.customerId, businessId: entry.businessId, type: `queue_${destination}`, title: destination.replace("_", " "), message: notificationText, metadata: { queueEntryId: entry.id } });
      const eventName: RealtimeEventName = destination === "called" ? "queue:called" : destination === "in_service" ? "queue:started" : destination === "completed" ? "queue:completed" : destination === "no_show" ? "queue:no-show" : "queue:cancelled";
      await emitMerchantEvent(event(eventName, entry.businessId, { queueEntry, snapshot }));
      if (entry.customerId !== null) emitUserEvent(entry.customerId, event(eventName, entry.businessId, { queueEntry, snapshot }));
      await publishWaitTimeUpdates(entry.businessId);
      return { queueEntry, snapshot };
    }),
    cancelMine: protectedProcedure.input(z.object({ businessId: z.string() })).mutation(async ({ ctx, input }) => {
      const entry = await db.getActiveCustomerQueue(input.businessId, ctx.user.id);
      if (!entry) throw new TRPCError({ code: "NOT_FOUND", message: "You do not have an active queue entry for this business." });
      if (entry.status !== "waiting" && entry.status !== "called") throw new TRPCError({ code: "CONFLICT", message: "A queue entry cannot be cancelled after service has started." });
      const queueEntry = await db.transitionQueueEntry(entry.id, entry.status, { status: "cancelled", activeKey: null, cancelledAt: new Date() });
      if (!queueEntry) throw new TRPCError({ code: "CONFLICT", message: "This queue entry changed before it could be cancelled. Please refresh and try again." });
      await db.createEvent({ businessId: entry.businessId, actorId: ctx.user.id, resourceId: entry.resourceId ?? undefined, bookingId: entry.bookingId ?? undefined, queueEntryId: entry.id, eventType: "QUEUE_CANCELLED" });
      await publishBusinessNotification({ businessId: entry.businessId, type: "queue_cancelled", title: "Customer left the live queue", message: "A customer cancelled their active queue entry.", metadata: { queueEntryId: entry.id } });
      await emitMerchantEvent(event("queue:cancelled", entry.businessId, { queueEntry, snapshot: null }));
      emitUserEvent(ctx.user.id, event("queue:cancelled", entry.businessId, { queueEntry, snapshot: null }));
      await publishWaitTimeUpdates(entry.businessId);
      return { queueEntry };
    }),
  }),
  notifications: router({
    list: protectedProcedure.input(z.object({ businessId: z.string().min(1).optional() }).optional()).query(async ({ ctx, input }) => {
      if (input?.businessId) await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      return db.listNotifications(ctx.user.id, input?.businessId);
    }),
    markRead: protectedProcedure.input(z.object({ notificationId: z.string() })).mutation(async ({ ctx, input }) => {
      await db.markNotificationRead(input.notificationId, ctx.user.id);
      return { success: true };
    }),
  }),
  profile: router({
    get: protectedProcedure.query(({ ctx }) => db.getProfile(ctx.user.id)),
    update: protectedProcedure.input(z.object({ displayName: z.string().min(2).max(160).optional(), phone: z.string().max(40).optional() })).mutation(({ ctx, input }) => db.updateProfile(ctx.user.id, input)),
    deleteAccount: protectedProcedure.mutation(async ({ ctx }) => {
      const authUserId = /^supabase:([0-9a-f-]{36})$/i.exec(ctx.user.openId)?.[1];
      if (!authUserId) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Only a QueueSync account connected to Supabase can be deleted here." });
      if (!ENV.supabaseUrl || !ENV.supabaseServiceRoleKey) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Account deletion is not configured on this deployment. Set the server-only SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY environment variable." });

      const supabaseAdmin = createClient(ENV.supabaseUrl, ENV.supabaseServiceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
      const { error } = await supabaseAdmin.auth.admin.deleteUser(authUserId);
      if (error && error.status !== 404 && error.code !== "user_not_found") {
        console.error("[Account] Supabase user deletion failed", error.message);
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "QueueSync could not delete the sign-in account. No QueueSync account data was removed." });
      }

      const deleted = await db.deleteQueueSyncAccount(ctx.user.id);
      ctx.res.clearCookie(COOKIE_NAME, { ...getSessionCookieOptions(ctx.req), maxAge: -1 });

      for (const businessId of deleted.suspendedBusinessIds) {
        emitPublicBusinessEvent(event("resource:updated", businessId, { catalog: "business" }));
      }
      const notices: Promise<unknown>[] = [];
      for (const booking of deleted.cancelledBookings) {
        const update = event("booking:updated", booking.businessId, { booking });
        notices.push(emitMerchantEvent(update));
        if (booking.customerId !== ctx.user.id) {
          notices.push(publishNotification({ userId: booking.customerId, businessId: booking.businessId, type: "booking_cancelled", title: "Booking cancelled", message: "This booking was cancelled because the customer or business account is no longer active.", metadata: { bookingId: booking.id } }));
        }
      }
      for (const queueEntry of deleted.cancelledQueueEntries) {
        const update = event("queue:cancelled", queueEntry.businessId, { queueEntry, snapshot: null });
        notices.push(emitMerchantEvent(update));
        if (queueEntry.customerId !== null && queueEntry.customerId !== ctx.user.id) {
          notices.push(publishNotification({ userId: queueEntry.customerId, businessId: queueEntry.businessId, type: "queue_cancelled", title: "Queue entry cancelled", message: "The business or account connected to this queue entry is no longer active.", metadata: { queueEntryId: queueEntry.id } }));
        }
      }
      await Promise.allSettled(notices);
      return { success: true };
    }),
  }),
  history: router({
    list: protectedProcedure.input(z.object({ businessId: z.string() })).query(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      return db.listEventLogs(input.businessId);
    }),
  }),
  analytics: router({
    get: protectedProcedure.input(z.object({ businessId: z.string().min(1), from: z.coerce.date(), to: z.coerce.date() }).superRefine((input, refinement) => {
      const issue = analyticsRangeIssue(input.from, input.to);
      if (issue) refinement.addIssue({ code: "custom", message: issue, path: ["to"] });
    })).query(async ({ ctx, input }) => {
      await assertBusinessMember(ctx.user.id, ctx.user.role, input.businessId);
      return db.getAnalytics(input.businessId, input.from, input.to);
    }),
  }),
  admin: router({
    platformStatistics: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Administrator access is required." });
      return db.getPlatformStatistics();
    }),
    records: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Administrator access is required." });
      return db.getAdminRecords();
    }),
  }),
});

export type AppRouter = typeof appRouter;
