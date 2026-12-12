-- Add clinic professional and room assignments while retaining the shared
-- resource, booking, and queue entities. Existing bookings remain unchanged.
ALTER TABLE "queuesync_runtime"."resources"
  ADD COLUMN "specialty" varchar(120);

ALTER TABLE "queuesync_runtime"."bookings"
  ADD COLUMN "roomResourceId" varchar(36);

ALTER TABLE "queuesync_runtime"."bookings"
  ADD CONSTRAINT "bookings_roomResourceId_resources_id_fk"
  FOREIGN KEY ("roomResourceId") REFERENCES "queuesync_runtime"."resources"("id");

CREATE INDEX "booking_room_time_idx"
  ON "queuesync_runtime"."bookings" ("roomResourceId", "startsAt");

ALTER TABLE "queuesync_runtime"."queueEntries"
  ALTER COLUMN "customerId" DROP NOT NULL;

ALTER TABLE "queuesync_runtime"."queueEntries"
  ADD COLUMN "walkInName" varchar(160),
  ADD COLUMN "walkInContact" varchar(100);

ALTER TABLE "queuesync_runtime"."queueEntries"
  ADD CONSTRAINT "queue_entries_customer_or_walkin_check"
  CHECK ("customerId" IS NOT NULL OR "walkInName" IS NOT NULL);

ALTER TABLE "queuesync_runtime"."serviceSessions"
  ALTER COLUMN "customerId" DROP NOT NULL;
