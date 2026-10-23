import type { Server as HttpServer } from "http";
import { Server, type DefaultEventsMap, type RemoteSocket, type Socket } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import { createClient, type RedisClientType } from "redis";
import { z } from "zod";
import { getBusinessById, getMember } from "./db";
import { sdk } from "./_core/sdk";
import type { RealtimeEvent } from "../shared/types";

let io: Server | null = null;
let redisPublisher: RedisClientType | null = null;
let redisSubscriber: RedisClientType | null = null;

const businessIdInput = z.string().min(1).max(36).regex(/^[A-Za-z0-9_-]+$/);
const publicCatalogEventInput = z.object({
  event: z.literal("resource:updated"),
  businessId: businessIdInput,
  payload: z.object({ catalog: z.enum(["resource", "service"]) }).strict(),
  emittedAt: z.string().datetime(),
}).strict();
const realtimeEnvelopeInput = z.object({
  event: z.enum(["queue:joined", "queue:updated", "queue:called", "queue:started", "queue:completed", "queue:no-show", "queue:cancelled", "booking:created", "booking:updated", "resource:updated", "wait-time:updated", "notification:created"]),
  businessId: businessIdInput,
  emittedAt: z.string().datetime(),
});

function isAllowedSocketOrigin(origin: string | undefined, host: string | undefined) {
  if (!origin) return true; // Native clients have no Origin header; private rooms still require auth.
  try {
    if (new URL(origin).host.toLowerCase() === host?.toLowerCase()) return true;
  } catch {
    return false;
  }
  const configuredOrigins = (process.env.SOCKET_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map(value => value.trim().replace(/\/$/, ""))
    .filter(Boolean);
  return configuredOrigins.includes(origin.replace(/\/$/, ""));
}

function merchantRoom(businessId: string) {
  return `merchant:${businessId}`;
}

function businessRoom(businessId: string) {
  return `business:${businessId}`;
}

function userRoom(userId: number) {
  return `user:${userId}`;
}

async function authenticateSocket(socket: Socket) {
  try {
    return await sdk.authenticateRequest(socket.request as never);
  } catch {
    return null;
  }
}

export async function registerRealtimeGateway(server: HttpServer) {
  if (io) return io;
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl && process.env.VERCEL === "1") {
    throw new Error("REDIS_URL is required on Vercel to share authorized realtime rooms across function instances.");
  }
  if (redisUrl) {
    redisPublisher = createClient({ url: redisUrl });
    redisSubscriber = redisPublisher.duplicate();
    redisPublisher.on("error", error => console.error("[Realtime] Redis publisher error", error.message));
    redisSubscriber.on("error", error => console.error("[Realtime] Redis subscriber error", error.message));
    try {
      await Promise.all([redisPublisher.connect(), redisSubscriber.connect()]);
    } catch (error) {
      await Promise.all([redisPublisher.isOpen ? redisPublisher.quit() : Promise.resolve(), redisSubscriber.isOpen ? redisSubscriber.quit() : Promise.resolve()]);
      redisPublisher = null;
      redisSubscriber = null;
      throw error;
    }
  }
  const gateway = new Server(server, {
    path: "/api/socket.io",
    // Engine.IO's allowRequest below performs the authoritative origin check
    // with both Origin and Host. Reflecting here allows same-origin Vercel
    // requests, whose host is not available to the CORS callback.
    cors: { origin: true, credentials: true },
    allowRequest: (request, callback) => callback(null, isAllowedSocketOrigin(request.headers.origin, request.headers.host)),
  });
  if (redisPublisher && redisSubscriber) gateway.adapter(createAdapter(redisPublisher, redisSubscriber));
  io = gateway;
  io.use(async (socket, next) => {
    const user = await authenticateSocket(socket);
    socket.data.user = user;
    next();
  });
  io.on("connection", socket => {
    const user = socket.data.user as { id: number } | null;
    if (user && Number.isSafeInteger(user.id) && user.id > 0) socket.join(userRoom(user.id));
    socket.on("subscribe:merchant", async (request: unknown, acknowledge?: (result: { ok: boolean }) => void) => {
      const respond = typeof acknowledge === "function" ? acknowledge : () => undefined;
      const parsed = z.object({ businessId: businessIdInput }).safeParse(request);
      if (!user || !parsed.success) { respond({ ok: false }); return; }
      try {
        const member = await getMember(parsed.data.businessId, user.id);
        if (member) await socket.join(merchantRoom(parsed.data.businessId));
        respond({ ok: Boolean(member) });
      } catch {
        // A failed membership lookup must never grant access to the room.
        respond({ ok: false });
      }
    });
    socket.on("subscribe:business", async (request: unknown, acknowledge?: (result: { ok: boolean }) => void) => {
      const respond = typeof acknowledge === "function" ? acknowledge : () => undefined;
      const parsed = z.object({ businessId: businessIdInput }).safeParse(request);
      if (!parsed.success) { respond({ ok: false }); return; }
      try {
        const business = await getBusinessById(parsed.data.businessId);
        if (business?.isActive === "active") await socket.join(businessRoom(parsed.data.businessId));
        respond({ ok: business?.isActive === "active" });
      } catch {
        // Public subscriptions are best-effort; lookup failures fail closed.
        respond({ ok: false });
      }
    });
    socket.on("unsubscribe:merchant", (request: unknown) => {
      const parsed = z.object({ businessId: businessIdInput }).safeParse(request);
      if (parsed.success) void socket.leave(merchantRoom(parsed.data.businessId));
    });
    socket.on("unsubscribe:business", (request: unknown) => {
      const parsed = z.object({ businessId: businessIdInput }).safeParse(request);
      if (parsed.success) void socket.leave(businessRoom(parsed.data.businessId));
    });
  });
  return io;
}

