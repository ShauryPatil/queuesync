import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const desktopMain = readFileSync(new URL("../desktop/main.cjs", import.meta.url), "utf8");
const desktopPreload = readFileSync(new URL("../desktop/preload.cjs", import.meta.url), "utf8");

describe("QueueSync merchant desktop shell", () => {
  it("provides a dedicated merchant operations window and native workspace controls", () => {
    expect(desktopMain).toContain("QueueSync — Merchant Operations");
    expect(desktopMain).toContain("autoHideMenuBar: true");
    expect(desktopMain).toContain("installApplicationMenu");
    expect(desktopMain).toContain("Refresh workspace");
    expect(desktopMain).toContain("Open customer view");
    expect(desktopMain).toContain('backgroundColor: "#171029"');
    expect(desktopMain).toContain("contextIsolation: true");
    expect(desktopMain).toContain("nodeIntegration: false");
    expect(desktopMain).toContain("sandbox: true");
    expect(desktopMain).toContain('event.preventDefault()');
    expect(desktopMain).toContain('ipcMain.handle("queuesync:retry"');
    expect(desktopPreload).toContain('workspace: "merchant-operations"');
    expect(desktopPreload).toContain('ipcRenderer.invoke("queuesync:notify"');
    expect(desktopPreload).toContain('ipcRenderer.invoke("queuesync:retry")');
    expect(desktopPreload).toContain('queuesyncDesktop = "merchant-operations"');
  });

  it("requires a public HTTPS merchant URL for packaged builds", () => {
    const buildConfig = readFileSync(new URL("../desktop/prepare-build.cjs", import.meta.url), "utf8");
    expect(buildConfig).toContain("QUEUESYNC_WEB_URL");
    expect(buildConfig).toContain('merchantUrl.protocol !== "https:"');
    expect(buildConfig).toContain('merchantUrl.pathname.replace(/\\/+$/, "") !== "/merchant"');
    expect(buildConfig).toContain('path.join(__dirname, "runtime-config.json")');
  });
});
