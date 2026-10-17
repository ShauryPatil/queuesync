ALTER TABLE "queuesync_runtime"."services"
  ADD COLUMN "intakeFields" jsonb DEFAULT '[]'::jsonb NOT NULL;

ALTER TABLE "queuesync_runtime"."queueEntries"
  ADD COLUMN "intakeResponses" jsonb DEFAULT '{}'::jsonb NOT NULL,
  ADD COLUMN "priorityLabel" varchar(80) DEFAULT 'Normal' NOT NULL,
  ADD COLUMN "priorityWeight" integer DEFAULT 0 NOT NULL,
  ADD COLUMN "priorityChangedAt" timestamp with time zone,
  ADD COLUMN "priorityChangedBy" integer,
  ADD COLUMN "priorityReason" varchar(300);

ALTER TABLE "queuesync_runtime"."queueEntries"
  ADD CONSTRAINT "queueEntries_priorityChangedBy_users_id_fk"
  FOREIGN KEY ("priorityChangedBy") REFERENCES "queuesync_runtime"."users"("id");

CREATE INDEX "queue_business_priority_idx"
  ON "queuesync_runtime"."queueEntries" ("businessId", "status", "priorityWeight" DESC, "joinedAt");
