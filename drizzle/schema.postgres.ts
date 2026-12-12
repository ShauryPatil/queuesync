import { index, integer, jsonb, pgSchema, serial, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import type { BusinessPresetId } from "../shared/businessPresets";
const runtime = pgSchema("queuesync_runtime");
const userRole = runtime.enum("user_role", ["user", "customer", "merchant", "admin"]);
const memberRole = runtime.enum("member_role", ["owner", "manager", "staff"]);
const businessStatus = runtime.enum("business_status", ["active", "suspended"]);
const serviceStatus = runtime.enum("service_status", ["active", "inactive"]);
const resourceStatus = runtime.enum("resource_status", ["available", "busy", "offline", "maintenance"]);
const slotStatus = runtime.enum("slot_status", ["available", "blocked", "closed"]);
const bookingStatus = runtime.enum("booking_status", ["pending", "confirmed", "arrived", "seated", "cancelled", "completed", "no_show"]);
const queueStatus = runtime.enum("queue_status", ["waiting", "called", "in_service", "completed", "no_show", "cancelled"]);
const yesNo = runtime.enum("yes_no", ["yes", "no"]);

export const users = runtime.table("users", {
  id: serial("id").primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: varchar("name", { length: 160 }),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: userRole("role").default("customer").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn", { withTimezone: true }).defaultNow().notNull(),
});

export const profiles = runtime.table("profiles", {
  id: serial("id").primaryKey(),
  userId: integer("userId").notNull().unique().references(() => users.id),
  displayName: varchar("displayName", { length: 160 }),
  phone: varchar("phone", { length: 40 }),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
});

export const businesses = runtime.table("businesses", {
  id: varchar("id", { length: 36 }).primaryKey(),
  ownerId: integer("ownerId").notNull().references(() => users.id),
  name: varchar("name", { length: 160 }).notNull(),
  slug: varchar("slug", { length: 180 }).notNull().unique(),
  category: varchar("category", { length: 80 }).notNull(),
  preset: varchar("preset", { length: 20 }).$type<BusinessPresetId>().default("CUSTOM").notNull(),
  description: varchar("description", { length: 1200 }),
  address: varchar("address", { length: 500 }),
  area: varchar("area", { length: 120 }),
  phone: varchar("phone", { length: 40 }),
  timezone: varchar("timezone", { length: 80 }).default("Asia/Kolkata").notNull(),
  defaultServiceDurationMinutes: integer("defaultServiceDurationMinutes").default(30).notNull(),
  settings: jsonb("settings").$type<Record<string, unknown> | null>(),
  isActive: businessStatus("isActive").default("active").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("business_owner_idx").on(table.ownerId), index("business_category_idx").on(table.category)]);

export const businessMembers = runtime.table("businessMembers", {
  id: serial("id").primaryKey(),
  businessId: varchar("businessId", { length: 36 }).notNull().references(() => businesses.id),
  userId: integer("userId").notNull().references(() => users.id),
  role: memberRole("role").default("staff").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
}, table => [uniqueIndex("business_member_unique").on(table.businessId, table.userId), index("member_user_idx").on(table.userId)]);

export const services = runtime.table("services", {
  id: varchar("id", { length: 36 }).primaryKey(),
  businessId: varchar("businessId", { length: 36 }).notNull().references(() => businesses.id),
  name: varchar("name", { length: 160 }).notNull(),
  description: varchar("description", { length: 600 }),
  durationMinutes: integer("durationMinutes").default(30).notNull(),
  bufferMinutes: integer("bufferMinutes").default(0).notNull(),
  capacity: integer("capacity").default(1).notNull(),
  priceCents: integer("priceCents"),
  intakeFields: jsonb("intakeFields").$type<Array<{ id: string; label: string; type: "text" | "email" | "phone" | "number" | "textarea" | "select" | "checkbox"; required: boolean; options?: string[] }>>().default([]).notNull(),
  status: serviceStatus("status").default("active").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("service_business_status_idx").on(table.businessId, table.status), uniqueIndex("service_business_name_unique").on(table.businessId, table.name)]);

export const resources = runtime.table("resources", {
  id: varchar("id", { length: 36 }).primaryKey(),
  businessId: varchar("businessId", { length: 36 }).notNull().references(() => businesses.id),
  name: varchar("name", { length: 160 }).notNull(),
  resourceType: varchar("resourceType", { length: 100 }).notNull(),
  specialty: varchar("specialty", { length: 120 }),
  diningSection: varchar("diningSection", { length: 120 }),
  description: varchar("description", { length: 600 }),
  capacity: integer("capacity").default(1).notNull(),
  status: resourceStatus("status").default("available").notNull(),
  occupied: yesNo("occupied").default("no").notNull(),
  configuredServiceDurationMinutes: integer("configuredServiceDurationMinutes").default(30).notNull(),
  isPublic: yesNo("isPublic").default("yes").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("resource_business_idx").on(table.businessId), uniqueIndex("resource_business_name_unique").on(table.businessId, table.name)]);

export const resourceServices = runtime.table("resourceServices", {
  id: serial("id").primaryKey(),
  resourceId: varchar("resourceId", { length: 36 }).notNull().references(() => resources.id),
  serviceId: varchar("serviceId", { length: 36 }).notNull().references(() => services.id),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
}, table => [uniqueIndex("resource_service_unique").on(table.resourceId, table.serviceId), index("resource_service_service_idx").on(table.serviceId)]);

export const resourceSchedules = runtime.table("resourceSchedules", {
  id: serial("id").primaryKey(),
  businessId: varchar("businessId", { length: 36 }).notNull().references(() => businesses.id),
  resourceId: varchar("resourceId", { length: 36 }).references(() => resources.id),
  dayOfWeek: integer("dayOfWeek").notNull(),
  opensAt: varchar("opensAt", { length: 5 }).notNull(),
  closesAt: varchar("closesAt", { length: 5 }).notNull(),
  isOpen: yesNo("isOpen").default("yes").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("schedule_business_idx").on(table.businessId), index("schedule_resource_idx").on(table.resourceId)]);

export const businessScheduleExceptions = runtime.table("businessScheduleExceptions", {
  id: varchar("id", { length: 36 }).primaryKey(),
  businessId: varchar("businessId", { length: 36 }).notNull().references(() => businesses.id),
  kind: varchar("kind", { length: 24 }).$type<"closed" | "special_hours">().notNull(),
  startsAt: timestamp("startsAt", { withTimezone: true }).notNull(),
  endsAt: timestamp("endsAt", { withTimezone: true }).notNull(),
  reason: varchar("reason", { length: 240 }),
  isActive: yesNo("isActive").default("yes").notNull(),
  createdBy: integer("createdBy").references(() => users.id),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("schedule_exception_business_time_idx").on(table.businessId, table.startsAt, table.endsAt)]);

export const slots = runtime.table("slots", {
  id: varchar("id", { length: 36 }).primaryKey(),
  businessId: varchar("businessId", { length: 36 }).notNull().references(() => businesses.id),
  resourceId: varchar("resourceId", { length: 36 }).notNull().references(() => resources.id),
  serviceId: varchar("serviceId", { length: 36 }).references(() => services.id),
  startsAt: timestamp("startsAt", { withTimezone: true }).notNull(),
  endsAt: timestamp("endsAt", { withTimezone: true }).notNull(),
  capacity: integer("capacity").default(1).notNull(),
  status: slotStatus("status").default("available").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
}, table => [uniqueIndex("slot_resource_window_unique").on(table.resourceId, table.startsAt, table.endsAt), index("slot_business_time_idx").on(table.businessId, table.startsAt), index("slot_service_idx").on(table.serviceId)]);

export const bookings = runtime.table("bookings", {
  id: varchar("id", { length: 36 }).primaryKey(),
  businessId: varchar("businessId", { length: 36 }).notNull().references(() => businesses.id),
  customerId: integer("customerId").notNull().references(() => users.id),
  resourceId: varchar("resourceId", { length: 36 }).notNull().references(() => resources.id),
  roomResourceId: varchar("roomResourceId", { length: 36 }).references(() => resources.id),
  serviceId: varchar("serviceId", { length: 36 }).references(() => services.id),
  slotId: varchar("slotId", { length: 36 }).references(() => slots.id),
  status: bookingStatus("status").default("confirmed").notNull(),
  startsAt: timestamp("startsAt", { withTimezone: true }).notNull(),
  endsAt: timestamp("endsAt", { withTimezone: true }).notNull(),
  partySize: integer("partySize").default(1).notNull(),
  bookingCreatedAt: timestamp("bookingCreatedAt", { withTimezone: true }).defaultNow().notNull(),
  bookingConfirmedAt: timestamp("bookingConfirmedAt", { withTimezone: true }),
  bookingCancelledAt: timestamp("bookingCancelledAt", { withTimezone: true }),
  bookingRescheduledAt: timestamp("bookingRescheduledAt", { withTimezone: true }),
  bookingCompletedAt: timestamp("bookingCompletedAt", { withTimezone: true }),
  cancellationReason: varchar("cancellationReason", { length: 500 }),
  notes: varchar("notes", { length: 800 }),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("booking_business_time_idx").on(table.businessId, table.startsAt), index("booking_customer_idx").on(table.customerId, table.startsAt), index("booking_resource_time_idx").on(table.resourceId, table.startsAt), index("booking_room_time_idx").on(table.roomResourceId, table.startsAt), index("booking_service_idx").on(table.serviceId)]);

export const queueEntries = runtime.table("queueEntries", {
  id: varchar("id", { length: 36 }).primaryKey(),
  businessId: varchar("businessId", { length: 36 }).notNull().references(() => businesses.id),
  customerId: integer("customerId").references(() => users.id),
  resourceId: varchar("resourceId", { length: 36 }).references(() => resources.id),
  serviceId: varchar("serviceId", { length: 36 }).references(() => services.id),
  bookingId: varchar("bookingId", { length: 36 }).references(() => bookings.id),
  activeKey: varchar("activeKey", { length: 80 }),
  status: queueStatus("status").default("waiting").notNull(),
  partySize: integer("partySize").default(1).notNull(),
  walkInName: varchar("walkInName", { length: 160 }),
  walkInContact: varchar("walkInContact", { length: 100 }),
  intakeResponses: jsonb("intakeResponses").$type<Record<string, string | boolean>>().default({}).notNull(),
  priorityLabel: varchar("priorityLabel", { length: 80 }).default("Normal").notNull(),
  priorityWeight: integer("priorityWeight").default(0).notNull(),
  priorityChangedAt: timestamp("priorityChangedAt", { withTimezone: true }),
  priorityChangedBy: integer("priorityChangedBy").references(() => users.id),
  priorityReason: varchar("priorityReason", { length: 300 }),
  joinedAt: timestamp("joinedAt", { withTimezone: true }).defaultNow().notNull(),
  calledAt: timestamp("calledAt", { withTimezone: true }),
  startedAt: timestamp("startedAt", { withTimezone: true }),
  completedAt: timestamp("completedAt", { withTimezone: true }),
  noShowAt: timestamp("noShowAt", { withTimezone: true }),
  cancelledAt: timestamp("cancelledAt", { withTimezone: true }),
  estimatedWaitMinutes: integer("estimatedWaitMinutes"),
  estimationBasis: varchar("estimationBasis", { length: 120 }),
  notes: varchar("notes", { length: 800 }),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("queue_business_status_idx").on(table.businessId, table.status, table.joinedAt), index("queue_business_priority_idx").on(table.businessId, table.status, table.priorityWeight.desc(), table.joinedAt), index("queue_customer_idx").on(table.customerId, table.joinedAt), index("queue_resource_idx").on(table.resourceId, table.status), index("queue_service_idx").on(table.serviceId, table.status), uniqueIndex("queue_active_customer_unique").on(table.activeKey)]);

export const serviceSessions = runtime.table("serviceSessions", {
  id: varchar("id", { length: 36 }).primaryKey(),
  businessId: varchar("businessId", { length: 36 }).notNull().references(() => businesses.id),
  queueEntryId: varchar("queueEntryId", { length: 36 }).notNull().unique().references(() => queueEntries.id),
  resourceId: varchar("resourceId", { length: 36 }).notNull().references(() => resources.id),
  serviceId: varchar("serviceId", { length: 36 }).references(() => services.id),
  customerId: integer("customerId").references(() => users.id),
  startedAt: timestamp("startedAt", { withTimezone: true }).notNull(),
  completedAt: timestamp("completedAt", { withTimezone: true }),
  durationMinutes: integer("durationMinutes"),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("session_business_time_idx").on(table.businessId, table.startedAt), index("session_resource_idx").on(table.resourceId, table.startedAt), index("session_service_idx").on(table.serviceId, table.startedAt)]);

export const eventLogs = runtime.table("eventLogs", {
  id: varchar("id", { length: 36 }).primaryKey(),
  businessId: varchar("businessId", { length: 36 }).references(() => businesses.id),
  actorId: integer("actorId").references(() => users.id),
  resourceId: varchar("resourceId", { length: 36 }).references(() => resources.id),
  bookingId: varchar("bookingId", { length: 36 }).references(() => bookings.id),
  queueEntryId: varchar("queueEntryId", { length: 36 }).references(() => queueEntries.id),
  eventType: varchar("eventType", { length: 100 }).notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
  occurredAt: timestamp("occurredAt", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("event_business_time_idx").on(table.businessId, table.occurredAt), index("event_entity_idx").on(table.queueEntryId, table.bookingId)]);

export const notifications = runtime.table("notifications", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: integer("userId").notNull().references(() => users.id),
  businessId: varchar("businessId", { length: 36 }).references(() => businesses.id),
  type: varchar("type", { length: 80 }).notNull(),
  title: varchar("title", { length: 160 }).notNull(),
  message: varchar("message", { length: 800 }).notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
  eventKey: varchar("eventKey", { length: 64 }),
  readAt: timestamp("readAt", { withTimezone: true }),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("notification_user_read_idx").on(table.userId, table.readAt, table.createdAt), index("notification_business_idx").on(table.businessId, table.createdAt), uniqueIndex("notification_event_key_uidx").on(table.eventKey)]);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Profile = typeof profiles.$inferSelect;
export type Business = typeof businesses.$inferSelect;
export type BusinessMember = typeof businessMembers.$inferSelect;
export type Service = typeof services.$inferSelect;
export type Resource = typeof resources.$inferSelect;
export type ResourceService = typeof resourceServices.$inferSelect;
export type ResourceSchedule = typeof resourceSchedules.$inferSelect;
export type BusinessScheduleException = typeof businessScheduleExceptions.$inferSelect;
export type Slot = typeof slots.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type QueueEntry = typeof queueEntries.$inferSelect;
export type ServiceSession = typeof serviceSessions.$inferSelect;
export type EventLog = typeof eventLogs.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
