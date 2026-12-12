import { describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({
  getBusinessById: vi.fn(),
  listBusinessResources: vi.fn(),
  getBusinessService: vi.fn(),
  isResourceAssignedToService: vi.fn(),
  hasProfessionalForService: vi.fn(),
  createBookingIfAvailable: vi.fn(),
}));

import * as db from "./db";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

const now = new Date();
const context = { user: { id: 12, openId: "salon-customer", name: "Customer", email: "customer@example.com", loginMethod: "test", role: "customer", createdAt: now, updatedAt: now, lastSignedIn: now }, req: { protocol: "https", headers: {} }, res: { clearCookie: vi.fn() } } as unknown as TrpcContext;
const salon = { id: "salon-1", ownerId: 2, name: "Salon", slug: "salon", category: "Salon", preset: "SALON", timezone: "Asia/Kolkata", defaultServiceDurationMinutes: 30, isActive: "active", createdAt: now, updatedAt: now };
const future = new Date(Date.now() + 86_400_000);

describe("salon appointment input validation", () => {
  it("requires a configured service", async () => {
    vi.mocked(db.getBusinessById).mockResolvedValue(salon as never);
    vi.mocked(db.createBookingIfAvailable).mockClear();
    const caller = appRouter.createCaller(context);
    await expect(caller.bookings.create({ businessId: salon.id, slotId: "slot-1", startsAt: future, endsAt: new Date(future.getTime() + 30 * 60_000) })).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Select a salon service." });
    expect(db.createBookingIfAvailable).not.toHaveBeenCalled();
  });

  it("does not allow a chair or room to be selected as the stylist", async () => {
    vi.mocked(db.getBusinessById).mockResolvedValue(salon as never);
    vi.mocked(db.listBusinessResources).mockResolvedValue([{ id: "chair-1", businessId: salon.id, name: "Chair 1", resourceType: "Styling chair", specialty: null, description: null, capacity: 1, status: "available", configuredServiceDurationMinutes: 30, isPublic: "yes", createdAt: now, updatedAt: now }] as never);
    vi.mocked(db.createBookingIfAvailable).mockClear();
    const caller = appRouter.createCaller(context);
    await expect(caller.bookings.create({ businessId: salon.id, serviceId: "haircut", resourceId: "chair-1", slotId: "slot-1", startsAt: future, endsAt: new Date(future.getTime() + 30 * 60_000) })).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Choose a salon professional, not a chair or treatment resource." });
    expect(db.createBookingIfAvailable).not.toHaveBeenCalled();
  });
});
