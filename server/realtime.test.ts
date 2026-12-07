import { createServer, type AddressInfo } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { io as createClient, type Socket } from "socket.io-client";

const { authenticateRequest, getBusinessById, getMember, createSupabaseClient, relayMock, createRelayChannel } = vi.hoisted(() => {
  const relay = {
    on: vi.fn((_type: string, _filter: unknown, callback: (message: unknown) => void) => {
      relayMock.callback = callback;
      return relay;
    }),
    subscribe: vi.fn((callback: (status: string) => void) => {
      callback("SUBSCRIBED");
      return relay;
    }),
    send: vi.fn(async () => "ok"),
  };
  const relayMock = { channel: relay, callback: undefined as ((message: unknown) => void) | undefined, removeChannel: vi.fn(async () => "ok") };
  return {
    authenticateRequest: vi.fn(),
    getBusinessById: vi.fn(),
    getMember: vi.fn(),
    relayMock,
    createRelayChannel: vi.fn(() => relayMock.channel),
    createSupabaseClient: vi.fn(() => ({ channel: createRelayChannel, removeChannel: relayMock.removeChannel })),
  };
});

vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest } }));
vi.mock("./db", () => ({ getBusinessById, getMember }));
vi.mock("@supabase/supabase-js", () => ({ createClient: createSupabaseClient }));

import { closeRealtimeGateway, emitMerchantEvent, emitPublicBusinessEvent, emitUserEvent, registerRealtimeGateway } from "./realtime";

const clients: Socket[] = [];
let testHttpServer: ReturnType<typeof createServer> | null = null;
let testUrl: string | null = null;

function waitForEvent<T = unknown>(socket: Socket, name: string, timeout = 1000) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(name, onEvent);
      reject(new Error(`Timed out waiting for ${name}`));
    }, timeout);
    const onEvent = (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    };
    socket.once(name, onEvent);
  });
}

function expectNoEvent(socket: Socket, name: string, duration = 60) {
  return new Promise<void>((resolve, reject) => {
    const onEvent = () => {
      clearTimeout(timer);
      reject(new Error(`Unexpected ${name} event`));
    };
    const timer = setTimeout(() => {
      socket.off(name, onEvent);
      resolve();
    }, duration);
    socket.once(name, onEvent);
  });
}

async function connect(identity?: number, origin?: string) {
  if (!testHttpServer) {
    testHttpServer = createServer();
    await registerRealtimeGateway(testHttpServer);
    await new Promise<void>(resolve => testHttpServer!.listen(0, "127.0.0.1", resolve));
    const port = (testHttpServer.address() as AddressInfo).port;
    testUrl = `http://127.0.0.1:${port}`;
  }
  const client = createClient(testUrl!, {
    path: "/api/socket.io",
    transports: ["websocket"],
    ...(identity || origin ? { extraHeaders: { ...(identity ? { cookie: `user=${identity}` } : {}), ...(origin ? { origin } : {}) } } : {}),
  });
  clients.push(client);
  await new Promise<void>((resolve, reject) => {
    client.once("connect", resolve);
    client.once("connect_error", reject);
  });
  return { client };
}

function subscribe(socket: Socket, event: string, businessId: unknown) {
  return new Promise<{ ok: boolean }>(resolve => socket.emit(event, { businessId }, resolve));
}

afterEach(async () => {
  clients.splice(0).forEach(client => client.close());
  await closeRealtimeGateway();
  testHttpServer = null;
  testUrl = null;
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  relayMock.callback = undefined;
});

