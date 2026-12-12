import React, { useEffect, useState } from "react";
import { MonitorCog, WifiOff } from "lucide-react";

export function DesktopOperationsRibbon() {
  if (typeof window === "undefined" || !window.QueueSyncDesktop?.isDesktop) return null;
  return <DesktopRibbon />;
}

function DesktopRibbon() {
  const desktop = window.QueueSyncDesktop;
  const [notificationsSupported, setNotificationsSupported] = useState(false);
  const [connected, setConnected] = useState(navigator.onLine);
  const [cachedAt, setCachedAt] = useState<number | null>(null);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [notificationPreferenceUnsaved, setNotificationPreferenceUnsaved] = useState(false);
  useEffect(() => {
    void desktop?.notificationsSupported().then(setNotificationsSupported).catch(() => setNotificationsSupported(false));
    let active = true;
    void desktop?.readSettings().then(settings => { if (active) setNotificationsEnabled(settings.desktopNotifications); }).catch(() => undefined);
    const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? window.location.origin).replace(/\/$/, "");
    const checkConnection = async () => {
      if (!navigator.onLine) { if (active) setConnected(false); return; }
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch(`${apiBaseUrl}/api/health`, { cache: "no-store", credentials: "include", signal: controller.signal });
        if (active) setConnected(response.ok);
      } catch {
        if (active) setConnected(false);
      } finally {
        window.clearTimeout(timeout);
      }
    };
    const handleCache = (event: Event) => {
      const savedAt = (event as CustomEvent<{ savedAt?: number }>).detail?.savedAt;
      if (typeof savedAt === "number") setCachedAt(savedAt);
    };
    const handleNetworkChange = () => { void checkConnection(); };
    void desktop?.readOfflineCache().then(raw => {
      if (!active || !raw) return;
      const value = JSON.parse(raw) as { savedAt?: number };
      if (typeof value.savedAt === "number") setCachedAt(value.savedAt);
    }).catch(() => undefined);
    void checkConnection();
    const interval = window.setInterval(() => void checkConnection(), 20_000);
    window.addEventListener("online", handleNetworkChange);
    window.addEventListener("offline", handleNetworkChange);
    window.addEventListener("queuesync:offline-cache", handleCache);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("online", handleNetworkChange);
      window.removeEventListener("offline", handleNetworkChange);
      window.removeEventListener("queuesync:offline-cache", handleCache);
    };
  }, [desktop]);
  const savedLabel = cachedAt ? `Last saved ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(cachedAt)}` : "No saved merchant snapshot yet";
  if (!connected) return <div data-testid="desktop-offline-banner" role="status" className="flex items-start gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs leading-5 text-amber-100 sm:px-8"><WifiOff className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>Offline · Read-only.</strong> Merchant data may be out of date. {savedLabel}. Reconnect to make or confirm changes.</span></div>;
  return <div data-testid="desktop-operations-ribbon" className="hidden border-b border-primary/20 bg-primary/5 px-8 py-2.5 lg:flex lg:items-center lg:justify-between"><div className="flex items-center gap-2 text-xs font-bold text-primary"><MonitorCog className="h-3.5 w-3.5" />Merchant desktop session <span className="text-muted-foreground">· {notificationsSupported ? "native notifications available" : "in-app notifications"}</span><label className="ml-3 flex items-center gap-1.5 text-foreground"><input type="checkbox" aria-label="Enable desktop notifications" checked={notificationsEnabled} onChange={event => { const enabled = event.target.checked; setNotificationsEnabled(enabled); void desktop?.writeSettings({ desktopNotifications: enabled }).then(saved => setNotificationPreferenceUnsaved(!saved)).catch(() => setNotificationPreferenceUnsaved(true)); }} />Desktop notifications</label>{notificationPreferenceUnsaved ? <span role="status" className="font-medium text-amber-700">Preference applies for this session but could not be saved securely.</span> : null}</div><div className="text-[11px] font-semibold text-muted-foreground">Cmd/Ctrl + R refreshes this operations workspace</div></div>;
}
