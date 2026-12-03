import { describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({
  getBusinessById: vi.fn(),
  listBusinessResources: vi.fn(),
  createBookingIfAvailable: vi.fn(),
}));

import * as db from "./db";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

const now = new Date();
const context = { user: { id: 9, openId: "booking-customer", name: "Customer", email: "customer@example.com", loginMethod: "test", role: "customer", createdAt: now, updatedAt: now, lastSignedIn: now }, req: { protocol: "https", headers: {} }, res: { clearCookie: vi.fn() } } as unknown as TrpcContext;

describe("QueueSync booking conflict validation", () => {
  it("rejects a conflicting booking before a record is created", async () => {
    vi.mocked(db.createBookingIfAvailable).mockClear();
    vi.mocked(db.getBusinessById).mockResolvedValue({ id: "business-1", ownerId: 2, name: "Real Business", slug: "real-business", category: "Salon", description: null, address: null, area: null, phone: null, timezone: "Asia/Kolkata", defaultServiceDurationMinutes: 30, settings: null, isActive: "active", createdAt: now, updatedAt: now });
    vi.mocked(db.listBusinessResources).mockResolvedValue([{ id: "resource-1", businessId: "business-1", name: "Stylist 1", resourceType: "Stylist", description: null, capacity: 1, status: "available", configuredServiceDurationMinutes: 30, isPublic: "yes", createdAt: now, updatedAt: now }]);
    const startsAt = new Date(Date.now() + 3600000);
    const endsAt = new Date(Date.now() + 7200000);
    vi.mocked(db.createBookingIfAvailable).mockResolvedValue(undefined);
    const caller = appRouter.createCaller(context);
    await expect(caller.bookings.create({ businessId: "business-1", resourceId: "resource-1", slotId: "slot-1", startsAt, endsAt })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(db.createBookingIfAvailable).toHaveBeenCalledWith(expect.objectContaining({ slotId: "slot-1", businessId: "business-1", resourceId: "resource-1", customerId: context.user.id }));
  });

  it("accepts a restaurant reservation request without a client-selected table and sends party size to the server allocator", async () => {
    vi.mocked(db.createBookingIfAvailable).mockClear();
    vi.mocked(db.getBusinessById).mockResolvedValue({ id: "business-1", ownerId: 2, name: "Real Restaurant", slug: "real-restaurant", category: "Restaurant", preset: "RESTAURANT", description: null, address: null, area: null, phone: null, timezone: "Asia/Kolkata", defaultServiceDurationMinutes: 30, settings: null, isActive: "active", createdAt: now, updatedAt: now });
    const startsAt = new Date(Date.now() + 86_400_000);
    const endsAt = new Date(startsAt.getTime() + 3_600_000);
    vi.mocked(db.createBookingIfAvailable).mockResolvedValue(undefined);
    const caller = appRouter.createCaller(context);
    await expect(caller.bookings.create({ businessId: "business-1", slotId: "slot-time-anchor", startsAt, endsAt, partySize: 4, diningSection: "Outdoor" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(db.createBookingIfAvailable).toHaveBeenCalledWith(expect.objectContaining({ businessId: "business-1", slotId: "slot-time-anchor", partySize: 4, diningSection: "Outdoor", customerId: context.user.id }));
    expect(db.createBookingIfAvailable).not.toHaveBeenCalledWith(expect.objectContaining({ resourceId: expect.any(String) }));
  });

  it("does not let a customer force a restaurant table ID", async () => {
    vi.mocked(db.createBookingIfAvailable).mockClear();
    vi.mocked(db.getBusinessById).mockResolvedValue({ id: "business-1", ownerId: 2, name: "Real Restaurant", slug: "real-restaurant", category: "Restaurant", preset: "RESTAURANT", description: null, address: null, area: null, phone: null, timezone: "Asia/Kolkata", defaultServiceDurationMinutes: 30, settings: null, isActive: "active", createdAt: now, updatedAt: now });
    const caller = appRouter.createCaller(context);
    await expect(caller.bookings.create({ businessId: "business-1", resourceId: "table-private", slotId: "slot-time-anchor", startsAt: new Date(Date.now() + 86_400_000), endsAt: new Date(Date.now() + 90_000_000) })).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Tables are assigned automatically by this restaurant." });
    expect(db.createBookingIfAvailable).not.toHaveBeenCalled();
  });
});
