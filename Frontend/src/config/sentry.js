import * as Sentry from "@sentry/react";

const NOISE_PATTERNS = [
  /ResizeObserver loop/i,
  /NotAllowedError/i,
  /Permission denied/i,
  /Permission dismissed/i,
  /camera.*(denied|permission)/i,
];

export function stripUrlQuery(url) {
  if (typeof url !== "string" || url.length === 0) return url;
  const hashIndex = url.indexOf("#");
  const withoutHash = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const queryIndex = withoutHash.indexOf("?");
  return queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
}

export function deriveSentryIngestOrigin(dsn) {
  if (typeof dsn !== "string" || !dsn.trim()) return null;
  try {
    const parsed = new URL(dsn.trim());
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

export function isKnownNoiseError(event, hint) {
  const candidates = [];

  const original = hint?.originalException;
  if (typeof original === "string") {
    candidates.push(original);
  } else if (original && typeof original === "object") {
    if (original.name) candidates.push(String(original.name));
    if (original.message) candidates.push(String(original.message));
  }

  if (event?.message) candidates.push(String(event.message));

  if (Array.isArray(event?.exception?.values)) {
    for (const ex of event.exception.values) {
      if (ex?.type) candidates.push(String(ex.type));
      if (ex?.value) candidates.push(String(ex.value));
    }
  }

  return candidates.some((text) =>
    NOISE_PATTERNS.some((pattern) => pattern.test(text))
  );
}

export function scrubFrontendSentryEvent(event, hint) {
  if (!event || typeof event !== "object") return event;
  if (isKnownNoiseError(event, hint)) return null;

  const scrubbed = { ...event };

  if (scrubbed.request && typeof scrubbed.request === "object") {
    const reqCopy = { ...scrubbed.request };
    if (typeof reqCopy.url === "string") {
      reqCopy.url = stripUrlQuery(reqCopy.url);
    }
    delete reqCopy.cookies;
    delete reqCopy.data;
    scrubbed.request = reqCopy;
  }

  if (Array.isArray(scrubbed.breadcrumbs)) {
    scrubbed.breadcrumbs = scrubbed.breadcrumbs.map((crumb) => {
      if (!crumb || typeof crumb !== "object" || !crumb.data) return crumb;
      const dataCopy = { ...crumb.data };
      if (typeof dataCopy.url === "string") {
        dataCopy.url = stripUrlQuery(dataCopy.url);
      }
      if (typeof dataCopy.from === "string") {
        dataCopy.from = stripUrlQuery(dataCopy.from);
      }
      if (typeof dataCopy.to === "string") {
        dataCopy.to = stripUrlQuery(dataCopy.to);
      }
      return { ...crumb, data: dataCopy };
    });
  }

  return scrubbed;
}

export function initFrontendSentry(env = import.meta.env, sentryLib = Sentry) {
  const dsn = String(env?.VITE_SENTRY_DSN || "").trim();
  if (!dsn) {
    return false;
  }

  sentryLib.init({
    dsn,
    environment: env?.MODE || "production",
    integrations: [sentryLib.browserTracingIntegration()],
    tracesSampleRate: 0.1,
    sendDefaultPii: false,
    beforeSend: (event, hint) => scrubFrontendSentryEvent(event, hint),
  });

  return true;
}
