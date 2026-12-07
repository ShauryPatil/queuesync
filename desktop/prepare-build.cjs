const { writeRuntimeConfig } = require("./runtime-config.cjs");
try {
  writeRuntimeConfig(__dirname, process.env.QUEUESYNC_WEB_URL);
  console.log("Wrote validated merchant and API URLs into desktop runtime configuration.");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
