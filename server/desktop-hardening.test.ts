import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { resetDesktopNotificationScope, shouldShowDesktopNotification } from "../client/src/lib/desktopNotifications";

const require = createRequire(import.meta.url);
const runtimeConfig = require("../desktop/runtime-config.cjs") as {
  createRuntimeConfig: (url: string) => { merchantUrl: string; apiBaseUrl: string };
  validateRuntimeConfig: (config: unknown) => { merchantUrl: string; apiBaseUrl: string };
};
const { createNotificationDeduper } = require("../desktop/notification-dedup.cjs") as {
  createNotificationDeduper: (maxEntries?: number) => { setAccount: (accountId: string | null) => void; markSeen: (accountId: string, eventId: string) => boolean };
};
const { cacheSnapshotMatchesAccount } = require("../desktop/cache-policy.cjs") as {
  cacheSnapshotMatchesAccount: (snapshot: string, accountId: string | null, maxBytes: number) => boolean;
};

describe("QueueSync desktop hardening", () => {
  it("generates matching merchant and API URLs and rejects invalid endpoints", () => {
    expect(runtimeConfig.createRuntimeConfig("https://example.com/merchant")).toEqual({
      merchantUrl: "https://example.com/merchant",
      apiBaseUrl: "https://example.com",
    });
    expect(() => runtimeConfig.createRuntimeConfig("https://example.com/elsewhere")).toThrow(/\/merchant/);
    expect(() => runtimeConfig.validateRuntimeConfig({ merchantUrl: "https://example.com/merchant", apiBaseUrl: "https://wrong.example" })).toThrow(/match/);
  });

  it("uses the shared runtime config path for both supported build preparations", () => {
    for (const name of ["prepare-build.cjs", "build.cjs"]) {
      const source = readFileSync(new URL(`../desktop/${name}`, import.meta.url), "utf8");
      expect(source).toContain("writeRuntimeConfig");
      expect(source).toContain("QUEUESYNC_WEB_URL");
    }
    const main = readFileSync(new URL("../desktop/main.cjs", import.meta.url), "utf8");
    const preload = readFileSync(new URL("../desktop/preload.cjs", import.meta.url), "utf8");
    expect(main).toContain('ipcMain.handle("queuesync:cache-account"');
    expect(main).toContain('ipcMain.handle("queuesync:session-clear"');
    expect(main).toContain('ipcMain.handle("queuesync:settings-write"');
    expect(main).toContain("contextIsolation: true");
    expect(main).toContain("sandbox: true");
    expect(main).toContain("webSecurity: true");
    expect(main).toContain("nodeIntegration: false");
    expect(preload).toContain("setCacheAccount");
    expect(preload).not.toMatch(/require\(['"]node:|readFile|writeFile|exec/);
  });

  it("isolates duplicate-event suppression between accounts and resets on sign-out", () => {
    resetDesktopNotificationScope("supabase:account-a");
    expect(shouldShowDesktopNotification("supabase:account-a", "event-1")).toBe(true);
    expect(shouldShowDesktopNotification("supabase:account-a", "event-1")).toBe(false);
    resetDesktopNotificationScope("supabase:account-b");
    expect(shouldShowDesktopNotification("supabase:account-b", "event-1")).toBe(true);
    expect(shouldShowDesktopNotification("supabase:account-a", "event-2")).toBe(false);
    resetDesktopNotificationScope(null);
    expect(shouldShowDesktopNotification("supabase:account-b", "event-2")).toBe(false);
  });

  it("keeps native notification deduplication account-scoped and bounded", () => {
    const deduper = createNotificationDeduper(2);
    deduper.setAccount("supabase:account-a");
    expect(deduper.markSeen("supabase:account-a", "event-1")).toBe(true);
    expect(deduper.markSeen("supabase:account-a", "event-1")).toBe(false);
    deduper.setAccount("supabase:account-b");
    expect(deduper.markSeen("supabase:account-b", "event-1")).toBe(true);
    expect(deduper.markSeen("supabase:account-a", "event-2")).toBe(false);
    deduper.markSeen("supabase:account-b", "event-2");
    deduper.markSeen("supabase:account-b", "event-3");
    expect(deduper.markSeen("supabase:account-b", "event-1")).toBe(true);
  });

  it("does not return decrypted cache contents for another or unauthenticated account", () => {
    const snapshot = JSON.stringify({ version: 1, userId: "supabase:account-a", savedAt: Date.now(), state: { queries: [] } });
    expect(cacheSnapshotMatchesAccount(snapshot, "supabase:account-a", 1024)).toBe(true);
    expect(cacheSnapshotMatchesAccount(snapshot, "supabase:account-b", 1024)).toBe(false);
    expect(cacheSnapshotMatchesAccount(snapshot, null, 1024)).toBe(false);
    expect(cacheSnapshotMatchesAccount(snapshot, "supabase:account-a", 2)).toBe(false);
  });

  it("wires auth changes to protected-state clearing, token refresh, and listener cleanup", () => {
    const entry = readFileSync(new URL("../client/src/main.tsx", import.meta.url), "utf8");
    expect(entry).toContain("supabase.auth.onAuthStateChange");
    expect(entry).toContain('event === "TOKEN_REFRESHED"');
    expect(entry).toContain("changeIdentity(nextUserId)");
    expect(entry).toContain("queryClient.clear()");
    expect(entry).toContain("desktop.setCacheAccount(null)");
    expect(entry).toContain("desktop.clearSession()");
    expect(entry).toContain("handleDesktopSessionExpiration?.()");
    expect(entry).toContain("changeIdentity(null);");
    expect(entry).toContain("authListener.subscription.unsubscribe()");
  });

  it("loads and persists notification preferences through encrypted, validated IPC", () => {
    const main = readFileSync(new URL("../desktop/main.cjs", import.meta.url), "utf8");
    expect(main).toContain("loadDesktopSettings();");
    expect(main).toContain("safeStorage.decryptString");
    expect(main).toContain("safeStorage.encryptString");
    expect(main).toContain("typeof settings.desktopNotifications !== \"boolean\"");
    expect(main).toContain("notificationDeduper.markSeen(cacheAccountId, eventId)");
    expect(main).toContain("cacheSnapshotMatchesAccount(decrypted, cacheAccountId, maxCacheBytes)");
    expect(main).toContain('return senderUrl.href === offlinePageUrl');
    expect(main.indexOf("desktopNotificationsEnabled = settings.desktopNotifications")).toBeLessThan(main.indexOf("if (!safeStorage.isEncryptionAvailable()) return false;"));
  });
});
