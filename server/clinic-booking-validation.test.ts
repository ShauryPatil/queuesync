import { describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({
  getBusinessById: vi.fn(),
  listBusinessResources: vi.fn(),
  getBusinessService: vi.fn(),
  isResourceAssignedToService: vi.fn(),
  createBookingIfAvailable: vi.fn(),
}));

import * as db from "./db";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

const now = new Date();
const context = { user: { id: 9, openId: "clinic-customer", name: "Patient", email: "patient@example.com", loginMethod: "test", role: "customer", createdAt: now, updatedAt: now, lastSignedIn: now }, req: { protocol: "https", headers: {} }, res: { clearCookie: vi.fn() } } as unknown as TrpcContext;
const clinic = { id: "clinic-1", ownerId: 2, name: "Clinic", slug: "clinic", category: "Clinic", preset: "CLINIC", timezone: "Asia/Kolkata", defaultServiceDurationMinutes: 30, isActive: "active", createdAt: now, updatedAt: now };
const future = new Date(Date.now() + 86_400_000);

describe("clinic appointment input validation", () => {
  it("requires a configured appointment service", async () => {
    vi.mocked(db.getBusinessById).mockResolvedValue(clinic as never);
    vi.mocked(db.createBookingIfAvailable).mockClear();
    const caller = appRouter.createCaller(context);
    await expect(caller.bookings.create({ businessId: clinic.id, slotId: "slot-1", startsAt: future, endsAt: new Date(future.getTime() + 30 * 60_000) })).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Select an appointment service." });
    expect(db.createBookingIfAvailable).not.toHaveBeenCalled();
  });

  it("does not accept a consultation room as the booked professional", async () => {
    vi.mocked(db.getBusinessById).mockResolvedValue(clinic as never);
    vi.mocked(db.listBusinessResources).mockResolvedValue([{ id: "room-1", businessId: clinic.id, name: "Room 1", resourceType: "Consultation room", specialty: null, description: null, capacity: 1, status: "available", configuredServiceDurationMinutes: 30, isPublic: "yes", createdAt: now, updatedAt: now }] as never);
    vi.mocked(db.createBookingIfAvailable).mockClear();
    const caller = appRouter.createCaller(context);
    await expect(caller.bookings.create({ businessId: clinic.id, serviceId: "consultation", resourceId: "room-1", slotId: "slot-1", startsAt: future, endsAt: new Date(future.getTime() + 30 * 60_000) })).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Choose a clinic professional, not a room or equipment resource." });
    expect(db.createBookingIfAvailable).not.toHaveBeenCalled();
  });
});
