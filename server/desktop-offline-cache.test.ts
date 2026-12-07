/** @vitest-environment jsdom */
import { QueryClient, dehydrate } from "@tanstack/react-query";
import superjson from "superjson";
import { afterEach, describe, expect, it } from "vitest";
import { hydrateDesktopOfflineCache } from "../client/src/lib/desktopOfflineCache";

describe("desktop offline cache account isolation", () => {
  afterEach(() => { delete window.QueueSyncDesktop; });

  it("does not hydrate Account A's snapshot for Account B after sign-out and account switching", async () => {
    const accountA = new QueryClient();
    accountA.setQueryData(["auth.me"], { id: "account-a", displayName: "A private profile" });
    const snapshot = JSON.stringify({
      version: 1,
      userId: "supabase:account-a",
      savedAt: Date.now(),
      state: superjson.serialize(dehydrate(accountA)),
    });
    const cache = { value: snapshot };
    window.QueueSyncDesktop = {
      isDesktop: true,
      workspace: "merchant-operations",
      notify: async () => false,
      notificationsSupported: async () => true,
      clearSession: async () => true,
      readSettings: async () => ({ desktopNotifications: true }),
      writeSettings: async () => true,
      retry: async () => true,
      readOfflineCache: async () => cache.value,
      writeOfflineCache: async value => { cache.value = value; return true; },
      clearOfflineCache: async () => { cache.value = ""; return true; },
      setCacheAccount: async userId => { if (!userId) cache.value = ""; return true; },
    };

    const accountAView = new QueryClient();
    expect(await hydrateDesktopOfflineCache(accountAView, "supabase:account-a")).toBeTruthy();
    expect(accountAView.getQueryData(["auth.me"])).toEqual({ id: "account-a", displayName: "A private profile" });

    await window.QueueSyncDesktop.setCacheAccount(null);
    await window.QueueSyncDesktop.setCacheAccount("supabase:account-b");
    const accountBView = new QueryClient();
    expect(await hydrateDesktopOfflineCache(accountBView, "supabase:account-b")).toBeNull();
    expect(accountBView.getQueryData(["auth.me"])).toBeUndefined();
  });
});
