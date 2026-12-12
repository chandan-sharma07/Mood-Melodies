const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const express = require("express");
const {
  createRateLimiters,
  loginKeyGenerator,
  deleteAccountKeyGenerator,
  normalizeEmailForRateLimit,
} = require("../src/middlewares/rateLimiters");

async function withTestServer(setupApp, fn) {
  const app = express();
  app.use(express.json());
  setupApp(app);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

describe("Rate limiter pure key helpers", () => {
  it("normalizeEmailForRateLimit trims/lowercases strings and ignores non-strings", () => {
    assert.equal(normalizeEmailForRateLimit({ email: "  User@Example.COM " }), "user@example.com");
    assert.equal(normalizeEmailForRateLimit({ email: { $regex: "^a" } }), "");
    assert.equal(normalizeEmailForRateLimit(undefined), "");
  });

  it("loginKeyGenerator combines ipKeyGenerator(IP) with normalized email", () => {
    const k1 = loginKeyGenerator({ ip: "127.0.0.1", body: { email: "  Demo@Example.COM " } });
    const k2 = loginKeyGenerator({ ip: "127.0.0.1", body: { email: "demo@example.com" } });
    assert.equal(k1, "127.0.0.1:demo@example.com");
    assert.equal(k1, k2);

    const v6a = loginKeyGenerator({ ip: "2001:db8:1234:5601::1", body: { email: "a@b.com" } });
    const v6b = loginKeyGenerator({ ip: "2001:db8:1234:5699::2", body: { email: "a@b.com" } });
    assert.equal(v6a, v6b);

    assert.equal(
      deleteAccountKeyGenerator({ ip: "127.0.0.1", user: { id: "u1" } }),
      "127.0.0.1:u1"
    );
  });
});

describe("Rate limiting behavior", () => {
  it("blocks the 11th failed login with 429 JSON { message } and Retry-After", async () => {
    const { loginLimiter, restLimiter } = createRateLimiters();
    await withTestServer(
      (app) => {
        app.use(restLimiter);
        app.post("/api/auth/login", loginLimiter, (req, res) => {
          return res.status(401).json({ message: "Invalid email or password" });
        });
      },
      async (baseUrl) => {
        for (let i = 0; i < 10; i++) {
          const email = i % 2 === 0 ? "user@example.com" : "  USER@Example.COM ";
          const res = await fetch(`${baseUrl}/api/auth/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password: "wrong" }),
          });
          assert.equal(res.status, 401);
        }

        const blocked = await fetch(`${baseUrl}/api/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: "user@example.com", password: "wrong" }),
        });
        assert.equal(blocked.status, 429);
        assert.ok(blocked.headers.get("retry-after"));
        const body = await blocked.json();
        assert.equal(typeof body.message, "string");
        assert.ok(body.message.length > 0);
      }
    );
  });

  it("does not count successful logins against the login limiter", async () => {
    const { loginLimiter, restLimiter } = createRateLimiters();
    await withTestServer(
      (app) => {
        app.use(restLimiter);
        app.post("/api/auth/login", loginLimiter, (req, res) => {
          return res.status(200).json({ message: "User logged in successfully" });
        });
      },
      async (baseUrl) => {
        for (let i = 0; i < 15; i++) {
          const res = await fetch(`${baseUrl}/api/auth/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: "user@example.com", password: "correct" }),
          });
          assert.equal(res.status, 200);
        }
      }
    );
  });

  it("allows 20+ page reloads on get-me and logout without hitting the login limiter", async () => {
    const { loginLimiter, restLimiter } = createRateLimiters();
    await withTestServer(
      (app) => {
        app.use(restLimiter);
        app.post("/api/auth/login", loginLimiter, (req, res) => {
          return res.status(401).json({ message: "Invalid email or password" });
        });
        app.get("/api/auth/get-me", (req, res) => res.status(200).json({ user: { id: "u1" } }));
        app.post("/api/auth/logout", (req, res) => res.status(200).json({ message: "ok" }));
      },
      async (baseUrl) => {
        for (let i = 0; i < 25; i++) {
          const res = await fetch(`${baseUrl}/api/auth/get-me`);
          assert.equal(res.status, 200);
        }

        // Login bucket is still completely fresh (10 failed attempts allowed before 429)
        for (let i = 0; i < 10; i++) {
          const res = await fetch(`${baseUrl}/api/auth/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: "reload@example.com", password: "wrong" }),
          });
          assert.equal(res.status, 401);
        }
      }
    );
  });

  it("blocks the 6th registration attempt per hour per IP with 429 and Retry-After", async () => {
    const { registerLimiter, restLimiter } = createRateLimiters();
    await withTestServer(
      (app) => {
        app.use(restLimiter);
        app.post("/api/auth/register", registerLimiter, (req, res) => {
          return res.status(400).json({ message: "Validation failed" });
        });
      },
      async (baseUrl) => {
        for (let i = 0; i < 5; i++) {
          const res = await fetch(`${baseUrl}/api/auth/register`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          });
          assert.equal(res.status, 400);
        }

        const blocked = await fetch(`${baseUrl}/api/auth/register`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        assert.equal(blocked.status, 429);
        assert.ok(blocked.headers.get("retry-after"));
        const body = await blocked.json();
        assert.equal(typeof body.message, "string");
      }
    );
  });

  it("app uses trust proxy 2 so two proxies (Vercel + Render) preserve the real client IP", async () => {
    const mainApp = require("../src/app");
    assert.equal(mainApp.get("trust proxy"), 2);

    await withTestServer(
      (app) => {
        app.set("trust proxy", 2);
        app.get("/debug-ip", (req, res) => {
          res.json({ ip: req.ip, ips: req.ips });
        });
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/debug-ip`, {
          headers: { "X-Forwarded-For": "203.0.113.42, 76.76.21.21" },
        });
        const data = await res.json();
        assert.equal(data.ip, "203.0.113.42");
      }
    );
  });
});
