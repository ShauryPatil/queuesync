const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { writeRuntimeConfig } = require("./runtime-config.cjs");
const localRendererOrigin = "http://127.0.0.1:41739";
try { writeRuntimeConfig(__dirname, process.env.QUEUESYNC_WEB_URL); }
catch (error) { console.error(error.message); process.exit(1); }

const viteCli = path.join(__dirname, "..", "node_modules", "vite", "bin", "vite.js");
const result = spawnSync(process.execPath, [viteCli, "build"], {
  cwd: path.join(__dirname, ".."),
  stdio: "inherit",
  env: { ...process.env, VITE_API_BASE_URL: localRendererOrigin, VITE_DESKTOP_BUILD: "true" },
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
console.log("Built the local merchant workspace renderer for offline startup.");
