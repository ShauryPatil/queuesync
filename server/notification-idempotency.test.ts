import { describe, expect, it } from "vitest";
import { notificationEventKey } from "./notification-idempotency";

describe("notification event idempotency", () => {
  const base = { userId: 8, businessId: "business-a", type: "queue_position_changed", metadata: { queueEntryId: "entry-1", previousPosition: 4, position: 3 } };

  it("creates the same key for a replay, independent of metadata key order", () => {
    expect(notificationEventKey(base)).toBe(notificationEventKey({ ...base, metadata: { position: 3, queueEntryId: "entry-1", previousPosition: 4 } }));
  });

  it("keeps separate accounts, businesses, and distinct event states independent", () => {
    const original = notificationEventKey(base);
    expect(notificationEventKey({ ...base, userId: 9 })).not.toBe(original);
    expect(notificationEventKey({ ...base, businessId: "business-b" })).not.toBe(original);
    expect(notificationEventKey({ ...base, metadata: { ...base.metadata, position: 2 } })).not.toBe(original);
  });

  it("omits idempotency where no stable persisted event metadata exists", () => {
    expect(notificationEventKey({ userId: 8, businessId: "business-a", type: "generic", metadata: undefined })).toBeUndefined();
  });
});
