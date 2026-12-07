import type { Server as HttpServer } from "http";
import { randomUUID } from "node:crypto";
import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import { Server, type DefaultEventsMap, type RemoteSocket, type Socket } from "socket.io";
import { z } from "zod";
import { getBusinessById, getMember } from "./db";
import { sdk } from "./_core/sdk";
import type { RealtimeEvent } from "../shared/types";

let io: Server | null = null;
let supabase: SupabaseClient | null = null;
let relayChannel: RealtimeChannel | null = null;
const instanceId = randomUUID();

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
const relayPayloadInput = z.union([
  z.object({ changed: z.enum(["bookings", "queue", "catalog"]) }).strict(),
  z.object({ catalog: z.enum(["resource", "service"]) }).strict(),
  z.object({ notification: z.object({ id: z.string().min(1).max(36), title: z.string().max(160), message: z.string().max(800) }).strict() }).strict(),
]);
const relayMessageInput = z.object({
  version: z.literal(1),
  origin: z.string().uuid(),
  kind: z.enum(["merchant", "business", "user"]),
  userId: z.number().int().positive().optional(),
  event: realtimeEnvelopeInput,
  payload: relayPayloadInput,
}).strict();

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
  const isVercel = process.env.VERCEL === "1";
  if (isVercel) {
    const supabaseUrl = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
    // A secret/service-role key is needed only by this server-side relay. It is
    // never sent to browser code. Private channels prevent project users from
    // subscribing to operational event traffic with the publishable key.
    const serverKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serverKey) {
      throw new Error("SUPABASE_URL and the server-only SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) are required for Vercel realtime relay.");
    }
    supabase = createClient(supabaseUrl, serverKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    relayChannel = supabase.channel("queuesync:server-relay", { config: { private: true } });
    relayChannel.on("broadcast", { event: "queue-sync-event" }, message => {
      void receiveRelayMessage(message.payload);
    });
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Timed out connecting to the Supabase Realtime relay.")), 10_000);
      relayChannel!.subscribe(status => {
        if (status === "SUBSCRIBED") {
          clearTimeout(timeout);
          resolve();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          clearTimeout(timeout);
          reject(new Error(`Supabase Realtime relay failed to subscribe (${status}).`));
        }
      });
    }).catch(async error => {
      if (relayChannel) await supabase?.removeChannel(relayChannel);
      relayChannel = null;
      supabase = null;
      throw error;
    });
  }
  const gateway = new Server(server, {
    path: "/api/socket.io",
    // Engine.IO's allowRequest below performs the authoritative origin check
    // with both Origin and Host. Reflecting here allows same-origin Vercel
    // requests, whose host is not available to the CORS callback.
    cors: { origin: true, credentials: true },
    allowRequest: (request, callback) => callback(null, isAllowedSocketOrigin(request.headers.origin, request.headers.host)),
  });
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
  const channel = relayChannel;
  const client = supabase;
  relayChannel = null;
  supabase = null;
  if (channel && client) await client.removeChannel(channel);
}

async function publishRelay(message: Omit<z.infer<typeof relayMessageInput>, "version" | "origin">) {
  const channel = relayChannel;
  if (!channel) return;
  try {
    const result = await channel.send({
      type: "broadcast",
      event: "queue-sync-event",
      payload: { version: 1, origin: instanceId, ...message },
    });
    if (result !== "ok") console.error("[Realtime] Supabase relay publish failed", result);
  } catch (error) {
    console.error("[Realtime] Supabase relay publish failed", error instanceof Error ? error.message : "unknown error");
  }
}

async function deliverMerchantLocally(event: z.infer<typeof realtimeEnvelopeInput>, payload: z.infer<typeof relayPayloadInput>) {
  const current = io;
  if (!current) return;
  const room = merchantRoom(event.businessId);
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
      if (await getMember(event.businessId, user.id)) recipients.push(socket.id);
      else await socket.leave(room);
    } catch {
      await socket.leave(room);
    }
  }));
  if (recipients.length) current.to(recipients).emit(event.event, { ...event, payload });
}

