const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const { validateEnv, assertEnv } = require("../src/config/env");
const { redactValue, formatLogEntry, REDACTED } = require("../src/utils/logger");
const { createApp, createReadyHandler, createGlobalErrorHandler } = require("../src/app");

async function withServer(appInstance, fn) {
  const server = http.createServer(appInstance);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

describe("Environment validation (env.js)", () => {
  const validSecret = "a".repeat(32);

  it("passes with valid required env vars and warns on optional ones", () => {
    const res = validateEnv({
      NODE_ENV: "development",
      MONGO_URI: "mongodb://127.0.0.1:27017/moodmelodies",
      JWT_SECRET: validSecret,
    });
    assert.equal(res.ok, true);
    assert.equal(res.warnings.length, 2);
  });

  it("rejects missing or short JWT_SECRET without exposing secret values", () => {
    const shortSecret = "too-short-secret-value";
    const missingRes = validateEnv({
      NODE_ENV: "development",
      MONGO_URI: "mongodb://127.0.0.1:27017/moodmelodies",
    });
    assert.equal(missingRes.ok, false);
    assert.ok(missingRes.errors.some((e) => e.variable === "JWT_SECRET"));

    const shortRes = validateEnv({
      NODE_ENV: "development",
      MONGO_URI: "mongodb://127.0.0.1:27017/moodmelodies",
      JWT_SECRET: shortSecret,
    });
    assert.equal(shortRes.ok, false);
    assert.ok(shortRes.errors.some((e) => e.variable === "JWT_SECRET"));
    assert.equal(JSON.stringify(shortRes).includes(shortSecret), false);
  });

  it("requires CLIENT_URL in production and calls exit(1) via assertEnv on failure", () => {
    const prodRes = validateEnv({
      NODE_ENV: "production",
      MONGO_URI: "mongodb://127.0.0.1:27017/moodmelodies",
      JWT_SECRET: validSecret,
    });
    assert.equal(prodRes.ok, false);
    assert.ok(prodRes.errors.some((e) => e.variable === "CLIENT_URL"));

    const logs = [];
    let exitCode = null;
    assertEnv(
      { NODE_ENV: "production", JWT_SECRET: "short" },
      {
        log: {
          warn: (msg, meta) => logs.push({ level: "warn", msg, meta }),
          error: (msg, meta) => logs.push({ level: "error", msg, meta }),
        },
        exit: (code) => {
          exitCode = code;
        },
      }
    );
    assert.equal(exitCode, 1);
    const errorLog = logs.find((l) => l.level === "error");
    assert.ok(errorLog);
    assert.equal(JSON.stringify(errorLog).includes("short"), false);
  });
});

describe("Structured logger redaction", () => {
  it("redacts password, token, cookie, and authorization keys recursively", () => {
    const redacted = redactValue({
      username: "alice",
      password: "secretPassword",
      nested: {
        token: "jwt-123",
        refreshToken: "rt-456",
        headers: {
          cookie: "token=abc",
          Authorization: "Bearer xyz",
        },
      },
      items: [{ passwordHash: "h1" }],
    });

    assert.equal(redacted.username, "alice");
    assert.equal(redacted.password, REDACTED);
    assert.equal(redacted.nested.token, REDACTED);
    assert.equal(redacted.nested.refreshToken, REDACTED);
    assert.equal(redacted.nested.headers.cookie, REDACTED);
    assert.equal(redacted.nested.headers.Authorization, REDACTED);
    assert.equal(redacted.items[0].passwordHash, REDACTED);

    const json = formatLogEntry("info", "test log", { token: "secret", ok: true });
    const parsed = JSON.parse(json);
    assert.equal(parsed.token, REDACTED);
    assert.equal(parsed.ok, true);
  });
});

describe("Health, readiness, 404, request-id, and global error handler", () => {
  it("/health returns 200 and /ready returns 503 when Mongo is disconnected, 200 when connected", async () => {
    let connState = { readyState: 0, db: null };
    const testApp = createApp({ getConnection: () => connState });

    await withServer(testApp, async (baseUrl) => {
      const h = await fetch(`${baseUrl}/health`);
      assert.equal(h.status, 200);
      assert.deepEqual(await h.json(), { status: "ok" });
      assert.ok(h.headers.get("x-request-id"));

      const rDown = await fetch(`${baseUrl}/ready`);
      assert.equal(rDown.status, 503);
      const rDownBody = await rDown.json();
      assert.equal(typeof rDownBody.message, "string");

      connState = {
        readyState: 1,
        db: { admin: () => ({ ping: async () => ({ ok: 1 }) }) },
      };
      const rUp = await fetch(`${baseUrl}/ready`);
      assert.equal(rUp.status, 200);
      assert.deepEqual(await rUp.json(), { status: "ok" });
    });
  });

  it("returns 400 on malformed JSON, 413 on oversized body, 404 on unknown route, and 500 with request id on unexpected errors", async () => {
    const testApp = createApp();
    await withServer(testApp, async (baseUrl) => {
      const badJson = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad-json",
      });
      assert.equal(badJson.status, 400);
      assert.deepEqual(await badJson.json(), { message: "Invalid JSON body" });
      assert.ok(badJson.headers.get("x-request-id"));

      const tooBig = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a@b.com", password: "x".repeat(12000) }),
      });
      assert.equal(tooBig.status, 413);
      assert.deepEqual(await tooBig.json(), { message: "Request body too large" });

      const notFound = await fetch(`${baseUrl}/api/non-existent-route`);
      assert.equal(notFound.status, 404);
      assert.deepEqual(await notFound.json(), { message: "Route not found" });
    });

    // Direct check of createGlobalErrorHandler logging with requestId & hiding internal error text
    const logged = [];
    const handler = createGlobalErrorHandler({
      error: (msg, meta) => logged.push({ msg, meta }),
    });
    const res = {
      headersSent: false,
      statusCode: null,
      body: null,
      status(c) { this.statusCode = c; return this; },
      json(p) { this.body = p; return this; },
    };
    handler(
      new Error("Secret DB connection string leaked"),
      { id: "req-999", method: "GET", originalUrl: "/boom" },
      res,
      () => {}
    );
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, { message: "Something went wrong" });
    assert.equal(logged.length, 1);
    assert.equal(logged[0].meta.requestId, "req-999");
  });
});
