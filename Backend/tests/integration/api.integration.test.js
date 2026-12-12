const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../../src/models/user.models");
const MoodEvent = require("../../src/models/moodEvent.model");
const PlayEvent = require("../../src/models/playEvent.model");
const Blacklist = require("../../src/models/blacklist.model");

let mongod;
let app;

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = "integration-test-jwt-secret-at-least-32-chars";
  process.env.CLIENT_URL = "http://localhost:5173";

  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([
    User.syncIndexes(),
    MoodEvent.syncIndexes(),
    PlayEvent.syncIndexes(),
    Blacklist.syncIndexes(),
  ]);

  const { createApp } = require("../../src/app");
  app = createApp();
});

after(async () => {
  await mongoose.disconnect();
  if (mongod) {
    await mongod.stop();
  }
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    MoodEvent.deleteMany({}),
    PlayEvent.deleteMany({}),
    Blacklist.deleteMany({}),
  ]);
});

let ipCounter = 10;
async function registerAndAgent(username, email, password = "Password123!") {
  ipCounter++;
  const xff = `198.51.100.${ipCounter}, 76.76.21.21`;
  const agent = request.agent(app);
  const res = await agent
    .post("/api/auth/register")
    .set("X-Forwarded-For", xff)
    .send({ username, email, password });
  assert.equal(res.status, 200);
  return { agent, user: res.body.user };
}

