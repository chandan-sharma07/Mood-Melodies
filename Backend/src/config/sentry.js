const Sentry = require("@sentry/node");

function scrubBackendSentryEvent(event) {
  if (!event || typeof event !== "object") return event;

  const scrubbed = { ...event };

  if (scrubbed.request && typeof scrubbed.request === "object") {
    const reqCopy = { ...scrubbed.request };
    delete reqCopy.data;
    delete reqCopy.cookies;
    delete reqCopy.headers;
    scrubbed.request = reqCopy;
  }

  if (scrubbed.user && typeof scrubbed.user === "object") {
    const userCopy = { ...scrubbed.user };
    delete userCopy.email;
    delete userCopy.username;
    delete userCopy.ip_address;
    scrubbed.user = userCopy;
  }

  return scrubbed;
}

function initBackendSentry(env = process.env, sentryLib = Sentry) {
  const dsn = String(env?.SENTRY_DSN || "").trim();
  if (!dsn) {
    return false;
  }

  sentryLib.init({
    dsn,
    environment: env?.NODE_ENV || "development",
    sendDefaultPii: false,
    beforeSend: (event) => scrubBackendSentryEvent(event),
  });

  return true;
}

module.exports = {
  Sentry,
  scrubBackendSentryEvent,
  initBackendSentry,
};
