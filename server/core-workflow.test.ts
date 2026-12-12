import { describe, expect, it, vi } from "vitest";

const now = new Date("2026-01-01T10:00:00Z");
const queueEntry = { id: "queue-1", businessId: "business-1", customerId: 11, resourceId: "resource-1", bookingId: null, priority: 0, status: "waiting" as const, joinedAt: now, calledAt: null, startedAt: null, completedAt: null, noShowAt: null, cancelledAt: null, estimatedWaitMinutes: null, estimationBasis: null, notes: null, createdAt: now, updatedAt: now };

vi.mock("./db", () => ({
  getBusinessById: vi.fn(),
  getMember: vi.fn(),
  isBusinessOpenNow: vi.fn(),
  getActiveCustomerQueue: vi.fn(),
  createQueueEntry: vi.fn(),
  getQueueEntry: vi.fn(),
  getQueueEntriesAhead: vi.fn(),
  getHistoricalAverageDuration: vi.fn(),
  listAvailableResources: vi.fn(),
  updateQueueEntry: vi.fn(),
  transitionQueueEntry: vi.fn(),
  startQueueEntryAtomically: vi.fn(),
  getServiceSession: vi.fn(),
  reserveAvailableResource: vi.fn(),
  releaseResource: vi.fn(),
  listBusinessResources: vi.fn(),
  createEvent: vi.fn(),
  createNotification: vi.fn(),
  getBusinessMemberUserIds: vi.fn(),
  listLiveQueue: vi.fn(),
  getBusinessQueuePriorities: vi.fn().mockResolvedValue([{ id: "normal", label: "Normal", weight: 0 }, { id: "priority", label: "Priority", weight: 10 }, { id: "high-priority", label: "High priority", weight: 20 }]),
}));

import * as db from "./db";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

const context = { user: { id: 11, openId: "customer-11", name: "Customer", email: "customer@example.com", loginMethod: "test", role: "customer", createdAt: now, updatedAt: now, lastSignedIn: now }, req: { protocol: "https", headers: {} }, res: { clearCookie: vi.fn() } } as unknown as TrpcContext;

