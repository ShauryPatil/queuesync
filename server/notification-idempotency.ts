import { createHash } from "node:crypto";

/** Stable key for one persisted operational event delivered to one account. */
export function notificationEventKey(input: {
  userId: number;
  businessId: string;
  type: string;
  metadata?: Record<string, unknown>;
}) {
  if (!Number.isSafeInteger(input.userId) || input.userId < 1 || !input.businessId || !input.type || !input.metadata) return undefined;
  const metadata = Object.fromEntries(Object.entries(input.metadata).sort(([a], [b]) => a.localeCompare(b)));
  const canonical = JSON.stringify({ userId: input.userId, businessId: input.businessId, type: input.type, metadata });
  return createHash("sha256").update(canonical).digest("hex");
}
