-- Existing businesses keep all records and receive CUSTOM as the safe default.
ALTER TABLE "queuesync_runtime"."businesses"
  ADD COLUMN "preset" varchar(20) NOT NULL DEFAULT 'CUSTOM';

ALTER TABLE "queuesync_runtime"."businesses"
  ADD CONSTRAINT "businesses_preset_check"
  CHECK ("preset" IN ('RESTAURANT', 'CLINIC', 'SALON', 'CUSTOM'));
