const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  scrubBackendSentryEvent,
  initBackendSentry,
} = require("../src/config/sentry");

describe("Backend Sentry scrubber and initialization", () => {
  it("scrubBackendSentryEvent removes request body, cookies, headers, and PII", () => {
    const rawEvent = {
      message: "Boom",
      request: {
        method: "POST",
        url: "https://api.example.com/api/auth/login",
        data: { email: "user@example.com", password: "secret" },
        cookies: { token: "jwt-secret" },
        headers: { authorization: "Bearer jwt-secret", cookie: "token=jwt-secret" },
      },
      user: {
        id: "u1",
        email: "user@example.com",
        username: "alice",
        ip_address: "203.0.113.10",
      },
      tags: { route: "/api/auth/login" },
    };

    const scrubbed = scrubBackendSentryEvent(rawEvent);

    assert.equal(scrubbed.request.method, "POST");
    assert.equal(scrubbed.request.url, "https://api.example.com/api/auth/login");
    assert.equal("data" in scrubbed.request, false);
    assert.equal("cookies" in scrubbed.request, false);
    assert.equal("headers" in scrubbed.request, false);
    assert.equal("email" in scrubbed.user, false);
    assert.equal("username" in scrubbed.user, false);
    assert.equal("ip_address" in scrubbed.user, false);
    assert.equal(scrubbed.user.id, "u1");
    assert.deepEqual(scrubbed.tags, { route: "/api/auth/login" });

    // Does not mutate caller's original object
    assert.ok(rawEvent.request.data);
    assert.ok(rawEvent.request.cookies);
    assert.ok(rawEvent.request.headers);
  });

  it("initBackendSentry initializes only when SENTRY_DSN is set and sets sendDefaultPii: false", () => {
    let calls = [];
    const fakeSentry = {
      init(opts) {
        calls.push(opts);
      },
    };

    assert.equal(initBackendSentry({}, fakeSentry), false);
    assert.equal(initBackendSentry({ SENTRY_DSN: "   " }, fakeSentry), false);
    assert.equal(calls.length, 0);

    assert.equal(
      initBackendSentry(
        { SENTRY_DSN: "https://key@o1.ingest.us.sentry.io/123", NODE_ENV: "production" },
        fakeSentry
      ),
      true
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].sendDefaultPii, false);
    assert.equal(typeof calls[0].beforeSend, "function");

    const scrubbed = calls[0].beforeSend({
      request: { data: { secret: 1 }, cookies: { a: 1 }, headers: { b: 1 } },
    });
    assert.equal("data" in scrubbed.request, false);
    assert.equal("cookies" in scrubbed.request, false);
    assert.equal("headers" in scrubbed.request, false);
  });
});
