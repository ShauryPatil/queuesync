-- Dated business closures and special opening intervals. Existing weekly
-- schedules and all operational records remain untouched.
CREATE TABLE "queuesync_runtime"."businessScheduleExceptions" (
  "id" varchar(36) PRIMARY KEY,
  "businessId" varchar(36) NOT NULL REFERENCES "queuesync_runtime"."businesses"("id"),
  "kind" varchar(24) NOT NULL CHECK ("kind" IN ('closed', 'special_hours')),
  "startsAt" timestamptz NOT NULL,
  "endsAt" timestamptz NOT NULL,
  "reason" varchar(240),
  "isActive" "queuesync_runtime"."yes_no" NOT NULL DEFAULT 'yes',
  "createdBy" integer REFERENCES "queuesync_runtime"."users"("id"),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "business_schedule_exception_window_check" CHECK ("endsAt" > "startsAt")
);

CREATE INDEX "schedule_exception_business_time_idx"
  ON "queuesync_runtime"."businessScheduleExceptions" ("businessId", "startsAt", "endsAt");
