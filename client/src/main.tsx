import { trpc } from "@/lib/trpc";
import { UNAUTHED_ERR_MSG } from "@shared/const";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink, TRPCClientError } from "@trpc/client";
import { createRoot } from "react-dom/client";
import superjson from "superjson";
import App from "./App";
import { startLogin } from "./const";
import { exchangeSupabaseSession, isSupabaseConfigured, supabase } from "./lib/supabase";
import { hydrateDesktopOfflineCache, persistDesktopOfflineCache } from "./lib/desktopOfflineCache";
import { resetDesktopNotificationScope } from "./lib/desktopNotifications";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      gcTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: true,
    },
  },
});

let handleDesktopSessionExpiration: (() => void) | null = null;

const redirectToLoginIfUnauthorized = (error: unknown) => {
  if (!(error instanceof TRPCClientError)) return;
  if (typeof window === "undefined") return;

  const isUnauthorized = error.message === UNAUTHED_ERR_MSG;

  if (!isUnauthorized) return;

  handleDesktopSessionExpiration?.();

  startLogin();
};

queryClient.getQueryCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.query.state.error;
    redirectToLoginIfUnauthorized(error);
    console.error("[API Query Error]", error);
  }
});

queryClient.getMutationCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.mutation.state.error;
    redirectToLoginIfUnauthorized(error);
    console.error("[API Mutation Error]", error);
  }
});

const trpcClient = trpc.createClient({
  links: [
    httpBatchLink({
      url: `${(import.meta.env.VITE_API_BASE_URL ?? window.location.origin).replace(/\/$/, "")}/api/trpc`,
      transformer: superjson,
      fetch(input, init) {
        if (window.QueueSyncDesktop?.isDesktop && !navigator.onLine) {
          return Promise.reject(new Error("QueueSync is offline. The merchant workspace is read-only until the connection returns."));
        }
        return globalThis.fetch(input, {
          ...(init ?? {}),
          credentials: "include",
        });
      },
    }),
  ],
});

async function bootstrap() {
  let sessionAccessToken: string | null = null;
  if (isSupabaseConfigured && supabase) {
    let currentUserId: string | null = null;
    let stopPersisting: (() => void) | null = null;
    let transition = Promise.resolve();
    const desktop = window.QueueSyncDesktop;
    const changeIdentity = (nextUserId: string | null) => {
      if (nextUserId === currentUserId) return;
      currentUserId = nextUserId;
      stopPersisting?.();
      stopPersisting = null;
      queryClient.clear();
      resetDesktopNotificationScope(nextUserId);
      transition = transition.then(async () => {
        if (currentUserId !== nextUserId) return;
        if (desktop?.isDesktop) {
          try { await trpcClient.auth.logout.mutate(); } catch { /* The prior session may already be expired or offline. */ }
          await desktop.clearSession();
          if (currentUserId !== nextUserId) return;
          await desktop.setCacheAccount(null);
          if (nextUserId) {
            if (currentUserId !== nextUserId) return;
            await desktop.setCacheAccount(nextUserId);
            if (currentUserId !== nextUserId) { await desktop.setCacheAccount(null); return; }
            await hydrateDesktopOfflineCache(queryClient, nextUserId);
            if (currentUserId !== nextUserId) { queryClient.clear(); await desktop.setCacheAccount(null); return; }
            stopPersisting = persistDesktopOfflineCache(queryClient, nextUserId);
          }
        }
        if (nextUserId) {
          const { data } = await supabase!.auth.getSession();
          if (data.session?.user.id === nextUserId && navigator.onLine) await exchangeSupabaseSession(data.session.access_token);
        }
      }).catch(error => {
        queryClient.clear();
        stopPersisting?.();
        stopPersisting = null;
        if (desktop?.isDesktop) void desktop.setCacheAccount(null);
        console.error("[Auth] Could not complete account transition", error instanceof Error ? error.message : "unknown error");
      });
    };
    if (desktop?.isDesktop) {
      handleDesktopSessionExpiration = () => {
        changeIdentity(null);
        void supabase!.auth.signOut().catch(() => undefined);
      };
    }
    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") return;
      const nextUserId = session?.user.id ? `supabase:${session.user.id}` : null;
      if (nextUserId && nextUserId === currentUserId) {
        if ((event === "TOKEN_REFRESHED" || event === "SIGNED_IN") && session?.access_token && navigator.onLine) {
          const accessToken = session.access_token;
          void Promise.resolve().then(() => exchangeSupabaseSession(accessToken)).catch(error => {
            if (currentUserId !== nextUserId) return;
            queryClient.clear();
            stopPersisting?.();
            stopPersisting = null;
            if (desktop?.isDesktop) { void desktop.clearSession(); void desktop.setCacheAccount(null); }
            currentUserId = null;
            resetDesktopNotificationScope(null);
            console.error("[Auth] Could not refresh QueueSync session", error instanceof Error ? error.message : "unknown error");
          });
        }
        return;
      }
      changeIdentity(nextUserId);
    });
    // Magic-link callbacks are parsed by Supabase before the app's auth query runs.
    const { data, error } = await supabase.auth.getSession();
    if (error) console.error("[Auth] Could not restore Supabase session", error.message);
    sessionAccessToken = data.session?.access_token ?? null;
    const userId = data.session?.user.id ? `supabase:${data.session.user.id}` : null;
    currentUserId = userId;
    resetDesktopNotificationScope(userId);
    if (window.QueueSyncDesktop?.isDesktop) {
      await window.QueueSyncDesktop.setCacheAccount(userId);
      if (userId) {
        await hydrateDesktopOfflineCache(queryClient, userId);
        stopPersisting = persistDesktopOfflineCache(queryClient, userId);
      }
    }
    if (sessionAccessToken && navigator.onLine) {
      try {
        await exchangeSupabaseSession(sessionAccessToken);
      } catch (syncError) {
        try { await trpcClient.auth.logout.mutate(); } catch { /* Best effort cleanup after failed authentication. */ }
        if (window.QueueSyncDesktop?.isDesktop) await window.QueueSyncDesktop.clearSession();
        queryClient.clear();
        stopPersisting?.();
        stopPersisting = null;
        if (window.QueueSyncDesktop?.isDesktop) await window.QueueSyncDesktop.setCacheAccount(null);
        currentUserId = null;
        resetDesktopNotificationScope(null);
        console.error("[Auth] Could not establish QueueSync session", syncError instanceof Error ? syncError.message : "unknown error");
      }
    }
    window.addEventListener("beforeunload", () => {
      authListener.subscription.unsubscribe();
      handleDesktopSessionExpiration = null;
    }, { once: true });
  }

  createRoot(document.getElementById("root")!).render(
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </trpc.Provider>
  );
}

void bootstrap();
