const fs = require("node:fs");
const path = require("node:path");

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

const outputPath = path.join(__dirname, "runtime-config.json");
fs.writeFileSync(outputPath, `${JSON.stringify({ merchantUrl: merchantUrl.toString() }, null, 2)}\n`, { mode: 0o600 });
console.log("Wrote the public merchant URL into the packaged desktop configuration.");
