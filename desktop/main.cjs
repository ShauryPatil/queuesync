const { app, BrowserWindow, Menu, Notification, ipcMain, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const developmentUrl = process.env.QUEUESYNC_WEB_URL || "http://localhost:3000/merchant";
let merchantUrl = developmentUrl;
try {
  const configPath = path.join(__dirname, "runtime-config.json");
  if (app.isPackaged) merchantUrl = JSON.parse(fs.readFileSync(configPath, "utf8")).merchantUrl;
} catch (error) {
  merchantUrl = null;
  console.error("QueueSync desktop configuration is missing or invalid:", error.message);
}

function openExternalSafely(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol === "https:" || url.protocol === "http:") {
      void shell.openExternal(url.toString()).catch(error => console.error("Could not open external link:", error.message));
    }
  } catch {
    // Ignore malformed or non-web URLs from page content.
  }
}

function showOfflinePage(window, message) {
  if (!window || window.isDestroyed()) return;
  console.error(message);
  void window.loadFile(path.join(__dirname, "offline.html"));
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: "#171029",
    title: "QueueSync — Merchant Operations",
    autoHideMenuBar: true,
    show: false,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  window.once("ready-to-show", () => window.show());
  window.webContents.on("did-finish-load", () => window.setTitle("QueueSync — Merchant Operations"));
  window.webContents.on("did-fail-load", (_event, errorCode, description, _url, isMainFrame) => {
    if (isMainFrame && errorCode !== -3) showOfflinePage(window, `QueueSync merchant page failed to load (${errorCode}): ${description}`);
  });
  window.webContents.on("will-navigate", (event, rawUrl) => {
    if (!merchantUrl) { event.preventDefault(); return; }
    try {
      if (new URL(rawUrl).origin === new URL(merchantUrl).origin) return;
    } catch {}
    event.preventDefault();
    openExternalSafely(rawUrl);
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafely(url);
    return { action: "deny" };
  });

  if (merchantUrl) {
    void window.loadURL(merchantUrl).catch(error => showOfflinePage(window, `QueueSync merchant page failed to load: ${error.message}`));
  } else {
    showOfflinePage(window, "QueueSync desktop is missing its packaged merchant URL.");
  }
  return window;
}

function installApplicationMenu() {
  const template = [
    { label: "QueueSync", submenu: [{ role: "about" }, { type: "separator" }, { role: "quit" }] },
    { label: "Operations", submenu: [
      { label: "Refresh workspace", accelerator: "CmdOrCtrl+R", click: () => BrowserWindow.getFocusedWindow()?.webContents.reload() },
      { label: "Retry merchant connection", click: () => { const window = BrowserWindow.getFocusedWindow(); if (window && merchantUrl) void window.loadURL(merchantUrl); } },
      { label: "Open customer view", click: () => { if (merchantUrl) void BrowserWindow.getFocusedWindow()?.loadURL(new URL("/", merchantUrl).toString()); } },
    ] },
    { label: "View", submenu: [{ role: "reload" }, { role: "togglefullscreen" }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const hasSingleInstance = app.requestSingleInstanceLock();
if (!hasSingleInstance) {
  app.quit();
} else {
  app.on("second-instance", () => BrowserWindow.getAllWindows()[0]?.focus());
  app.whenReady().then(() => {
    installApplicationMenu();
    ipcMain.handle("queuesync:notify", (_event, payload) => {
      if (!Notification.isSupported() || !payload || typeof payload !== "object") return false;
      const title = typeof payload.title === "string" ? payload.title.trim().slice(0, 120) : "";
      const body = typeof payload.body === "string" ? payload.body.trim().slice(0, 500) : "";
      if (!title || !body) return false;
      new Notification({ title, body, silent: false }).show();
      return true;
    });
    ipcMain.handle("queuesync:notifications-supported", () => Notification.isSupported());
    ipcMain.handle("queuesync:retry", event => {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (!window || !merchantUrl) return false;
      void window.loadURL(merchantUrl);
      return true;
    });
    createWindow();
    app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
}

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
