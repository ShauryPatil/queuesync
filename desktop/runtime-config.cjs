const fs = require("node:fs");
const path = require("node:path");

function createRuntimeConfig(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) throw new Error("Set QUEUESYNC_WEB_URL to the QueueSync /merchant URL.");
  let merchantUrl;
  try { merchantUrl = new URL(rawUrl); } catch { throw new Error("QUEUESYNC_WEB_URL must be a valid absolute URL."); }
  const local = ["localhost", "127.0.0.1"].includes(merchantUrl.hostname);
  if (merchantUrl.protocol !== "https:" && !(local && merchantUrl.protocol === "http:")) throw new Error("The packaged merchant URL must use HTTPS (HTTP is allowed only for localhost testing).");
  if (merchantUrl.username || merchantUrl.password || merchantUrl.search || merchantUrl.hash || merchantUrl.pathname.replace(/\/+$/, "") !== "/merchant") throw new Error("QUEUESYNC_WEB_URL must point to /merchant and contain no credentials, query, or fragment.");
  const apiBaseUrl = merchantUrl.origin;
  return { merchantUrl: merchantUrl.toString(), apiBaseUrl };
}

function validateRuntimeConfig(config) {
  if (!config || typeof config !== "object") throw new Error("Desktop runtime configuration is missing.");
  const parsed = createRuntimeConfig(config.merchantUrl);
  let apiUrl;
  try { apiUrl = new URL(config.apiBaseUrl); } catch { throw new Error("Desktop runtime configuration has an invalid apiBaseUrl."); }
  if (apiUrl.origin !== parsed.apiBaseUrl || apiUrl.pathname !== "/" || apiUrl.search || apiUrl.hash || apiUrl.username || apiUrl.password) throw new Error("Desktop API URL must match the configured merchant origin.");
  return parsed;
}

function writeRuntimeConfig(directory, rawUrl) {
  const config = createRuntimeConfig(rawUrl);
  fs.writeFileSync(path.join(directory, "runtime-config.json"), `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  return config;
}

module.exports = { createRuntimeConfig, validateRuntimeConfig, writeRuntimeConfig };
