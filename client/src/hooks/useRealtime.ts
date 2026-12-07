import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { shouldShowDesktopNotification } from "@/lib/desktopNotifications";

export type QueueSyncRealtimeEvent = {
  event?: string;
  payload?: { changed?: "bookings" | "queue" | "catalog"; notification?: { id?: string; title?: string; message?: string } };
};

export type RealtimeStatus = "idle" | "connecting" | "connected" | "disconnected";

export function useRealtime(businessId: string | undefined, onEvent: (event?: QueueSyncRealtimeEvent) => void, merchant = false, userId?: string | number) {
  const [status, setStatus] = useState<RealtimeStatus>("idle");
  useEffect(() => {
    if (!businessId) { setStatus("idle"); return; }
    setStatus("connecting");
    const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? window.location.origin).replace(/\/$/, "");
    const socket = io(apiBaseUrl, { path: "/api/socket.io", transports: ["websocket"], withCredentials: true, reconnection: true });
    const events = ["queue:joined", "queue:updated", "queue:called", "queue:started", "queue:completed", "queue:no-show", "queue:cancelled", "booking:created", "booking:updated", "resource:updated", "wait-time:updated", "notification:created"];
    let hasConnected = false;
    const subscribeRooms = () => {
      socket.emit("subscribe:business", { businessId });
      if (merchant) socket.emit("subscribe:merchant", { businessId });
    };
    const handleEvent = (payload: QueueSyncRealtimeEvent) => {
      const notification = payload.payload?.notification;
      if (payload.event === "notification:created" && notification?.id && notification && window.QueueSyncDesktop && userId !== undefined && shouldShowDesktopNotification(String(userId), notification.id)) void window.QueueSyncDesktop.notify(notification.id, "QueueSync", "There's an update to your merchant workspace.");
      onEvent(payload);
    };
    socket.on("connect", () => {
      setStatus("connected");
      subscribeRooms();
      if (hasConnected) onEvent({ event: "connection:restored" });
      hasConnected = true;
    });
    socket.on("disconnect", () => setStatus("disconnected"));
    socket.on("connect_error", () => setStatus("disconnected"));
    events.forEach(event => socket.on(event, handleEvent));
    return () => { socket.emit("unsubscribe:business", { businessId }); if (merchant) socket.emit("unsubscribe:merchant", { businessId }); socket.off("connect"); socket.off("disconnect"); socket.off("connect_error"); events.forEach(event => socket.off(event, handleEvent)); socket.close(); };
  }, [businessId, merchant, onEvent, userId]);
  return status;
}