describe("QueueSync realtime access and public payloads", () => {
  it("starts on Vercel without Redis and subscribes to the private Supabase relay", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("SUPABASE_URL", "https://queuesync.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "server-only-test-secret");
    vi.stubEnv("REDIS_URL", "");
    testHttpServer = createServer();
    await registerRealtimeGateway(testHttpServer);
    await new Promise<void>(resolve => testHttpServer!.listen(0, "127.0.0.1", resolve));
    testUrl = `http://127.0.0.1:${(testHttpServer.address() as AddressInfo).port}`;

    expect(createSupabaseClient).toHaveBeenCalledWith("https://queuesync.supabase.co", "server-only-test-secret", expect.any(Object));
    expect(createRelayChannel).toHaveBeenCalledWith("queuesync:server-relay", { config: { private: true } });
    expect(relayMock.channel.subscribe).toHaveBeenCalled();
    await emitMerchantEvent({ event: "booking:created", businessId: "business-a", payload: { booking: { notes: "must not be relayed" } }, emittedAt: new Date().toISOString() });
    expect(relayMock.channel.send).toHaveBeenCalledWith(expect.objectContaining({
      type: "broadcast",
      event: "queue-sync-event",
      payload: expect.objectContaining({
        kind: "merchant",
        event: expect.objectContaining({ businessId: "business-a", event: "booking:created" }),
        payload: { changed: "bookings" },
      }),
    }));

    authenticateRequest.mockImplementation(async (request: { headers: { cookie?: string } }) => ({
      id: Number(request.headers.cookie?.match(/user=(\d+)/)?.[1]),
    }));
    getMember.mockResolvedValue({ businessId: "business-a", userId: 1, role: "staff" });
    const { client } = await connect(1);
    await expect(subscribe(client, "subscribe:merchant", "business-a")).resolves.toEqual({ ok: true });
    const relayedEvent = waitForEvent<Record<string, unknown>>(client, "booking:created");
    relayMock.callback?.({ payload: {
      version: 1,
      origin: "123e4567-e89b-42d3-a456-426614174000",
      kind: "merchant",
      event: { event: "booking:created", businessId: "business-a", emittedAt: new Date().toISOString() },
      payload: { changed: "bookings" },
    } });
    await expect(relayedEvent).resolves.toMatchObject({ event: "booking:created", payload: { changed: "bookings" } });
  });

  it("rejects browser socket handshakes from unconfigured cross-origins", async () => {
    authenticateRequest.mockImplementation(async (request: { headers: { cookie?: string } }) => {
      if (!request.headers.cookie) throw new Error("unauthenticated");
      return { id: 1 };
    });
    await expect(connect(1, "https://attacker.example")).rejects.toBeTruthy();
  });

  it("allows a separately deployed frontend only when its exact origin is configured", async () => {
    vi.stubEnv("SOCKET_ALLOWED_ORIGINS", "https://queuesync.example");
    authenticateRequest.mockImplementation(async (request: { headers: { cookie?: string } }) => {
      if (!request.headers.cookie) throw new Error("unauthenticated");
      return { id: 1 };
    });
    await expect(connect(1, "https://queuesync.example")).resolves.toBeTruthy();
  });

  it("validates public business subscriptions and only joins active businesses", async () => {
    authenticateRequest.mockImplementation(async (request: { headers: { cookie?: string } }) => {
      const match = request.headers.cookie?.match(/user=(\d+)/);
      if (!match) throw new Error("unauthenticated");
      return { id: Number(match[1]) };
    });
    getBusinessById.mockImplementation(async (businessId: string) => ({ id: businessId, isActive: businessId === "suspended" ? "suspended" : "active" }));
    const { client } = await connect(1);

    await expect(subscribe(client, "subscribe:business", "business-a")).resolves.toEqual({ ok: true });
    await expect(subscribe(client, "subscribe:business", "suspended")).resolves.toEqual({ ok: false });
    await expect(subscribe(client, "subscribe:business", "bad id")).resolves.toEqual({ ok: false });
    expect(getBusinessById).toHaveBeenCalledWith("business-a");
  });

  it("broadcasts a minimal public catalog invalidation and no merchant event to public subscribers", async () => {
    authenticateRequest.mockImplementation(async (request: { headers: { cookie?: string } }) => {
      const id = Number(request.headers.cookie?.match(/user=(\d+)/)?.[1]);
      if (!id) throw new Error("unauthenticated");
      return { id };
    });
    getBusinessById.mockImplementation(async (businessId: string) => ({ id: businessId, isActive: "active" }));
    const { client } = await connect(1);
    await expect(subscribe(client, "subscribe:business", "business-a")).resolves.toEqual({ ok: true });
    const rejectedPayload = expectNoEvent(client, "resource:updated");
    emitPublicBusinessEvent({
      event: "resource:updated",
      businessId: "business-a",
      payload: { catalog: "resource", resource: { id: "private-resource", isPublic: "no", internalNote: "secret" } },
      emittedAt: new Date().toISOString(),
    } as never);
    await rejectedPayload;
    const publicEvent = waitForEvent<Record<string, unknown>>(client, "resource:updated");
    emitPublicBusinessEvent({
      event: "resource:updated",
      businessId: "business-a",
      payload: { catalog: "resource" },
      emittedAt: new Date().toISOString(),
    });
    const payload = await publicEvent;
    expect(payload).toMatchObject({ event: "resource:updated", businessId: "business-a", payload: { catalog: "resource" } });
    expect(payload).not.toHaveProperty("payload.resource");
    expect(payload).not.toHaveProperty("payload.service");

    const noMerchantEvent = expectNoEvent(client, "booking:created");
    emitMerchantEvent({ event: "booking:created", businessId: "business-a", payload: { booking: { notes: "private" } }, emittedAt: new Date().toISOString() });
    await noMerchantEvent;
  });

  it("rejects anonymous, malformed, and non-member merchant subscriptions", async () => {
    authenticateRequest.mockImplementation(async (request: { headers: { cookie?: string } }) => {
      const id = Number(request.headers.cookie?.match(/user=(\d+)/)?.[1]);
      if (!id) throw new Error("unauthenticated");
      return { id };
    });
    getMember.mockImplementation(async (businessId: string, userId: number) => businessId === "business-a" && userId === 1 ? { businessId, userId, role: "staff" } : undefined);
    const { client: anonymous } = await connect();
    const { client: stranger } = await connect(2);
    const { client: member } = await connect(1);

    await expect(subscribe(anonymous, "subscribe:merchant", "business-a")).resolves.toEqual({ ok: false });
    await expect(subscribe(stranger, "subscribe:merchant", "business-a")).resolves.toEqual({ ok: false });
    await expect(subscribe(member, "subscribe:merchant", "business-a")).resolves.toEqual({ ok: true });
    await expect(subscribe(member, "subscribe:merchant", "bad id")).resolves.toEqual({ ok: false });
  });

  it("keeps Business B operational events inside Business B's authorised merchant room", async () => {
    authenticateRequest.mockImplementation(async (request: { headers: { cookie?: string } }) => {
      const id = Number(request.headers.cookie?.match(/user=(\d+)/)?.[1]);
      if (!id) throw new Error("unauthenticated");
      return { id };
    });
    getMember.mockImplementation(async (businessId: string, userId: number) => businessId === "business-b" && userId === 2 ? { businessId, userId, role: "owner" } : undefined);
    const { client: businessAUser } = await connect(1);
    const { client: businessBUser } = await connect(2);
    await expect(subscribe(businessAUser, "subscribe:merchant", "business-b")).resolves.toEqual({ ok: false });
    await expect(subscribe(businessBUser, "subscribe:merchant", "business-b")).resolves.toEqual({ ok: true });

    const received = waitForEvent<{ businessId: string; payload: { changed: string }; booking?: unknown }>(businessBUser, "booking:created");
    const notReceived = expectNoEvent(businessAUser, "booking:created");
    emitMerchantEvent({ event: "booking:created", businessId: "business-b", payload: { booking: { notes: "merchant-only" } }, emittedAt: new Date().toISOString() });
    const payload = await received;
    expect(payload).toMatchObject({ businessId: "business-b", payload: { changed: "bookings" } });
    expect(payload).not.toHaveProperty("payload.booking");
    await notReceived;
  });

  it("stops sending merchant events after an active session loses business membership", async () => {
    authenticateRequest.mockImplementation(async (request: { headers: { cookie?: string } }) => {
      if (!request.headers.cookie) throw new Error("unauthenticated");
      return { id: 1 };
    });
    let isMember = true;
    getMember.mockImplementation(async () => isMember ? { role: "staff" } : undefined);
    const { client } = await connect(1);
    await expect(subscribe(client, "subscribe:merchant", "business-a")).resolves.toEqual({ ok: true });
    isMember = false;

    const notReceived = expectNoEvent(client, "booking:created");
    await emitMerchantEvent({ event: "booking:created", businessId: "business-a", payload: { booking: { notes: "private" } }, emittedAt: new Date().toISOString() });
    await notReceived;
    expect(getMember).toHaveBeenCalledTimes(2);
  });

  it("delivers private customer events only to that customer's authenticated room", async () => {
    authenticateRequest.mockImplementation(async (request: { headers: { cookie?: string } }) => {
      const id = Number(request.headers.cookie?.match(/user=(\d+)/)?.[1]);
      if (!id) throw new Error("unauthenticated");
      return { id };
    });
    const { client: customerA } = await connect(1);
    const { client: customerB } = await connect(2);
    const received = waitForEvent<{ payload: { notification: { title: string } } }>(customerA, "notification:created");
    const notReceived = expectNoEvent(customerB, "notification:created");
    emitUserEvent(1, { event: "notification:created", businessId: "business-a", payload: { notification: { id: "note-1", title: "Your booking", userId: 1, metadata: { bookingId: "private" } } }, emittedAt: new Date().toISOString() });
    const payload = await received;
    expect(payload).toMatchObject({ payload: { notification: { title: "Your booking" } } });
    expect(payload).not.toHaveProperty("payload.notification.userId");
    expect(payload).not.toHaveProperty("payload.notification.metadata");
    await notReceived;
  });

  it("preserves customer queue tracking through their private user room", async () => {
    authenticateRequest.mockImplementation(async (request: { headers: { cookie?: string } }) => {
      const id = Number(request.headers.cookie?.match(/user=(\d+)/)?.[1]);
      if (!id) throw new Error("unauthenticated");
      return { id };
    });
    const { client } = await connect(1);
    const received = waitForEvent<{ payload: { changed: string } }>(client, "queue:updated");
    emitUserEvent(1, { event: "queue:updated", businessId: "business-a", payload: { snapshot: { position: 2 } }, emittedAt: new Date().toISOString() });
    await expect(received).resolves.toMatchObject({ payload: { changed: "queue" } });
  });
});
