-- Extend the shared booking lifecycle and track live table occupancy separately
-- from reservation state. Existing rows default to an unoccupied table.
ALTER TYPE "queuesync_runtime"."booking_status" ADD VALUE IF NOT EXISTS 'arrived' AFTER 'confirmed';
ALTER TYPE "queuesync_runtime"."booking_status" ADD VALUE IF NOT EXISTS 'seated' AFTER 'arrived';

ALTER TABLE "queuesync_runtime"."resources"
  ADD COLUMN "occupied" "queuesync_runtime"."yes_no" NOT NULL DEFAULT 'no';