describe("QueueSync core queue workflow", () => {
  it("persists the queue join and validates a later merchant service transition", async () => {
    const resource = { id: "resource-1", businessId: "business-1", name: "Station 1", resourceType: "Station", description: null, capacity: 1, status: "available" as const, configuredServiceDurationMinutes: 30, isPublic: "yes" as const, createdAt: now, updatedAt: now };
    vi.mocked(db.getBusinessById).mockResolvedValue({ id: "business-1", ownerId: 2, name: "Real Business", slug: "real-business", category: "Salon", description: null, address: null, area: null, phone: null, timezone: "Asia/Kolkata", defaultServiceDurationMinutes: 30, settings: null, isActive: "active", createdAt: now, updatedAt: now });
    vi.mocked(db.isBusinessOpenNow).mockResolvedValue(true);
    vi.mocked(db.listBusinessResources).mockResolvedValue([resource]);
    vi.mocked(db.getActiveCustomerQueue).mockResolvedValue(undefined);
    vi.mocked(db.createQueueEntry).mockResolvedValue(queueEntry);
    vi.mocked(db.getQueueEntry).mockResolvedValue(queueEntry);
    vi.mocked(db.getQueueEntriesAhead).mockResolvedValue([]);
    vi.mocked(db.getHistoricalAverageDuration).mockResolvedValue({ averageMinutes: null, samples: 0 });
    vi.mocked(db.listAvailableResources).mockResolvedValue([resource]);
    vi.mocked(db.updateQueueEntry).mockResolvedValue(queueEntry);
    vi.mocked(db.createNotification).mockResolvedValue({ notification: { id: "notice-1", userId: 11, businessId: "business-1", type: "queue_joined", title: "You joined the queue", message: "Your live queue position is now available.", metadata: null, eventKey: null, readAt: null, createdAt: now }, inserted: true });
    vi.mocked(db.getBusinessMemberUserIds).mockResolvedValue([]);
    vi.mocked(db.listLiveQueue).mockResolvedValue([{ entry: queueEntry, customer: { id: 11, openId: "customer-11", name: "Customer", email: "customer@example.com", loginMethod: "test", role: "customer", createdAt: now, updatedAt: now, lastSignedIn: now }, resource }]);
    const customer = appRouter.createCaller(context);
    await expect(customer.queue.join({ businessId: "business-1" })).resolves.toMatchObject({ queueEntry: { id: "queue-1" }, snapshot: { status: "waiting", position: 1 } });
    expect(db.createEvent).toHaveBeenCalledWith(expect.objectContaining({ eventType: "QUEUE_JOINED", queueEntryId: "queue-1" }));
    expect(db.createNotification).toHaveBeenCalledWith(expect.objectContaining({ userId: 11, businessId: "business-1", type: "queue_joined", eventKey: expect.any(String) }));
  });

  it("uses the atomic Start mutation and preserves the called entry when the queue changes", async () => {
    const calledEntry = { ...queueEntry, status: "called" as const, calledAt: now };
    const resource = { id: "resource-1", businessId: "business-1", name: "Station 1", resourceType: "Station", description: null, capacity: 1, status: "available" as const, configuredServiceDurationMinutes: 30, isPublic: "yes" as const, createdAt: now, updatedAt: now };
    vi.mocked(db.getQueueEntry).mockResolvedValue(calledEntry);
    vi.mocked(db.getMember).mockResolvedValue({ businessId: "business-1", userId: 11, role: "owner", createdAt: now, updatedAt: now } as never);
    vi.mocked(db.listBusinessResources).mockResolvedValue([resource]);
    vi.mocked(db.startQueueEntryAtomically).mockResolvedValue({ kind: "queue_changed" });
    vi.mocked(db.reserveAvailableResource).mockClear();
    vi.mocked(db.releaseResource).mockClear();
    const merchant = appRouter.createCaller({ ...context, user: { ...context.user!, role: "merchant" } } as TrpcContext);

    await expect(merchant.queue.transition({ queueEntryId: "queue-1", to: "in_service", resourceId: "resource-1" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(db.startQueueEntryAtomically).toHaveBeenCalledWith(expect.objectContaining({ queueEntryId: "queue-1", resourceId: "resource-1" }));
    expect(db.reserveAvailableResource).not.toHaveBeenCalled();
    expect(db.releaseResource).not.toHaveBeenCalled();
  });

  it("treats a repeated Start for the same active session as an idempotent success", async () => {
    const startedEntry = { ...queueEntry, status: "in_service" as const, startedAt: now };
    const resource = { id: "resource-1", businessId: "business-1", name: "Station 1", resourceType: "Station", description: null, capacity: 1, status: "busy" as const, configuredServiceDurationMinutes: 30, isPublic: "yes" as const, createdAt: now, updatedAt: now };
    vi.mocked(db.getQueueEntry).mockResolvedValue(startedEntry);
    vi.mocked(db.getMember).mockResolvedValue({ businessId: "business-1", userId: 11, role: "owner", createdAt: now, updatedAt: now } as never);
    vi.mocked(db.listBusinessResources).mockResolvedValue([resource]);
    vi.mocked(db.getServiceSession).mockResolvedValue({ id: "session-1" } as never);
    vi.mocked(db.startQueueEntryAtomically).mockClear();
    vi.mocked(db.createEvent).mockClear();
    vi.mocked(db.getBusinessById).mockResolvedValue({ id: "business-1", ownerId: 2, name: "Real Business", slug: "real-business", category: "Salon", description: null, address: null, area: null, phone: null, timezone: "Asia/Kolkata", defaultServiceDurationMinutes: 30, settings: null, isActive: "active", createdAt: now, updatedAt: now });
    vi.mocked(db.getQueueEntriesAhead).mockResolvedValue([]);
    vi.mocked(db.getHistoricalAverageDuration).mockResolvedValue({ averageMinutes: null, samples: 0 });
    vi.mocked(db.listAvailableResources).mockResolvedValue([]);
    const merchant = appRouter.createCaller({ ...context, user: { ...context.user!, role: "merchant" } } as TrpcContext);

    await expect(merchant.queue.transition({ queueEntryId: "queue-1", to: "in_service", resourceId: "resource-1" })).resolves.toMatchObject({ queueEntry: { status: "in_service" } });
    expect(db.startQueueEntryAtomically).not.toHaveBeenCalled();
    expect(db.createEvent).not.toHaveBeenCalledWith(expect.objectContaining({ eventType: "SERVICE_STARTED" }));
  });

  it("persists and broadcasts a validated priority change", async () => {
    const merchantContext = { ...context, user: { ...context.user!, id: 2, role: "merchant" } } as TrpcContext;
    const prioritizedEntry = { ...queueEntry, priorityLabel: "High priority", priorityWeight: 20, intakeResponses: {}, priorityChangedAt: now, priorityChangedBy: 2, priorityReason: "Accessibility accommodation" };
    vi.mocked(db.getQueueEntry).mockResolvedValue({ ...queueEntry, priorityLabel: "Normal", priorityWeight: 0, intakeResponses: {} } as never);
    vi.mocked(db.getMember).mockResolvedValue({ businessId: "business-1", userId: 2, role: "owner", createdAt: now, updatedAt: now } as never);
    vi.mocked(db.updateQueueEntry).mockResolvedValue(prioritizedEntry as never);
    vi.mocked(db.getBusinessById).mockResolvedValue({ id: "business-1", ownerId: 2, name: "Real Business", slug: "real-business", category: "Photography Studio", description: null, address: null, area: null, phone: null, timezone: "Asia/Kolkata", defaultServiceDurationMinutes: 30, settings: null, isActive: "active", createdAt: now, updatedAt: now });
    vi.mocked(db.getQueueEntriesAhead).mockResolvedValue([]);
    vi.mocked(db.getHistoricalAverageDuration).mockResolvedValue({ averageMinutes: null, samples: 0 });
    vi.mocked(db.listAvailableResources).mockResolvedValue([]);
    vi.mocked(db.listLiveQueue).mockResolvedValue([{ entry: { ...queueEntry, priorityLabel: "Normal", priorityWeight: 0, intakeResponses: {} }, customer: context.user!, resource: null }] as never);
    vi.mocked(db.createNotification).mockResolvedValue({ notification: { id: "notice-priority", userId: 11, businessId: "business-1", type: "queue_priority_changed", title: "Queue priority updated", message: "Your position has been recalculated by the business.", metadata: null, eventKey: null, readAt: null, createdAt: now }, inserted: true });
    const merchant = appRouter.createCaller(merchantContext);

    await expect(merchant.queue.setPriority({ queueEntryId: "queue-1", priorityId: "high-priority", reason: "Accessibility accommodation" })).resolves.toMatchObject({ queueEntry: { priorityLabel: "High priority", priorityWeight: 20 } });
    expect(db.updateQueueEntry).toHaveBeenCalledWith("queue-1", expect.objectContaining({ priorityLabel: "High priority", priorityWeight: 20, priorityChangedBy: 2, priorityReason: "Accessibility accommodation" }));
    expect(db.createEvent).toHaveBeenCalledWith(expect.objectContaining({ eventType: "QUEUE_PRIORITY_CHANGED", metadata: expect.objectContaining({ oldPriority: { label: "Normal", weight: 0 }, newPriority: { id: "high-priority", label: "High priority", weight: 20 }, reason: "Accessibility accommodation" }) }));
  });
});
