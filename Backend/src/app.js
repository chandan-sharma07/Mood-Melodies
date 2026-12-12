const crypto = require("crypto");
const express = require("express");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const helmet = require("helmet");
const mongoose = require("mongoose");
const { isOriginAllowed, corsOptions } = require("./config/cors");
const { restLimiter } = require("./middlewares/rateLimiters");
const { Sentry } = require("./config/sentry");
const logger = require("./utils/logger");

function createReadyHandler(getConnection = () => mongoose.connection) {
  return async (req, res) => {
    try {
      const conn = getConnection();
      if (!conn || conn.readyState !== 1 || !conn.db) {
        return res.status(503).json({ message: "Database is not ready" });
      }
      await conn.db.admin().ping();
      return res.status(200).json({ status: "ok" });
    } catch (err) {
      logger.error("Readiness check failed", { requestId: req.id, error: err });
      return res.status(503).json({ message: "Database is not ready" });
    }
  };
}

function createGlobalErrorHandler(log = logger) {
  return (err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }

    if (
      err?.type === "entity.parse.failed" ||
      (err instanceof SyntaxError && err.status === 400 && "body" in err)
    ) {
      return res.status(400).json({ message: "Invalid JSON body" });
    }

    if (
      err?.type === "entity.too.large" ||
      err?.status === 413 ||
      err?.statusCode === 413
    ) {
      return res.status(413).json({ message: "Request body too large" });
    }

    log.error("Unhandled request error", {
      requestId: req.id,
      method: req.method,
      path: req.originalUrl,
      error: err,
    });

    return res.status(500).json({ message: "Something went wrong" });
  };
}

function createApp({ getConnection = () => mongoose.connection } = {}) {
  const app = express();

  app.set("trust proxy", 2);

  app.use((req, res, next) => {
    const incoming =
      typeof req.headers["x-request-id"] === "string"
        ? req.headers["x-request-id"].trim().slice(0, 128)
        : "";
    const id =
      incoming && /^[a-zA-Z0-9._-]+$/.test(incoming)
        ? incoming
        : crypto.randomUUID();
    req.id = id;
    res.setHeader("X-Request-Id", id);
    next();
  });

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );
  app.use(express.json({ limit: "10kb" }));
  app.use(express.text({ limit: "10kb", type: ["text/plain"] }));
  app.use(cookieParser());

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin)) {
      return res.status(403).json({ message: "Origin not allowed" });
    }
    return next();
  });

  app.use(cors(corsOptions));

  // Probes skip auth and rate limiting
  app.get("/health", (_req, res) => res.status(200).json({ status: "ok" }));
  app.get("/ready", createReadyHandler(getConnection));

  // General API rate limiter (300 requests / 15 min)
  app.use(restLimiter);

  // Routes
  const authRoutes = require("./routes/auth.routes");
  const songRoutes = require("./routes/song.routes");
  const eventRoutes = require("./routes/event.routes");
  const analyticsRoutes = require("./routes/analytics.routes");

  app.use("/api/auth", authRoutes);
  app.use("/api/songs", songRoutes);
  app.use("/api/events", eventRoutes);
  app.use("/api/analytics", analyticsRoutes);

  // JSON 404 handler
  app.use((_req, res) => {
    res.status(404).json({ message: "Route not found" });
  });

  // Sentry Express error handler (must sit before our global error handler)
  if (process.env.SENTRY_DSN) {
    Sentry.setupExpressErrorHandler(app);
  }

  // Global error handler
  app.use(createGlobalErrorHandler());

  return app;
}

const app = createApp();
app.createApp = createApp;
app.createReadyHandler = createReadyHandler;
app.createGlobalErrorHandler = createGlobalErrorHandler;

module.exports = app;
