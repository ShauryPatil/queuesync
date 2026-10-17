CREATE SCHEMA IF NOT EXISTS queuesync_runtime;
CREATE TYPE "queuesync_runtime"."user_role" AS ENUM ('user', 'customer', 'merchant', 'admin');
CREATE TYPE "queuesync_runtime"."member_role" AS ENUM ('owner', 'manager', 'staff');
CREATE TYPE "queuesync_runtime"."business_status" AS ENUM ('active', 'suspended');
CREATE TYPE "queuesync_runtime"."service_status" AS ENUM ('active', 'inactive');
CREATE TYPE "queuesync_runtime"."resource_status" AS ENUM ('available', 'busy', 'offline', 'maintenance');
CREATE TYPE "queuesync_runtime"."slot_status" AS ENUM ('available', 'blocked', 'closed');
CREATE TYPE "queuesync_runtime"."booking_status" AS ENUM ('pending', 'confirmed', 'cancelled', 'completed', 'no_show');
CREATE TYPE "queuesync_runtime"."queue_status" AS ENUM ('waiting', 'called', 'in_service', 'completed', 'no_show', 'cancelled');
CREATE TYPE "queuesync_runtime"."yes_no" AS ENUM ('yes', 'no');

CREATE TABLE "queuesync_runtime"."bookings" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"businessId" varchar(36) NOT NULL,
	"customerId" integer NOT NULL,
	"resourceId" varchar(36) NOT NULL,
	"serviceId" varchar(36),
	"slotId" varchar(36),
	"status" "queuesync_runtime"."booking_status" DEFAULT 'confirmed' NOT NULL,
	"startsAt" timestamp with time zone NOT NULL,
	"endsAt" timestamp with time zone NOT NULL,
	"bookingCreatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"bookingConfirmedAt" timestamp with time zone,
	"bookingCancelledAt" timestamp with time zone,
	"bookingRescheduledAt" timestamp with time zone,
	"bookingCompletedAt" timestamp with time zone,
	"cancellationReason" varchar(500),
	"notes" varchar(800),
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queuesync_runtime"."businessMembers" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" varchar(36) NOT NULL,
	"userId" integer NOT NULL,
	"role" "queuesync_runtime"."member_role" DEFAULT 'staff' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queuesync_runtime"."businesses" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"ownerId" integer NOT NULL,
	"name" varchar(160) NOT NULL,
	"slug" varchar(180) NOT NULL,
	"category" varchar(80) NOT NULL,
	"description" varchar(1200),
	"address" varchar(500),
	"area" varchar(120),
	"phone" varchar(40),
	"timezone" varchar(80) DEFAULT 'Asia/Kolkata' NOT NULL,
	"defaultServiceDurationMinutes" integer DEFAULT 30 NOT NULL,
	"settings" jsonb,
	"isActive" "queuesync_runtime"."business_status" DEFAULT 'active' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "businesses_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "queuesync_runtime"."eventLogs" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"businessId" varchar(36),
	"actorId" integer,
	"resourceId" varchar(36),
	"bookingId" varchar(36),
	"queueEntryId" varchar(36),
	"eventType" varchar(100) NOT NULL,
	"metadata" jsonb,
	"occurredAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queuesync_runtime"."notifications" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"businessId" varchar(36),
	"type" varchar(80) NOT NULL,
	"title" varchar(160) NOT NULL,
	"message" varchar(800) NOT NULL,
	"metadata" jsonb,
	"readAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queuesync_runtime"."profiles" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"displayName" varchar(160),
	"phone" varchar(40),
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profiles_userId_unique" UNIQUE("userId")
);
--> statement-breakpoint
CREATE TABLE "queuesync_runtime"."queueEntries" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"businessId" varchar(36) NOT NULL,
	"customerId" integer NOT NULL,
	"resourceId" varchar(36),
	"serviceId" varchar(36),
	"bookingId" varchar(36),
	"activeKey" varchar(80),
	"status" "queuesync_runtime"."queue_status" DEFAULT 'waiting' NOT NULL,
	"joinedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"calledAt" timestamp with time zone,
	"startedAt" timestamp with time zone,
	"completedAt" timestamp with time zone,
	"noShowAt" timestamp with time zone,
	"cancelledAt" timestamp with time zone,
	"estimatedWaitMinutes" integer,
	"estimationBasis" varchar(120),
	"notes" varchar(800),
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queuesync_runtime"."resourceSchedules" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" varchar(36) NOT NULL,
	"resourceId" varchar(36),
	"dayOfWeek" integer NOT NULL,
	"opensAt" varchar(5) NOT NULL,
	"closesAt" varchar(5) NOT NULL,
	"isOpen" "queuesync_runtime"."yes_no" DEFAULT 'yes' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queuesync_runtime"."resourceServices" (
	"id" serial PRIMARY KEY NOT NULL,
	"resourceId" varchar(36) NOT NULL,
	"serviceId" varchar(36) NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queuesync_runtime"."resources" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"businessId" varchar(36) NOT NULL,
	"name" varchar(160) NOT NULL,
	"resourceType" varchar(100) NOT NULL,
	"description" varchar(600),
	"capacity" integer DEFAULT 1 NOT NULL,
	"status" "queuesync_runtime"."resource_status" DEFAULT 'available' NOT NULL,
	"configuredServiceDurationMinutes" integer DEFAULT 30 NOT NULL,
	"isPublic" "queuesync_runtime"."yes_no" DEFAULT 'yes' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queuesync_runtime"."serviceSessions" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"businessId" varchar(36) NOT NULL,
	"queueEntryId" varchar(36) NOT NULL,
	"resourceId" varchar(36) NOT NULL,
	"serviceId" varchar(36),
	"customerId" integer NOT NULL,
	"startedAt" timestamp with time zone NOT NULL,
	"completedAt" timestamp with time zone,
	"durationMinutes" integer,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "serviceSessions_queueEntryId_unique" UNIQUE("queueEntryId")
);
--> statement-breakpoint
CREATE TABLE "queuesync_runtime"."services" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"businessId" varchar(36) NOT NULL,
	"name" varchar(160) NOT NULL,
	"description" varchar(600),
	"durationMinutes" integer DEFAULT 30 NOT NULL,
	"capacity" integer DEFAULT 1 NOT NULL,
	"priceCents" integer,
	"status" "queuesync_runtime"."service_status" DEFAULT 'active' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queuesync_runtime"."slots" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"businessId" varchar(36) NOT NULL,
	"resourceId" varchar(36) NOT NULL,
	"serviceId" varchar(36),
	"startsAt" timestamp with time zone NOT NULL,
	"endsAt" timestamp with time zone NOT NULL,
	"capacity" integer DEFAULT 1 NOT NULL,
	"status" "queuesync_runtime"."slot_status" DEFAULT 'available' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queuesync_runtime"."users" (
	"id" serial PRIMARY KEY NOT NULL,
	"openId" varchar(64) NOT NULL,
	"name" varchar(160),
	"email" varchar(320),
	"loginMethod" varchar(64),
	"role" "queuesync_runtime"."user_role" DEFAULT 'customer' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"lastSignedIn" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_openId_unique" UNIQUE("openId")
);
--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."bookings" ADD CONSTRAINT "bookings_businessId_businesses_id_fk" FOREIGN KEY ("businessId") REFERENCES "queuesync_runtime"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."bookings" ADD CONSTRAINT "bookings_customerId_users_id_fk" FOREIGN KEY ("customerId") REFERENCES "queuesync_runtime"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."bookings" ADD CONSTRAINT "bookings_resourceId_resources_id_fk" FOREIGN KEY ("resourceId") REFERENCES "queuesync_runtime"."resources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."bookings" ADD CONSTRAINT "bookings_serviceId_services_id_fk" FOREIGN KEY ("serviceId") REFERENCES "queuesync_runtime"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."bookings" ADD CONSTRAINT "bookings_slotId_slots_id_fk" FOREIGN KEY ("slotId") REFERENCES "queuesync_runtime"."slots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."businessMembers" ADD CONSTRAINT "businessMembers_businessId_businesses_id_fk" FOREIGN KEY ("businessId") REFERENCES "queuesync_runtime"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."businessMembers" ADD CONSTRAINT "businessMembers_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "queuesync_runtime"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."businesses" ADD CONSTRAINT "businesses_ownerId_users_id_fk" FOREIGN KEY ("ownerId") REFERENCES "queuesync_runtime"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."eventLogs" ADD CONSTRAINT "eventLogs_businessId_businesses_id_fk" FOREIGN KEY ("businessId") REFERENCES "queuesync_runtime"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."eventLogs" ADD CONSTRAINT "eventLogs_actorId_users_id_fk" FOREIGN KEY ("actorId") REFERENCES "queuesync_runtime"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."eventLogs" ADD CONSTRAINT "eventLogs_resourceId_resources_id_fk" FOREIGN KEY ("resourceId") REFERENCES "queuesync_runtime"."resources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."eventLogs" ADD CONSTRAINT "eventLogs_bookingId_bookings_id_fk" FOREIGN KEY ("bookingId") REFERENCES "queuesync_runtime"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."eventLogs" ADD CONSTRAINT "eventLogs_queueEntryId_queueEntries_id_fk" FOREIGN KEY ("queueEntryId") REFERENCES "queuesync_runtime"."queueEntries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."notifications" ADD CONSTRAINT "notifications_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "queuesync_runtime"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."notifications" ADD CONSTRAINT "notifications_businessId_businesses_id_fk" FOREIGN KEY ("businessId") REFERENCES "queuesync_runtime"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."profiles" ADD CONSTRAINT "profiles_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "queuesync_runtime"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."queueEntries" ADD CONSTRAINT "queueEntries_businessId_businesses_id_fk" FOREIGN KEY ("businessId") REFERENCES "queuesync_runtime"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."queueEntries" ADD CONSTRAINT "queueEntries_customerId_users_id_fk" FOREIGN KEY ("customerId") REFERENCES "queuesync_runtime"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."queueEntries" ADD CONSTRAINT "queueEntries_resourceId_resources_id_fk" FOREIGN KEY ("resourceId") REFERENCES "queuesync_runtime"."resources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."queueEntries" ADD CONSTRAINT "queueEntries_serviceId_services_id_fk" FOREIGN KEY ("serviceId") REFERENCES "queuesync_runtime"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."queueEntries" ADD CONSTRAINT "queueEntries_bookingId_bookings_id_fk" FOREIGN KEY ("bookingId") REFERENCES "queuesync_runtime"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."resourceSchedules" ADD CONSTRAINT "resourceSchedules_businessId_businesses_id_fk" FOREIGN KEY ("businessId") REFERENCES "queuesync_runtime"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."resourceSchedules" ADD CONSTRAINT "resourceSchedules_resourceId_resources_id_fk" FOREIGN KEY ("resourceId") REFERENCES "queuesync_runtime"."resources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."resourceServices" ADD CONSTRAINT "resourceServices_resourceId_resources_id_fk" FOREIGN KEY ("resourceId") REFERENCES "queuesync_runtime"."resources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."resourceServices" ADD CONSTRAINT "resourceServices_serviceId_services_id_fk" FOREIGN KEY ("serviceId") REFERENCES "queuesync_runtime"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."resources" ADD CONSTRAINT "resources_businessId_businesses_id_fk" FOREIGN KEY ("businessId") REFERENCES "queuesync_runtime"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."serviceSessions" ADD CONSTRAINT "serviceSessions_businessId_businesses_id_fk" FOREIGN KEY ("businessId") REFERENCES "queuesync_runtime"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."serviceSessions" ADD CONSTRAINT "serviceSessions_queueEntryId_queueEntries_id_fk" FOREIGN KEY ("queueEntryId") REFERENCES "queuesync_runtime"."queueEntries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."serviceSessions" ADD CONSTRAINT "serviceSessions_resourceId_resources_id_fk" FOREIGN KEY ("resourceId") REFERENCES "queuesync_runtime"."resources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."serviceSessions" ADD CONSTRAINT "serviceSessions_serviceId_services_id_fk" FOREIGN KEY ("serviceId") REFERENCES "queuesync_runtime"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."serviceSessions" ADD CONSTRAINT "serviceSessions_customerId_users_id_fk" FOREIGN KEY ("customerId") REFERENCES "queuesync_runtime"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."services" ADD CONSTRAINT "services_businessId_businesses_id_fk" FOREIGN KEY ("businessId") REFERENCES "queuesync_runtime"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."slots" ADD CONSTRAINT "slots_businessId_businesses_id_fk" FOREIGN KEY ("businessId") REFERENCES "queuesync_runtime"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."slots" ADD CONSTRAINT "slots_resourceId_resources_id_fk" FOREIGN KEY ("resourceId") REFERENCES "queuesync_runtime"."resources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queuesync_runtime"."slots" ADD CONSTRAINT "slots_serviceId_services_id_fk" FOREIGN KEY ("serviceId") REFERENCES "queuesync_runtime"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_business_time_idx" ON "queuesync_runtime"."bookings" USING btree ("businessId","startsAt");--> statement-breakpoint
CREATE INDEX "booking_customer_idx" ON "queuesync_runtime"."bookings" USING btree ("customerId","startsAt");--> statement-breakpoint
CREATE INDEX "booking_resource_time_idx" ON "queuesync_runtime"."bookings" USING btree ("resourceId","startsAt");--> statement-breakpoint
CREATE INDEX "booking_service_idx" ON "queuesync_runtime"."bookings" USING btree ("serviceId");--> statement-breakpoint
CREATE UNIQUE INDEX "business_member_unique" ON "queuesync_runtime"."businessMembers" USING btree ("businessId","userId");--> statement-breakpoint
CREATE INDEX "member_user_idx" ON "queuesync_runtime"."businessMembers" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "business_owner_idx" ON "queuesync_runtime"."businesses" USING btree ("ownerId");--> statement-breakpoint
CREATE INDEX "business_category_idx" ON "queuesync_runtime"."businesses" USING btree ("category");--> statement-breakpoint
CREATE INDEX "event_business_time_idx" ON "queuesync_runtime"."eventLogs" USING btree ("businessId","occurredAt");--> statement-breakpoint
CREATE INDEX "event_entity_idx" ON "queuesync_runtime"."eventLogs" USING btree ("queueEntryId","bookingId");--> statement-breakpoint
CREATE INDEX "notification_user_read_idx" ON "queuesync_runtime"."notifications" USING btree ("userId","readAt","createdAt");--> statement-breakpoint
CREATE INDEX "notification_business_idx" ON "queuesync_runtime"."notifications" USING btree ("businessId","createdAt");--> statement-breakpoint
CREATE INDEX "queue_business_status_idx" ON "queuesync_runtime"."queueEntries" USING btree ("businessId","status","joinedAt");--> statement-breakpoint
CREATE INDEX "queue_customer_idx" ON "queuesync_runtime"."queueEntries" USING btree ("customerId","joinedAt");--> statement-breakpoint
CREATE INDEX "queue_resource_idx" ON "queuesync_runtime"."queueEntries" USING btree ("resourceId","status");--> statement-breakpoint
CREATE INDEX "queue_service_idx" ON "queuesync_runtime"."queueEntries" USING btree ("serviceId","status");--> statement-breakpoint
CREATE UNIQUE INDEX "queue_active_customer_unique" ON "queuesync_runtime"."queueEntries" USING btree ("activeKey");--> statement-breakpoint
CREATE INDEX "schedule_business_idx" ON "queuesync_runtime"."resourceSchedules" USING btree ("businessId");--> statement-breakpoint
CREATE INDEX "schedule_resource_idx" ON "queuesync_runtime"."resourceSchedules" USING btree ("resourceId");--> statement-breakpoint
CREATE UNIQUE INDEX "resource_service_unique" ON "queuesync_runtime"."resourceServices" USING btree ("resourceId","serviceId");--> statement-breakpoint
CREATE INDEX "resource_service_service_idx" ON "queuesync_runtime"."resourceServices" USING btree ("serviceId");--> statement-breakpoint
CREATE INDEX "resource_business_idx" ON "queuesync_runtime"."resources" USING btree ("businessId");--> statement-breakpoint
CREATE UNIQUE INDEX "resource_business_name_unique" ON "queuesync_runtime"."resources" USING btree ("businessId","name");--> statement-breakpoint
CREATE INDEX "session_business_time_idx" ON "queuesync_runtime"."serviceSessions" USING btree ("businessId","startedAt");--> statement-breakpoint
CREATE INDEX "session_resource_idx" ON "queuesync_runtime"."serviceSessions" USING btree ("resourceId","startedAt");--> statement-breakpoint
CREATE INDEX "session_service_idx" ON "queuesync_runtime"."serviceSessions" USING btree ("serviceId","startedAt");--> statement-breakpoint
CREATE INDEX "service_business_status_idx" ON "queuesync_runtime"."services" USING btree ("businessId","status");--> statement-breakpoint
CREATE UNIQUE INDEX "service_business_name_unique" ON "queuesync_runtime"."services" USING btree ("businessId","name");--> statement-breakpoint
CREATE UNIQUE INDEX "slot_resource_window_unique" ON "queuesync_runtime"."slots" USING btree ("resourceId","startsAt","endsAt");--> statement-breakpoint
CREATE INDEX "slot_business_time_idx" ON "queuesync_runtime"."slots" USING btree ("businessId","startsAt");--> statement-breakpoint
CREATE INDEX "slot_service_idx" ON "queuesync_runtime"."slots" USING btree ("serviceId");

CREATE OR REPLACE FUNCTION queuesync_runtime.touch_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, queuesync_runtime AS $$
BEGIN
  NEW."updatedAt" = clock_timestamp();
  RETURN NEW;
END;
$$;
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['users', 'profiles', 'businessMembers', 'businesses', 'services', 'resources', 'resourceServices', 'resourceSchedules', 'slots', 'bookings', 'queueEntries', 'serviceSessions'] LOOP
    EXECUTE format('CREATE TRIGGER touch_updated_at BEFORE UPDATE ON queuesync_runtime.%I FOR EACH ROW EXECUTE FUNCTION queuesync_runtime.touch_updated_at()', table_name);
  END LOOP;
END;
$$;

REVOKE ALL ON SCHEMA queuesync_runtime FROM PUBLIC, anon, authenticated, service_role;