describe("Backend API Integration Tests", () => {
  it("register -> login -> get-me -> logout -> get-me returns 401", async () => {
    const agent = request.agent(app);

    const reg = await agent.post("/api/auth/register").send({
      username: "alice_int",
      email: "Alice@Example.com",
      password: "Password123!",
    });
    assert.equal(reg.status, 200);
    assert.equal(reg.body.user.email, "alice@example.com");

    const login = await agent.post("/api/auth/login").send({
      email: "alice@example.com",
      password: "Password123!",
    });
    assert.equal(login.status, 200);

    const me1 = await agent.get("/api/auth/get-me");
    assert.equal(me1.status, 200);
    assert.equal(me1.body.user.username, "alice_int");

    const logout = await agent.post("/api/auth/logout");
    assert.equal(logout.status, 200);

    const me2 = await agent.get("/api/auth/get-me");
    assert.equal(me2.status, 401);
  });

  it("blocks the 11th failed login with 429", async () => {
    await registerAndAgent("rateuser", "ratetest@example.com");

    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post("/api/auth/login")
        .send({ email: "ratetest@example.com", password: "WrongPassword1" });
      assert.equal(res.status, 401);
    }

    const blocked = await request(app)
      .post("/api/auth/login")
      .send({ email: "ratetest@example.com", password: "WrongPassword1" });
    assert.equal(blocked.status, 429);
    assert.ok(blocked.headers["retry-after"]);
    assert.equal(typeof blocked.body.message, "string");
  });

  it("rejects disallowed Origin with 403 and no Access-Control-Allow-Origin header", async () => {
    const res = await request(app)
      .get("/health")
      .set("Origin", "https://evil.vercel.app");
    assert.equal(res.status, 403);
    assert.equal(res.headers["access-control-allow-origin"], undefined);
    assert.deepEqual(res.body, { message: "Origin not allowed" });
  });

  it("isolates events between users: user B cannot end or read user A's events", async () => {
    const { agent: agentA } = await registerAndAgent("usera", "usera@example.com");
    const { agent: agentB } = await registerAndAgent("userb", "userb@example.com");

    const moodA = await agentA
      .post("/api/events/mood")
      .send({ mood: "happy", source: "camera" });
    assert.equal(moodA.status, 201);

    const playA = await agentA.post("/api/events/play").send({
      trackId: "track-a1",
      title: "Track A",
      artist: "Artist A",
      mood: "happy",
      durationSeconds: 180,
    });
    assert.equal(playA.status, 201);

    const endByB = await agentB
      .post(`/api/events/play/${playA.body._id}/end`)
      .send({ secondsListened: 30, endedBy: "completed" });
    assert.equal(endByB.status, 404);

    const historyMoodB = await agentB.get("/api/events/history?type=mood");
    assert.equal(historyMoodB.status, 200);
    assert.equal(historyMoodB.body.total, 0);

    const historyPlayB = await agentB.get("/api/events/history?type=play");
    assert.equal(historyPlayB.status, 200);
    assert.equal(historyPlayB.body.total, 0);
  });

  it("enforces event validation limits and invalid history range returns 400", async () => {
    const { agent } = await registerAndAgent("valuser", "val@example.com");

    assert.equal(
      (await agent.post("/api/events/mood").send({ mood: "excited", source: "camera" })).status,
      400
    );
    assert.equal(
      (
        await agent.post("/api/events/play").send({
          trackId: "x".repeat(65),
          title: "Valid",
        })
      ).status,
      400
    );
    assert.equal(
      (
        await agent.post("/api/events/play").send({
          trackId: "t1",
          title: "x".repeat(201),
        })
      ).status,
      400
    );
    assert.equal(
      (
        await agent.post("/api/events/play").send({
          trackId: "t1",
          title: "Valid",
          durationSeconds: 14401,
        })
      ).status,
      400
    );

    const validPlay = await agent.post("/api/events/play").send({
      trackId: "t1",
      title: "Valid",
      durationSeconds: 120,
    });
    assert.equal(validPlay.status, 201);

    assert.equal(
      (
        await agent
          .post(`/api/events/play/${validPlay.body._id}/end`)
          .send({ secondsListened: 14401, endedBy: "completed" })
      ).status,
      400
    );

    assert.equal(
      (await agent.get("/api/events/history?type=play&from=not-a-date")).status,
      400
    );
  });

  it("CSV export escapes =, +, -, @ cells against formula injection", async () => {
    const { agent } = await registerAndAgent("csvuser", "csv@example.com");

    for (const [idx, title, artist] of [
      [1, "=SUM(A1:A2)", "+cmd"],
      [2, "-1+1", "@evil"],
    ]) {
      const res = await agent.post("/api/events/play").send({
        trackId: `t-${idx}`,
        title,
        artist,
        mood: "happy",
        durationSeconds: 120,
      });
      assert.equal(res.status, 201);
    }

    const csvRes = await agent.get("/api/events/export");
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers["content-type"], /^text\/csv/);
    assert.ok(csvRes.text.includes('"\'=SUM(A1:A2)"'));
    assert.ok(csvRes.text.includes('"\'+cmd"'));
    assert.ok(csvRes.text.includes('"\'-1+1"'));
    assert.ok(csvRes.text.includes('"\'@evil"'));
  });

  it("DELETE /api/events/me removes only the caller's events", async () => {
    const { agent: agentA } = await registerAndAgent("dela", "dela@example.com");
    const { agent: agentB } = await registerAndAgent("delb", "delb@example.com");

    await agentA.post("/api/events/mood").send({ mood: "happy", source: "manual" });
    await agentB.post("/api/events/mood").send({ mood: "sad", source: "manual" });

    const delRes = await agentA.delete("/api/events/me?confirm=true");
    assert.equal(delRes.status, 200);

    const histA = await agentA.get("/api/events/history?type=mood");
    const histB = await agentB.get("/api/events/history?type=mood");
    assert.equal(histA.body.total, 0);
    assert.equal(histB.body.total, 1);
  });

  it("returns expected analytics summary shape on seeded events", async () => {
    const { agent, user } = await registerAndAgent("anuser", "analytics@example.com");
    const userId = new mongoose.Types.ObjectId(user._id);
    const now = new Date();

    await MoodEvent.create([
      { user: userId, mood: "happy", source: "camera", correctedTo: "chill", createdAt: now },
      { user: userId, mood: "happy", source: "camera", createdAt: now },
      { user: userId, mood: "sad", source: "manual", createdAt: now },
    ]);
    await PlayEvent.create([
      {
        user: userId,
        trackId: "1",
        title: "Song 1",
        artist: "Artist One",
        mood: "happy",
        startedAt: now,
        secondsListened: 120,
        durationSeconds: 180,
        endedBy: "completed",
      },
      {
        user: userId,
        trackId: "2",
        title: "Song 2",
        artist: "Artist One",
        mood: "happy",
        startedAt: now,
        secondsListened: 10,
        durationSeconds: 180,
        endedBy: "skipped",
      },
    ]);

    const res = await agent.get("/api/analytics/summary?range=7d&tz=UTC");
    assert.equal(res.status, 200);
    assert.equal(res.body.totals.tracksPlayed, 2);
    assert.equal(res.body.totals.mostFrequentMood, "happy");
    assert.equal(res.body.totals.skipRate, 50);
    assert.ok(Array.isArray(res.body.moodDistribution));
    assert.ok(Array.isArray(res.body.moodByHour));
    assert.equal(res.body.dailyListening.length, 7);
    assert.ok(Array.isArray(res.body.skipRateByMood));
    assert.deepEqual(res.body.topArtists, [{ artist: "Artist One", plays: 2 }]);
    assert.deepEqual(res.body.cameraAccuracy, {
      cameraEvents: 2,
      corrected: 1,
      correctedShare: 50,
    });
  });

  it("PATCH /api/events/mood/:id/correct validates ownership, camera source, idempotency, and CSV column", async () => {
    const { agent: agentA } = await registerAndAgent("corra", "corra@example.com");
    const { agent: agentB } = await registerAndAgent("corrb", "corrb@example.com");

    const camRes = await agentA.post("/api/events/mood").send({ mood: "happy", source: "camera" });
    assert.equal(camRes.status, 201);
    const camId = camRes.body._id;

    const manRes = await agentA.post("/api/events/mood").send({ mood: "sad", source: "manual" });
    assert.equal(manRes.status, 201);

    // Non-owner gets 404
    const other = await agentB.patch(`/api/events/mood/${camId}/correct`).send({ mood: "chill" });
    assert.equal(other.status, 404);

    // Manual mood cannot be corrected -> 400
    const manualAttempt = await agentA
      .patch(`/api/events/mood/${manRes.body._id}/correct`)
      .send({ mood: "happy" });
    assert.equal(manualAttempt.status, 400);

    // Invalid mood -> 400
    const badBody = await agentA.patch(`/api/events/mood/${camId}/correct`).send({ mood: "invalid" });
    assert.equal(badBody.status, 400);

    // Valid correction + idempotent repeat -> 200
    const first = await agentA.patch(`/api/events/mood/${camId}/correct`).send({ mood: "uplifting" });
    assert.equal(first.status, 200);
    assert.equal(first.body.correctedTo, "uplifting");

    const repeat = await agentA.patch(`/api/events/mood/${camId}/correct`).send({ mood: "uplifting" });
    assert.equal(repeat.status, 200);
    assert.equal(repeat.body.correctedTo, "uplifting");

    // CSV export includes CorrectedTo column and value
    const csvRes = await agentA.get("/api/events/export");
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.text.includes('"CorrectedTo"'));
    assert.ok(csvRes.text.includes('"uplifting"'));
  });

  it("DELETE /api/auth/me: wrong password returns 401, 11th returns 429, success deletes user and events while leaving other users untouched", async () => {
    const { agent: agentA, user: userA } = await registerAndAgent(
      "delacctA",
      "delacctA@example.com",
      "Password123!"
    );
    const { agent: agentB, user: userB } = await registerAndAgent(
      "delacctB",
      "delacctB@example.com",
      "Password123!"
    );

    await agentA.post("/api/events/mood").send({ mood: "happy", source: "camera" });
    await agentA.post("/api/events/play").send({
      trackId: "a1",
      title: "Song A",
      mood: "happy",
      durationSeconds: 120,
    });
    await agentB.post("/api/events/mood").send({ mood: "sad", source: "manual" });

    // Wrong password -> 401
    const wrong = await agentA
      .delete("/api/auth/me")
      .send({ password: "WrongPassword1" });
    assert.equal(wrong.status, 401);

    // 9 more wrong passwords -> still 401; 11th -> 429
    for (let i = 0; i < 9; i++) {
      const r = await agentA
        .delete("/api/auth/me")
        .send({ password: "WrongPassword1" });
      assert.equal(r.status, 401);
    }
    const limited = await agentA
      .delete("/api/auth/me")
      .send({ password: "WrongPassword1" });
    assert.equal(limited.status, 429);

    // User A and events still exist after wrong-password attempts
    assert.ok(await User.findById(userA._id));

    // Delete from another IP (or fresh IP bucket) with correct password -> 200
    const success = await agentA
      .delete("/api/auth/me")
      .set("X-Forwarded-For", "198.51.100.250, 76.76.21.21")
      .send({ password: "Password123!" });
    assert.equal(success.status, 200);
    assert.equal(success.body.message, "Account deleted successfully");

    // Token jti is blacklisted / user is gone -> get-me returns 401
    const afterMe = await agentA.get("/api/auth/get-me");
    assert.equal(afterMe.status, 401);

    // User A and all of User A's events are deleted
    assert.equal(await User.findById(userA._id), null);
    assert.equal(await MoodEvent.countDocuments({ user: userA._id }), 0);
    assert.equal(await PlayEvent.countDocuments({ user: userA._id }), 0);

    // User B and User B's events remain untouched
    assert.ok(await User.findById(userB._id));
    assert.equal(await MoodEvent.countDocuments({ user: userB._id }), 1);
  });
});
