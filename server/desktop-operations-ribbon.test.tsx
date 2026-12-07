/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DesktopOperationsRibbon } from "../client/src/components/DesktopOperationsRibbon";

describe("QueueSync desktop operations ribbon", () => {
  afterEach(() => { delete window.QueueSyncDesktop; vi.unstubAllGlobals(); });

  it("renders dedicated merchant desktop operational context only when the Electron bridge is present", async () => {
    window.QueueSyncDesktop = { isDesktop: true, workspace: "merchant-operations", notify: async () => true, notificationsSupported: async () => true, clearSession: async () => true, readSettings: async () => ({ desktopNotifications: true }), writeSettings: async () => true, retry: async () => true, readOfflineCache: async () => null, writeOfflineCache: async () => true, clearOfflineCache: async () => true, setCacheAccount: async () => true };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
    render(<DesktopOperationsRibbon />);
    expect(screen.getByTestId("desktop-operations-ribbon").textContent).toContain("Merchant desktop session");
    expect(await screen.findByText(/native notifications available/i)).toBeTruthy();
  });
});
