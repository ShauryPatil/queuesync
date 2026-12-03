-- Persist restaurant walk-in group size without creating a reservation.
ALTER TABLE "queuesync_runtime"."queueEntries"
  ADD COLUMN "partySize" integer NOT NULL DEFAULT 1;

ALTER TABLE "queuesync_runtime"."queueEntries"
  ADD CONSTRAINT "queue_entries_party_size_check"
  CHECK ("partySize" >= 1 AND "partySize" <= 100);
