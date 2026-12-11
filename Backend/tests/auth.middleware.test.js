const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { createAuthMiddleware } = require("../src/middlewares/auth.middlewares");
const {
  signAuthToken,
  getTokenBlacklistTiming,
  getCookieOptions,
  getClearCookieOptions,
} = require("../src/controllers/auth.controllers");
const Blacklist = require("../src/models/blacklist.model");

function makeRes() {
  const res = { statusCode: null, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    res.body = payload;
    return res;
  };
  return res;
}

describe("authMiddleware & jti blacklist", () => {
  const secret = "unit-test-jwt-secret";

  it("rejects tampered token without any DB or cache call", async () => {
    process.env.JWT_SECRET = secret;
    let dbCalls = 0;
    let cacheCalls = 0;

    const mw = createAuthMiddleware({
      blacklist: {
        findOne: async () => {
          dbCalls++;
          return null;
        },
      },
      cache: {
        get: async () => {
          cacheCalls++;
          return null;
        },
      },
    });

    const valid = jwt.sign({ id: "u1", jti: "jti-1" }, secret, { algorithm: "HS256" });
    const parts = valid.split(".");
    const tampered = `${parts[0]}.${parts[1]}.tamperedSignature`;

    const res = makeRes();
    let nextCalled = false;
    await mw({ cookies: { token: tampered } }, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
    assert.deepEqual(res.body, { message: "Unauthorized" });
    assert.equal(dbCalls, 0);
    assert.equal(cacheCalls, 0);
  });

  it("rejects non-string cookie without verifying or querying DB", async () => {
    process.env.JWT_SECRET = secret;
    let dbCalls = 0;
    let verifyCalls = 0;

    const mw = createAuthMiddleware({
      blacklist: {
        findOne: async () => {
          dbCalls++;
          return null;
        },
      },
      cache: { get: async () => null },
      jwtLib: {
        verify: () => {
          verifyCalls++;
          return {};
        },
      },
    });

    for (const badCookie of [{ $ne: null }, 12345, ["arr"], "", undefined, null]) {
      const res = makeRes();
      let nextCalled = false;
      await mw({ cookies: { token: badCookie } }, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, false);
      assert.equal(res.statusCode, 401);
      assert.deepEqual(res.body, { message: "Unauthorized" });
    }

    assert.equal(dbCalls, 0);
    assert.equal(verifyCalls, 0);
  });

  it("rejects blacklisted jti from Redis bl:<jti> before querying Mongo", async () => {
    process.env.JWT_SECRET = secret;
    let dbCalls = 0;
    const seenKeys = [];

    const mw = createAuthMiddleware({
      blacklist: {
        findOne: async () => {
          dbCalls++;
          return null;
        },
      },
      cache: {
        get: async (key) => {
          seenKeys.push(key);
          return "blacklisted";
        },
      },
    });

    const token = jwt.sign({ id: "u1", jti: "revoked-jti" }, secret, { algorithm: "HS256" });
    const res = makeRes();
    let nextCalled = false;
    await mw({ cookies: { token } }, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
    assert.deepEqual(seenKeys, ["bl:revoked-jti"]);
    assert.equal(dbCalls, 0);
  });

  it("rejects blacklisted jti found in Mongo when Redis misses", async () => {
    process.env.JWT_SECRET = secret;
    let queriedFilter = null;

    const mw = createAuthMiddleware({
      blacklist: {
        findOne: async (filter) => {
          queriedFilter = filter;
          return { jti: filter.jti };
        },
      },
      cache: { get: async () => null },
    });

    const token = jwt.sign({ id: "u1", jti: "db-revoked-jti" }, secret, { algorithm: "HS256" });
    const res = makeRes();
    let nextCalled = false;
    await mw({ cookies: { token } }, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
    assert.deepEqual(queriedFilter, { jti: "db-revoked-jti" });
  });

  it("accepts a valid legacy token without jti", async () => {
    process.env.JWT_SECRET = secret;
    let dbCalls = 0;
    let cacheCalls = 0;

    const mw = createAuthMiddleware({
      blacklist: {
        findOne: async () => {
          dbCalls++;
          return null;
        },
      },
      cache: {
        get: async () => {
          cacheCalls++;
          return null;
        },
      },
    });

    const legacyToken = jwt.sign({ id: "legacy-user" }, secret, { algorithm: "HS256" });
    const req = { cookies: { token: legacyToken } };
    const res = makeRes();
    let nextCalled = false;
    await mw(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.equal(req.user.id, "legacy-user");
    assert.equal(dbCalls, 0);
    assert.equal(cacheCalls, 0);
  });

  it("rejects non-HS256 tokens without querying DB", async () => {
    process.env.JWT_SECRET = secret;
    let dbCalls = 0;

    const mw = createAuthMiddleware({
      blacklist: {
        findOne: async () => {
          dbCalls++;
          return null;
        },
      },
      cache: { get: async () => null },
    });

    const hs384Token = jwt.sign({ id: "u1", jti: "jti-384" }, secret, { algorithm: "HS384" });
    const res = makeRes();
    let nextCalled = false;
    await mw({ cookies: { token: hs384Token } }, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
    assert.equal(dbCalls, 0);
  });
});

describe("JWT signing, Blacklist schema & TTL helpers", () => {
  it("signAuthToken embeds a UUID jti and verifies with HS256", () => {
    process.env.JWT_SECRET = "unit-test-jwt-secret";
    const token = signAuthToken("user-123");
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    assert.equal(decoded.id, "user-123");
    assert.match(decoded.jti, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  });

  it("getTokenBlacklistTiming computes remaining TTL and expiresAt from exp", () => {
    const nowMs = 1_700_000_000_000;
    const expSec = 1_700_000_120; // 120 seconds remaining
    const timing = getTokenBlacklistTiming({ exp: expSec }, nowMs);
    assert.equal(timing.expiresAt.getTime(), expSec * 1000);
    assert.equal(timing.ttlSeconds, 120);
  });

  it("Blacklist schema defines unique jti and TTL index on expiresAt", () => {
    const indexes = Blacklist.schema.indexes();
    const ttlIndex = indexes.find(([fields]) => fields.expiresAt === 1);
    assert.ok(ttlIndex, "TTL index on expiresAt should exist");
    assert.equal(ttlIndex[1].expireAfterSeconds, 0);
    assert.equal(Blacklist.schema.path("jti").options.unique, true);
  });

  it("getCookieOptions defaults to sameSite lax in production and respects COOKIE_SAMESITE=none", () => {
    const prodDefault = getCookieOptions({ NODE_ENV: "production" });
    assert.equal(prodDefault.httpOnly, true);
    assert.equal(prodDefault.secure, true);
    assert.equal(prodDefault.sameSite, "lax");

    const prodNone = getCookieOptions({ NODE_ENV: "production", COOKIE_SAMESITE: "none" });
    assert.equal(prodNone.secure, true);
    assert.equal(prodNone.sameSite, "none");

    const dev = getCookieOptions({ NODE_ENV: "development" });
    assert.equal(dev.secure, false);
    assert.equal(dev.sameSite, "lax");

    const cleared = getClearCookieOptions({ NODE_ENV: "production" });
    assert.equal("maxAge" in cleared, false);
    assert.equal(cleared.sameSite, "lax");
    assert.equal(cleared.secure, true);
  });
});
