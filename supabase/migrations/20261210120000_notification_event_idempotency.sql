-- Nullable keys preserve historical and manually-created notifications. The
-- unique index makes retries safe without changing existing notification rows.
ALTER TABLE "queuesync_runtime"."notifications"
  ADD COLUMN IF NOT EXISTS "eventKey" varchar(64);

CREATE UNIQUE INDEX IF NOT EXISTS "notification_event_key_uidx"
  ON "queuesync_runtime"."notifications" ("eventKey");
