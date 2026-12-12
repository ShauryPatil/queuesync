const { app, BrowserWindow, Menu, Notification, ipcMain, safeStorage, session, shell } = require("electron");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { validateRuntimeConfig } = require("./runtime-config.cjs");
const { cacheSnapshotMatchesAccount } = require("./cache-policy.cjs");
const { createNotificationDeduper } = require("./notification-dedup.cjs");

const developmentUrl = process.env.QUEUESYNC_WEB_URL || "http://localhost:3000/merchant";
const rendererPort = 41739;
const offlineCacheName = "merchant-cache.bin";
const settingsName = "desktop-settings.bin";
const maxCacheBytes = 8 * 1024 * 1024;
const offlinePageUrl = pathToFileURL(path.join(__dirname, "offline.html")).href;
const notificationDeduper = createNotificationDeduper(256);
let desktopNotificationsEnabled = true;
let cacheAccountId = null;
let merchantUrl = developmentUrl;
let apiBaseUrl = null;
let rendererServer = null;
let localRendererUrl = null;

try {
  if (app.isPackaged) {
    const config = validateRuntimeConfig(JSON.parse(fs.readFileSync(path.join(__dirname, "runtime-config.json"), "utf8")));
    merchantUrl = config.merchantUrl;
    apiBaseUrl = config.apiBaseUrl;
  }
} catch (error) {
  merchantUrl = null;
  console.error("QueueSync desktop configuration is missing or invalid:", error.message);
}

function isTrustedSender(event) {
  try {
    if (event.senderFrame !== event.sender.mainFrame) return false;
    const senderUrl = new URL(event.senderFrame.url);
    if (localRendererUrl && senderUrl.origin === new URL(localRendererUrl).origin) return true;
    if (!app.isPackaged && senderUrl.origin === new URL(developmentUrl).origin) return true;
    return senderUrl.href === offlinePageUrl;
  } catch {
    return false;
  }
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

function contentType(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  return ({
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ico": "image/x-icon",
  })[extension] || "application/octet-stream";
}

async function startLocalRenderer() {
  if (app.isPackaged && (!merchantUrl || !apiBaseUrl)) throw new Error("Desktop runtime configuration is invalid. Rebuild QueueSync with a valid QUEUESYNC_WEB_URL.");
  const publicDirectory = path.resolve(app.getAppPath(), "dist", "public");
  rendererServer = http.createServer((request, response) => {
    if (request.headers.host !== `127.0.0.1:${rendererPort}`) { response.writeHead(421).end(); return; }
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname); }
    catch { response.writeHead(400).end(); return; }
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      void proxyApiRequest(request, response);
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405).end();
      return;
    }
    const requestedPath = pathname === "/" || pathname === "/merchant" || pathname.startsWith("/merchant?")
      ? "index.html"
      : pathname.replace(/^\/+/, "");
    const filePath = path.resolve(publicDirectory, requestedPath);
    if (!filePath.startsWith(`${publicDirectory}${path.sep}`) && filePath !== path.join(publicDirectory, "index.html")) {
      response.writeHead(403).end();
      return;
    }
    fs.readFile(filePath, (error, content) => {
      if (error) {
        if (!path.extname(pathname)) {
          fs.readFile(path.join(publicDirectory, "index.html"), (indexError, index) => {
            if (indexError) { response.writeHead(503).end("Merchant workspace files are unavailable."); return; }
            response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
            response.end(index);
          });
          return;
        }
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, {
        "Content-Type": contentType(filePath),
        "Cache-Control": filePath.endsWith("index.html") ? "no-store" : "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(request.method === "HEAD" ? undefined : content);
    });
  });
  rendererServer.on("upgrade", proxySocketUpgrade);
  await new Promise((resolve, reject) => {
    rendererServer.once("error", reject);
    rendererServer.listen(rendererPort, "127.0.0.1", () => {
      rendererServer.off("error", reject);
      resolve();
    });
  });
  localRendererUrl = `http://127.0.0.1:${rendererPort}`;
}

