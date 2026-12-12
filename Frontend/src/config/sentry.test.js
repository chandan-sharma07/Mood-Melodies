import { describe, it, expect } from "vitest";
import {
  stripUrlQuery,
  deriveSentryIngestOrigin,
  isKnownNoiseError,
  scrubFrontendSentryEvent,
  initFrontendSentry,
} from "./sentry.js";

describe("Frontend Sentry scrubber and initialization", () => {
  it("stripUrlQuery strips query strings and hashes from absolute and relative URLs", () => {
    expect(stripUrlQuery("https://app.example.com/history?from=2026-01-01&token=abc#top")).toBe(
      "https://app.example.com/history"
    );
    expect(stripUrlQuery("/api/events/history?page=2")).toBe("/api/events/history");
    expect(stripUrlQuery("/login")).toBe("/login");
  });

  it("deriveSentryIngestOrigin extracts origin from DSN", () => {
    expect(deriveSentryIngestOrigin("https://abc123@o456.ingest.us.sentry.io/789")).toBe(
      "https://o456.ingest.us.sentry.io"
    );
    expect(deriveSentryIngestOrigin("")).toBeNull();
    expect(deriveSentryIngestOrigin("not-a-url")).toBeNull();
  });

  it("drops ResizeObserver loop and camera permission denied noise", () => {
    expect(
      isKnownNoiseError(
        { message: "ResizeObserver loop completed with undelivered notifications." },
        {}
      )
    ).toBe(true);
    expect(
      isKnownNoiseError(
        { exception: { values: [{ type: "NotAllowedError", value: "Permission denied" }] } },
        {}
      )
    ).toBe(true);
    expect(
      scrubFrontendSentryEvent(
        { message: "Unhandled rejection" },
        { originalException: Object.assign(new Error("Permission denied"), { name: "NotAllowedError" }) }
      )
    ).toBeNull();
  });

  it("scrubFrontendSentryEvent strips URL query strings from request and breadcrumbs", () => {
    const cleaned = scrubFrontendSentryEvent({
      message: "Real bug",
      request: {
        url: "https://moodmelodies.vercel.app/history?from=2026-01-01&secret=1",
        cookies: { token: "abc" },
        data: { body: "x" },
      },
      breadcrumbs: [
        {
          category: "navigation",
          data: {
            from: "/login?next=/insights",
            to: "/insights?range=30d",
            url: "https://moodmelodies.vercel.app/insights?range=30d",
          },
        },
      ],
    });

    expect(cleaned.request.url).toBe("https://moodmelodies.vercel.app/history");
    expect("cookies" in cleaned.request).toBe(false);
    expect("data" in cleaned.request).toBe(false);
    expect(cleaned.breadcrumbs[0].data.from).toBe("/login");
    expect(cleaned.breadcrumbs[0].data.to).toBe("/insights");
    expect(cleaned.breadcrumbs[0].data.url).toBe("https://moodmelodies.vercel.app/insights");
  });

  it("initFrontendSentry initializes only when VITE_SENTRY_DSN is set without session replay", () => {
    const initCalls = [];
    const fakeSentry = {
      browserTracingIntegration: () => ({ name: "BrowserTracing" }),
      init: (opts) => initCalls.push(opts),
    };

    expect(initFrontendSentry({}, fakeSentry)).toBe(false);
    expect(initCalls.length).toBe(0);

    expect(
      initFrontendSentry(
        { VITE_SENTRY_DSN: "https://abc@o1.ingest.us.sentry.io/2", MODE: "production" },
        fakeSentry
      )
    ).toBe(true);
    expect(initCalls.length).toBe(1);
    expect(initCalls[0].tracesSampleRate).toBe(0.1);
    expect(initCalls[0].sendDefaultPii).toBe(false);
    expect(initCalls[0].integrations).toEqual([{ name: "BrowserTracing" }]);
    expect("replaysSessionSampleRate" in initCalls[0]).toBe(false);
    expect("replaysOnErrorSampleRate" in initCalls[0]).toBe(false);
  });
});
