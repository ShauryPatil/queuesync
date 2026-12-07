const MAX_RECENT_NOTIFICATION_IDS = 256;
let activeUserId: string | null = null;
const seen = new Set<string>();

export function resetDesktopNotificationScope(userId: string | null) {
  if (activeUserId === userId) return;
  activeUserId = userId;
  seen.clear();
}

export function shouldShowDesktopNotification(userId: string, eventId: string) {
  if (!eventId || activeUserId !== userId || seen.has(eventId)) return false;
  seen.add(eventId);
  if (seen.size > MAX_RECENT_NOTIFICATION_IDS) seen.delete(seen.values().next().value!);
  return true;
}