async function proxyApiRequest(request, response) {
  if (!apiBaseUrl) { response.writeHead(503).end("QueueSync API is not configured."); return; }
  try {
    const localRequest = new URL(request.url, localRendererUrl);
    const target = new URL(`${localRequest.pathname}${localRequest.search}`, apiBaseUrl);
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) {
      if (["host", "origin", "referer", "connection", "content-length", "accept-encoding"].includes(name.toLowerCase())) continue;
      if (Array.isArray(value)) headers.set(name, value.join(", "));
      else if (typeof value === "string") headers.set(name, value);
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      ...(body && request.method !== "GET" && request.method !== "HEAD" ? { body, duplex: "half" } : {}),
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });
    const responseHeaders = {};
    upstream.headers.forEach((value, name) => {
      if (["set-cookie", "content-length", "content-encoding", "transfer-encoding", "connection"].includes(name.toLowerCase())) return;
      responseHeaders[name] = value;
    });
    const cookies = upstream.headers.getSetCookie?.();
    if (cookies?.length) responseHeaders["set-cookie"] = cookies;
    const responseBody = request.method === "HEAD" || upstream.status === 204 || upstream.status === 304
      ? undefined
      : Buffer.from(await upstream.arrayBuffer());
    response.writeHead(upstream.status, responseHeaders);
    response.end(responseBody);
  } catch (error) {
    if (!response.headersSent) response.writeHead(502, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    response.end(JSON.stringify({ error: "QueueSync is offline. The merchant workspace is read-only until the connection returns." }));
  }
}

function proxySocketUpgrade(request, clientSocket, clientHead) {
  if (!apiBaseUrl || !request.url?.startsWith("/api/socket.io")) { clientSocket.destroy(); return; }
  const localRequest = new URL(request.url, localRendererUrl);
  const target = new URL(`${localRequest.pathname}${localRequest.search}`, apiBaseUrl);
  const transport = target.protocol === "https:" ? https : http;
  const headers = { ...request.headers, host: target.host };
  delete headers.origin;
  delete headers.referer;
  const upstreamRequest = transport.request({
    hostname: target.hostname,
    port: target.port || (target.protocol === "https:" ? 443 : 80),
    path: `${target.pathname}${target.search}`,
    method: request.method,
    headers,
  });
  upstreamRequest.on("upgrade", (upstreamResponse, upstreamSocket, upstreamHead) => {
    let handshake = `HTTP/1.1 ${upstreamResponse.statusCode} ${upstreamResponse.statusMessage}\r\n`;
    for (const [name, value] of Object.entries(upstreamResponse.headers)) {
      if (Array.isArray(value)) for (const item of value) handshake += `${name}: ${item}\r\n`;
      else if (value !== undefined) handshake += `${name}: ${value}\r\n`;
    }
    clientSocket.write(`${handshake}\r\n`);
    if (upstreamHead.length) clientSocket.write(upstreamHead);
    if (clientHead.length) upstreamSocket.write(clientHead);
    upstreamSocket.pipe(clientSocket);
    clientSocket.pipe(upstreamSocket);
    clientSocket.on("error", () => upstreamSocket.destroy());
    upstreamSocket.on("error", () => clientSocket.destroy());
  });
  upstreamRequest.on("response", upstreamResponse => {
    let header = `HTTP/1.1 ${upstreamResponse.statusCode} ${upstreamResponse.statusMessage}\r\n`;
    for (const [name, value] of Object.entries(upstreamResponse.headers)) {
      if (Array.isArray(value)) for (const item of value) header += `${name}: ${item}\r\n`;
      else if (value !== undefined) header += `${name}: ${value}\r\n`;
    }
    clientSocket.write(`${header}\r\n`);
    upstreamResponse.pipe(clientSocket);
  });
  upstreamRequest.on("error", () => clientSocket.destroy());
  clientSocket.on("error", () => upstreamRequest.destroy());
  upstreamRequest.end();
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: "#171029",
    icon: path.join(__dirname, "assets", "queuesync.png"),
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
    try {
      if (localRendererUrl && new URL(rawUrl).origin === new URL(localRendererUrl).origin) return;
      if (!app.isPackaged && new URL(rawUrl).origin === new URL(developmentUrl).origin) return;
    } catch {}
    event.preventDefault();
    openExternalSafely(rawUrl);
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafely(url);
    return { action: "deny" };
  });

  const startUrl = app.isPackaged ? `${localRendererUrl}/merchant` : developmentUrl;
  void window.loadURL(startUrl).catch(error => showOfflinePage(window, `QueueSync merchant page failed to load: ${error.message}`));
  return window;
}