export async function closeRealtimeGateway() {
  const current = io;
  io = null;
  if (current) await new Promise<void>(resolve => current.close(() => resolve()));
  const clients = [redisPublisher, redisSubscriber];
  redisPublisher = null;
  redisSubscriber = null;
  await Promise.all(clients.map(async client => {
    if (client?.isOpen) await client.quit();
  }));
}

export async function emitMerchantEvent(event: RealtimeEvent) {
  const envelope = realtimeEnvelopeInput.safeParse(event);
  if (!envelope.success) return;
  const changed = envelope.data.event.startsWith("booking:") ? "bookings" : envelope.data.event.startsWith("queue:") || envelope.data.event === "wait-time:updated" ? "queue" : "catalog";
  const current = io;
  if (!current) return;
  const room = merchantRoom(envelope.data.businessId);
  let connectedSockets: RemoteSocket<DefaultEventsMap, any>[];
  try {
    connectedSockets = await current.in(room).fetchSockets();
  } catch {
    return; // Membership cannot be verified, so do not deliver the private event.
  }
  const recipients: string[] = [];
  await Promise.all(connectedSockets.map(async socket => {
    const user = socket.data.user as { id: number } | null;
    if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
      await socket.leave(room);
      return;
    }
    try {
      if (await getMember(envelope.data.businessId, user.id)) recipients.push(socket.id);
      else await socket.leave(room);
    } catch {
      await socket.leave(room);
    }
  }));
  if (!recipients.length) return;
  current.to(recipients).emit(envelope.data.event, {
    ...envelope.data,
    payload: { changed },
  });
}

export function emitPublicBusinessEvent(event: RealtimeEvent) {
  // Public rooms receive an invalidation hint only. The public API remains the
  // source of truth and applies its own active/public filters on refetch.
  const safeEvent = publicCatalogEventInput.safeParse(event);
  if (!safeEvent.success) return;
  io?.to(businessRoom(safeEvent.data.businessId)).emit(safeEvent.data.event, safeEvent.data);
}

export function emitUserEvent(userId: number, event: RealtimeEvent) {
  if (!Number.isSafeInteger(userId) || userId <= 0) return;
  const envelope = realtimeEnvelopeInput.safeParse(event);
  if (!envelope.success) return;
  if (envelope.data.event === "notification:created") {
    const payload = event.payload as { notification?: { title?: unknown; message?: unknown } };
    const title = typeof payload?.notification?.title === "string" ? payload.notification.title.slice(0, 160) : "QueueSync";
    const message = typeof payload?.notification?.message === "string" ? payload.notification.message.slice(0, 800) : "A QueueSync update is available.";
    io?.to(userRoom(userId)).emit(envelope.data.event, { ...envelope.data, payload: { notification: { title, message } } });
    return;
  }
  if (envelope.data.event.startsWith("queue:") || envelope.data.event === "wait-time:updated") {
    io?.to(userRoom(userId)).emit(envelope.data.event, { ...envelope.data, payload: { changed: "queue" } });
  }
}
