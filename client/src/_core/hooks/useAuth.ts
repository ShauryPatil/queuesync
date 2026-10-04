import { startLogin } from "@/const";
import { trpc } from "@/lib/trpc";
import { TRPCClientError } from "@trpc/client";
import { useCallback, useEffect, useMemo } from "react";

type UseAuthOptions = {
  redirectOnUnauthenticated?: boolean;
  redirectPath?: string;
};

let removeExitCleanup: (() => void) | null = null;
let exitCleanupRefs = 0;

function registerExitCleanup() {
  exitCleanupRefs += 1;
  if (removeExitCleanup) {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      exitCleanupRefs -= 1;
      if (exitCleanupRefs === 0) removeExitCleanup?.();
    };
  }
  let sent = false;
  const purge = () => {
    if (sent) return;
    sent = true;
    const body = new Blob(["{}"], { type: "application/json" });
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/visitor-exit", body);
    } else {
      void fetch("/api/visitor-exit", { method: "POST", body, credentials: "include", keepalive: true });
    }
  };
  window.addEventListener("pagehide", purge);
  window.addEventListener("beforeunload", purge);
  removeExitCleanup = () => {
    window.removeEventListener("pagehide", purge);
    window.removeEventListener("beforeunload", purge);
    removeExitCleanup = null;
    exitCleanupRefs = 0;
  };
  let released = false;
  return () => {
    if (released) return;
    released = true;
    exitCleanupRefs -= 1;
    if (exitCleanupRefs === 0) removeExitCleanup?.();
  };
}

export function useAuth(options?: UseAuthOptions) {
  // Start the local demo login only from the redirect effect, never during render.
  const { redirectOnUnauthenticated = false, redirectPath } = options ?? {};
  const utils = trpc.useUtils();

  const meQuery = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });

  const logoutMutation = trpc.auth.logout.useMutation({
    onSuccess: () => {
      utils.auth.me.setData(undefined, null);
    },
  });

  const logout = useCallback(async () => {
    try {
      await logoutMutation.mutateAsync();
    } catch (error: unknown) {
      if (
        error instanceof TRPCClientError &&
        error.data?.code === "UNAUTHORIZED"
      ) {
        return;
      }
      throw error;
    } finally {
      removeExitCleanup?.();
      localStorage.removeItem("manus-runtime-user-info");
      utils.auth.me.setData(undefined, null);
      await utils.auth.me.invalidate();
    }
  }, [logoutMutation, utils]);

  const state = useMemo(() => {
    localStorage.setItem(
      "manus-runtime-user-info",
      JSON.stringify(meQuery.data)
    );
    return {
      user: meQuery.data ?? null,
      loading: meQuery.isLoading || logoutMutation.isPending,
      error: meQuery.error ?? logoutMutation.error ?? null,
      isAuthenticated: Boolean(meQuery.data),
    };
  }, [
    meQuery.data,
    meQuery.error,
    meQuery.isLoading,
    logoutMutation.error,
    logoutMutation.isPending,
  ]);

  useEffect(() => {
    if (state.user) return registerExitCleanup();
    removeExitCleanup?.();
    return undefined;
  }, [state.user]);

  useEffect(() => {
    if (!redirectOnUnauthenticated) return;
    if (meQuery.isLoading || logoutMutation.isPending) return;
    if (state.user) return;
    if (typeof window === "undefined") return;
    if (redirectPath && window.location.pathname === redirectPath) return;

    // Navigate at this moment only.
    if (redirectPath) {
      window.location.href = redirectPath;
    } else {
      startLogin();
    }
  }, [
    redirectOnUnauthenticated,
    redirectPath,
    logoutMutation.isPending,
    meQuery.isLoading,
    state.user,
  ]);

  return {
    ...state,
    refresh: () => meQuery.refetch(),
    logout,
  };
}