function installApplicationMenu() {
  const retry = () => {
    const window = BrowserWindow.getFocusedWindow();
    const target = app.isPackaged ? `${localRendererUrl}/merchant` : merchantUrl;
    if (window && target) void window.loadURL(target);
  };
  const template = [
    { label: "QueueSync", submenu: [{ role: "about" }, { type: "separator" }, { role: "quit" }] },
    { label: "Operations", submenu: [
      { label: "Refresh workspace", accelerator: "CmdOrCtrl+R", click: () => BrowserWindow.getFocusedWindow()?.webContents.reload() },
      { label: "Retry merchant connection", click: retry },
      { label: "Open customer view", click: () => {
        try { if (merchantUrl) openExternalSafely(new URL("/explore", merchantUrl).toString()); }
        catch { /* Invalid runtime configuration is handled by the packaged startup path. */ }
      } },
    ] },
    { label: "View", submenu: [{ role: "reload" }, { role: "togglefullscreen" }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function loadDesktopSettings() {
  if (!safeStorage.isEncryptionAvailable()) { desktopNotificationsEnabled = true; return; }
  try {
    const settings = JSON.parse(safeStorage.decryptString(fs.readFileSync(path.join(app.getPath("userData"), settingsName))));
    desktopNotificationsEnabled = settings.desktopNotifications !== false;
  } catch { desktopNotificationsEnabled = true; }
}

function registerIpcHandlers() {
  ipcMain.handle("queuesync:notify", (event, payload) => {
    if (!isTrustedSender(event) || !desktopNotificationsEnabled || !Notification.isSupported() || !payload || typeof payload !== "object") return false;
    const eventId = typeof payload.eventId === "string" ? payload.eventId.trim().slice(0, 36) : "";
    if (!cacheAccountId || !/^[A-Za-z0-9_-]{1,36}$/.test(eventId) || !notificationDeduper.markSeen(cacheAccountId, eventId)) return false;
    const title = typeof payload.title === "string" ? payload.title.trim().slice(0, 120) : "";
    const body = typeof payload.body === "string" ? payload.body.trim().slice(0, 500) : "";
    if (!title || !body) return false;
    new Notification({ title, body, silent: false }).show();
    return true;
  });
  ipcMain.handle("queuesync:notifications-supported", event => isTrustedSender(event) && Notification.isSupported());
  ipcMain.handle("queuesync:session-clear", async event => {
    if (!isTrustedSender(event) || !localRendererUrl) return false;
    try {
      const cookies = await session.defaultSession.cookies.get({ url: localRendererUrl });
      await Promise.all(cookies.map(cookie => session.defaultSession.cookies.remove(localRendererUrl, cookie.name)));
      return true;
    } catch { return false; }
  });
  ipcMain.handle("queuesync:cache-account", (event, userId) => {
    if (!isTrustedSender(event) || (userId !== null && (typeof userId !== "string" || !/^supabase:[0-9a-f-]{36}$/i.test(userId)))) return false;
    try {
      const cachePath = path.join(app.getPath("userData"), offlineCacheName);
      notificationDeduper.setAccount(userId);
      if (userId === null || (cacheAccountId !== null && cacheAccountId !== userId)) fs.rmSync(cachePath, { force: true });
      else if (userId !== null && cacheAccountId === null && fs.existsSync(cachePath)) {
        const cached = JSON.parse(safeStorage.decryptString(fs.readFileSync(cachePath)));
        if (cached?.userId !== userId) fs.rmSync(cachePath, { force: true });
      }
      cacheAccountId = userId;
      return true;
    } catch { cacheAccountId = userId; return false; }
  });
  ipcMain.handle("queuesync:settings-read", event => {
    if (!isTrustedSender(event)) return { desktopNotifications: true };
    loadDesktopSettings();
    return { desktopNotifications: desktopNotificationsEnabled };
  });
  ipcMain.handle("queuesync:settings-write", (event, settings) => {
    if (!isTrustedSender(event) || !settings || typeof settings !== "object" || typeof settings.desktopNotifications !== "boolean") return false;
    desktopNotificationsEnabled = settings.desktopNotifications;
    if (!safeStorage.isEncryptionAvailable()) return false;
    try { fs.writeFileSync(path.join(app.getPath("userData"), settingsName), safeStorage.encryptString(JSON.stringify({ desktopNotifications: settings.desktopNotifications })), { mode: 0o600 }); desktopNotificationsEnabled = settings.desktopNotifications; return true; }
    catch { return false; }
  });
  ipcMain.handle("queuesync:retry", event => {
    if (!isTrustedSender(event)) return false;
    const window = BrowserWindow.fromWebContents(event.sender);
    const target = app.isPackaged ? `${localRendererUrl}/merchant` : merchantUrl;
    if (!window || !target) return false;
    void window.loadURL(target);
    return true;
  });
  ipcMain.handle("queuesync:cache-read", event => {
    if (!isTrustedSender(event) || !cacheAccountId || !safeStorage.isEncryptionAvailable()) return null;
    try {
      const cachePath = path.join(app.getPath("userData"), offlineCacheName);
      const encrypted = fs.readFileSync(cachePath);
      const decrypted = safeStorage.decryptString(encrypted);
      return cacheSnapshotMatchesAccount(decrypted, cacheAccountId, maxCacheBytes) ? decrypted : null;
    } catch {
      return null;
    }
  });
  ipcMain.handle("queuesync:cache-write", (event, snapshot) => {
    if (!isTrustedSender(event) || !safeStorage.isEncryptionAvailable() || typeof snapshot !== "string") return false;
    if (Buffer.byteLength(snapshot, "utf8") > maxCacheBytes) return false;
    try {
      if (!cacheAccountId || !cacheSnapshotMatchesAccount(snapshot, cacheAccountId, maxCacheBytes)) return false;
      const cachePath = path.join(app.getPath("userData"), offlineCacheName);
      fs.writeFileSync(cachePath, safeStorage.encryptString(snapshot), { mode: 0o600 });
      return true;
    } catch {
      return false;
    }
  });
  ipcMain.handle("queuesync:cache-clear", event => {
    if (!isTrustedSender(event)) return false;
    try { fs.rmSync(path.join(app.getPath("userData"), offlineCacheName), { force: true }); return true; }
    catch { return false; }
  });
}

const hasSingleInstance = app.requestSingleInstanceLock();
if (!hasSingleInstance) {
  app.quit();
} else {
  app.on("second-instance", () => BrowserWindow.getAllWindows()[0]?.focus());
  app.whenReady().then(async () => {
    if (process.platform === "win32") app.setAppUserModelId("com.queuesync.merchant");
    installApplicationMenu();
    registerIpcHandlers();
    loadDesktopSettings();
    if (app.isPackaged) {
      try { await startLocalRenderer(); }
      catch (error) { console.error("Could not start the local merchant workspace:", error.message); }
    }
    createWindow();
    app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
}

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("before-quit", () => rendererServer?.close());
