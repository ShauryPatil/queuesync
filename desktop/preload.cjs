const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("QueueSyncDesktop", {
  notify: (title, body) => ipcRenderer.invoke("queuesync:notify", { title, body }),
  notificationsSupported: () => ipcRenderer.invoke("queuesync:notifications-supported"),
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
