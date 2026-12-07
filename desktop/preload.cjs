const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("QueueSyncDesktop", {
  notify: (eventId, title, body) => ipcRenderer.invoke("queuesync:notify", { eventId, title, body }),
  notificationsSupported: () => ipcRenderer.invoke("queuesync:notifications-supported"),
  clearSession: () => ipcRenderer.invoke("queuesync:session-clear"),
  readSettings: () => ipcRenderer.invoke("queuesync:settings-read"),
  writeSettings: settings => ipcRenderer.invoke("queuesync:settings-write", settings),
  setCacheAccount: userId => ipcRenderer.invoke("queuesync:cache-account", userId),
  retry: () => ipcRenderer.invoke("queuesync:retry"),
  readOfflineCache: () => ipcRenderer.invoke("queuesync:cache-read"),
  writeOfflineCache: snapshot => ipcRenderer.invoke("queuesync:cache-write", snapshot),
  clearOfflineCache: () => ipcRenderer.invoke("queuesync:cache-clear"),
  isDesktop: true,
  workspace: "merchant-operations",
});

window.addEventListener("DOMContentLoaded", () => {
  document.documentElement.dataset.queuesyncDesktop = "merchant-operations";
});
