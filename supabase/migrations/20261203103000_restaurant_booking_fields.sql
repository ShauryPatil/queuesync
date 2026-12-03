-- Additive restaurant reservation fields. Existing services/resources/bookings
-- keep their data and receive backward-compatible defaults.
ALTER TABLE "queuesync_runtime"."services"
  ADD COLUMN "bufferMinutes" integer NOT NULL DEFAULT 0;

ALTER TABLE "queuesync_runtime"."services"
  ADD CONSTRAINT "services_buffer_minutes_check"
  CHECK ("bufferMinutes" >= 0 AND "bufferMinutes" <= 240);

ALTER TABLE "queuesync_runtime"."resources"
  ADD COLUMN "diningSection" varchar(120);

ALTER TABLE "queuesync_runtime"."bookings"
  ADD COLUMN "partySize" integer NOT NULL DEFAULT 1;

ALTER TABLE "queuesync_runtime"."bookings"
  ADD CONSTRAINT "bookings_party_size_check"
  CHECK ("partySize" >= 1 AND "partySize" <= 100);