async function receiveRelayMessage(value: unknown) {
  const parsed = relayMessageInput.safeParse(value);
  if (!parsed.success || parsed.data.origin === instanceId) return;
  const { kind, event, payload, userId } = parsed.data;
  if (kind === "merchant") {
    const isMerchantEvent = event.event.startsWith("booking:") || event.event.startsWith("queue:") || event.event === "wait-time:updated" || event.event === "resource:updated";
    if (!("changed" in payload) || !isMerchantEvent || userId !== undefined) return;
    await deliverMerchantLocally(event, payload);
    return;
  }
  if (kind === "business") {
    if (event.event !== "resource:updated" || !("catalog" in payload)) return;
    io?.to(businessRoom(event.businessId)).emit(event.event, { ...event, payload });
    return;
  }
  const isPrivateQueueUpdate = (event.event.startsWith("queue:") || event.event === "wait-time:updated") && "changed" in payload && payload.changed === "queue";
  const isPrivateNotification = event.event === "notification:created" && "notification" in payload;
  if (!userId || (!isPrivateQueueUpdate && !isPrivateNotification)) return;
  const eventUserId = userRoom(userId);
  const localSockets = io?.in(eventUserId);
  if (!localSockets) return;
  let recipients: string[];
  try {
    const sockets = await localSockets.fetchSockets();
    recipients = sockets
      .filter(socket => (socket.data.user as { id?: number } | null)?.id === userId)
      .map(socket => socket.id);
  } catch {
    return;
  }
  if (recipients.length) io?.to(recipients).emit(event.event, { ...event, payload });
}

export async function emitMerchantEvent(event: RealtimeEvent) {
  const envelope = realtimeEnvelopeInput.safeParse(event);
  if (!envelope.success) return;
  const changed = envelope.data.event.startsWith("booking:") ? "bookings" : envelope.data.event.startsWith("queue:") || envelope.data.event === "wait-time:updated" ? "queue" : "catalog";
  const payload = { changed } as const;
  await deliverMerchantLocally(envelope.data, payload);
  await publishRelay({ kind: "merchant", event: envelope.data, payload });
}

export function emitPublicBusinessEvent(event: RealtimeEvent) {
  // Public rooms receive an invalidation hint only. The public API remains the
  // source of truth and applies its own active/public filters on refetch.
  const safeEvent = publicCatalogEventInput.safeParse(event);
  if (!safeEvent.success) return;
  io?.to(businessRoom(safeEvent.data.businessId)).emit(safeEvent.data.event, safeEvent.data);
  void publishRelay({ kind: "business", event: safeEvent.data, payload: safeEvent.data.payload });
}

export function emitUserEvent(userId: number, event: RealtimeEvent) {
  if (!Number.isSafeInteger(userId) || userId <= 0) return;
  const envelope = realtimeEnvelopeInput.safeParse(event);
  if (!envelope.success) return;
  if (envelope.data.event === "notification:created") {
    const payload = event.payload as { notification?: { id?: unknown; title?: unknown; message?: unknown } };
    const rawId = payload?.notification?.id;
    const id = typeof rawId === "string" || typeof rawId === "number" ? String(rawId).slice(0, 36) : "";
    const title = typeof payload?.notification?.title === "string" ? payload.notification.title.slice(0, 160) : "QueueSync";
    const message = typeof payload?.notification?.message === "string" ? payload.notification.message.slice(0, 800) : "A QueueSync update is available.";
    if (!id) return;
    io?.to(userRoom(userId)).emit(envelope.data.event, { ...envelope.data, payload: { notification: { id, title, message } } });
    void publishRelay({ kind: "user", userId, event: envelope.data, payload: { notification: { id, title, message } } });
    return;
  }
  if (envelope.data.event.startsWith("queue:") || envelope.data.event === "wait-time:updated") {
    io?.to(userRoom(userId)).emit(envelope.data.event, { ...envelope.data, payload: { changed: "queue" } });
    void publishRelay({ kind: "user", userId, event: envelope.data, payload: { changed: "queue" } });
  }
}
