import { dehydrate, hydrate, type DehydratedState, type Query, type QueryClient } from "@tanstack/react-query";
import superjson from "superjson";

const CACHE_VERSION = 1;
const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const merchantQueries = new Set([
  "auth.me",
  "businesses.mine",
  "businesses.get",
  "analytics.get",
  "queue.listLive",
  "queue.priorityOptions",
  "resources.list",
  "schedules.list",
  "services.list",
  "bookings.merchantList",
  "notifications.list",
  "history.list",
]);

type OfflineSnapshot = {
  version: 1;
  userId: string;
  savedAt: number;
  state: ReturnType<typeof superjson.serialize>;
};

function queryPath(query: Query) {
  const first = query.queryKey[0];
  return Array.isArray(first) ? first.join(".") : "";
}

function isMerchantQuery(query: Query) {
  return merchantQueries.has(queryPath(query)) && query.state.data !== undefined;
}

function publishCacheTime(savedAt: number) {
  window.dispatchEvent(new CustomEvent("queuesync:offline-cache", { detail: { savedAt } }));
}

export async function hydrateDesktopOfflineCache(queryClient: QueryClient, userId: string) {
  const desktop = window.QueueSyncDesktop;
  if (!desktop?.isDesktop) return null;
  try {
    const raw = await desktop.readOfflineCache();
    if (!raw) return null;
    const snapshot = JSON.parse(raw) as OfflineSnapshot;
    const age = Date.now() - snapshot.savedAt;
    if (snapshot.version !== CACHE_VERSION || snapshot.userId !== userId || age < 0 || age > CACHE_MAX_AGE_MS) return null;
    const state = superjson.deserialize(snapshot.state) as DehydratedState;
    hydrate(queryClient, state);
    publishCacheTime(snapshot.savedAt);
    return snapshot.savedAt;
  } catch (error) {
    console.warn("[Desktop] Could not restore the encrypted merchant snapshot", error);
    return null;
  }
}

export function persistDesktopOfflineCache(queryClient: QueryClient, userId: string) {
  const desktop = window.QueueSyncDesktop;
  if (!desktop?.isDesktop) return () => undefined;
  let timer: number | undefined;
  let writeInProgress = false;
  const save = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(async () => {
      if (!navigator.onLine || writeInProgress) return;
      const state = dehydrate(queryClient, { shouldDehydrateQuery: isMerchantQuery });
      if (!state.queries.length) return;
      writeInProgress = true;
      try {
        const savedAt = Date.now();
        const snapshot: OfflineSnapshot = {
          version: CACHE_VERSION,
          userId,
          savedAt,
          state: superjson.serialize(state),
        };
        if (await desktop.writeOfflineCache(JSON.stringify(snapshot))) publishCacheTime(savedAt);
      } catch (error) {
        console.warn("[Desktop] Could not save the encrypted merchant snapshot", error);
      } finally {
        writeInProgress = false;
      }
    }, 750);
  };
  const unsubscribe = queryClient.getQueryCache().subscribe(event => {
    if (event.type === "updated" && event.action.type === "success") save();
  });
  return () => {
    window.clearTimeout(timer);
    unsubscribe();
  };
}

export async function clearDesktopOfflineCache() {
  try { await window.QueueSyncDesktop?.clearOfflineCache(); }
  catch (error) { console.warn("[Desktop] Could not clear the encrypted merchant snapshot", error); }
}
