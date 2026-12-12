import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({
  getMember: vi.fn(),
  getBusinessById: vi.fn(),
  listBusinessResources: vi.fn(),
  listBusinessSchedules: vi.fn(),
  listBusinessServices: vi.fn(),
  listPublicResourceServiceLinks: vi.fn(),
  listCustomerQueueHistory: vi.fn(),
  listNotifications: vi.fn(),
}));

import * as db from "./db";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

function context(userId: number, role: "customer" | "merchant" | "admin" = "merchant") {
  return {
    user: { id: userId, openId: `user-${userId}`, name: "Test User", email: "test@example.com", loginMethod: "test", role, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() },
    req: { protocol: "https", headers: {} },
    res: { clearCookie: vi.fn() },
  } as unknown as TrpcContext;
}

describe("QueueSync tenant isolation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects a merchant attempting to access another business", async () => {
    vi.mocked(db.getMember).mockResolvedValue(undefined);
    const caller = appRouter.createCaller(context(7));
    await expect(caller.resources.list({ businessId: "business-not-owned" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("allows access only after business membership is confirmed", async () => {
    vi.mocked(db.getMember).mockResolvedValue({ id: 1, businessId: "owned-business", userId: 7, role: "owner", createdAt: new Date(), updatedAt: new Date() });
    vi.mocked(db.listBusinessResources).mockResolvedValue([]);
    const caller = appRouter.createCaller(context(7));
    await expect(caller.resources.list({ businessId: "owned-business" })).resolves.toEqual([]);
  });

  it("scopes queue history to the authenticated customer", async () => {
    vi.mocked(db.listCustomerQueueHistory).mockResolvedValue([]);
    const caller = appRouter.createCaller(context(7, "customer"));
    await expect(caller.queue.historyMine()).resolves.toEqual([]);
    expect(db.listCustomerQueueHistory).toHaveBeenCalledWith(7);
  });

  it("filters merchant notification history only after business membership is verified", async () => {
    vi.mocked(db.getMember).mockResolvedValue(undefined);
    const caller = appRouter.createCaller(context(7));
    await expect(caller.notifications.list({ businessId: "business-not-owned" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.listNotifications).not.toHaveBeenCalled();

    vi.mocked(db.getMember).mockResolvedValue({ id: 1, businessId: "owned-business", userId: 7, role: "owner", createdAt: new Date(), updatedAt: new Date() });
    vi.mocked(db.listNotifications).mockResolvedValue([]);
    await expect(caller.notifications.list({ businessId: "owned-business" })).resolves.toEqual([]);
    expect(db.listNotifications).toHaveBeenCalledWith(7, "owned-business");
  });

  it("loads customer-facing business assignments through the public-only catalog query", async () => {
    vi.mocked(db.getBusinessById).mockResolvedValue({ id: "business-1", isActive: "active" } as never);
    vi.mocked(db.listBusinessResources).mockResolvedValue([]);
    vi.mocked(db.listBusinessSchedules).mockResolvedValue([]);
    vi.mocked(db.listBusinessServices).mockResolvedValue([]);
    vi.mocked(db.listPublicResourceServiceLinks).mockResolvedValue([]);
    const caller = appRouter.createCaller(context(7, "customer"));

    await expect(caller.businesses.get({ businessId: "business-1" })).resolves.toMatchObject({ business: { id: "business-1" }, assignments: [] });
    expect(db.listPublicResourceServiceLinks).toHaveBeenCalledWith("business-1");
  });
});
