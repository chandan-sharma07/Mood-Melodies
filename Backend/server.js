require("dotenv").config({ quiet: true });

const mongoose = require("mongoose");
const { assertEnv } = require("./src/config/env");
const { initBackendSentry } = require("./src/config/sentry");
const logger = require("./src/utils/logger");

assertEnv();
initBackendSentry();

const app = require("./src/app");
const connectDB = require("./src/config/database");

connectDB();

const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, () => {
  logger.info("Server is running", { port: PORT });
});

let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info("Shutdown signal received", { signal });

  const forceTimer = setTimeout(() => {
    logger.error("Forced shutdown after timeout", { timeoutMs: 10000 });
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  server.close(async (serverErr) => {
    if (serverErr) {
      logger.error("Error closing HTTP server", { error: serverErr });
    }
    try {
      await mongoose.disconnect();
      logger.info("MongoDB disconnected");
      clearTimeout(forceTimer);
      process.exit(serverErr ? 1 : 0);
    } catch (dbErr) {
      logger.error("Error disconnecting MongoDB", { error: dbErr });
      clearTimeout(forceTimer);
      process.exit(1);
    }
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

module.exports = app;
