const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const suppliedUrl = process.env.QUEUESYNC_WEB_URL;
if (!suppliedUrl) {
  console.error("Set QUEUESYNC_WEB_URL to the deployed QueueSync merchant URL before packaging.");
  process.exit(1);
}

let merchantUrl;
try {
  merchantUrl = new URL(suppliedUrl);
} catch {
  console.error("QUEUESYNC_WEB_URL must be a valid absolute URL.");
  process.exit(1);
}

const localHost = ["localhost", "127.0.0.1"].includes(merchantUrl.hostname);
if (merchantUrl.protocol !== "https:" && !(localHost && merchantUrl.protocol === "http:")) {
  console.error("Packaged desktop builds require HTTPS (HTTP is allowed only for localhost testing).");
  process.exit(1);
}
if (merchantUrl.username || merchantUrl.password || merchantUrl.search || merchantUrl.hash) {
  console.error("QUEUESYNC_WEB_URL must not contain credentials, query parameters, or a fragment.");
  process.exit(1);
}
if (merchantUrl.pathname.replace(/\/+$/, "") !== "/merchant") {
  console.error("QUEUESYNC_WEB_URL must point to the /merchant route.");
  process.exit(1);
}

const apiBaseUrl = merchantUrl.origin;
const localRendererOrigin = "http://127.0.0.1:41739";
const configPath = path.join(__dirname, "runtime-config.json");
fs.writeFileSync(configPath, `${JSON.stringify({ merchantUrl: merchantUrl.toString(), apiBaseUrl }, null, 2)}\n`, { mode: 0o600 });

const viteCli = path.join(__dirname, "..", "node_modules", "vite", "bin", "vite.js");
const result = spawnSync(process.execPath, [viteCli, "build"], {
  cwd: path.join(__dirname, ".."),
  stdio: "inherit",
  env: { ...process.env, VITE_API_BASE_URL: localRendererOrigin, VITE_DESKTOP_BUILD: "true" },
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
console.log("Built the local merchant workspace renderer for offline startup.");
