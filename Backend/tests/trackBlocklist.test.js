const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  computeBlockedTracks,
  toBlockedKeySet,
  filterBlockedTracks,
  createBlocklistLoader,
} = require("../src/utils/trackBlocklist.utils");

function makeEvents({ trackId = "t1", mood = "happy", plays = 8, skips = 5, users = 3 }) {
  const events = [];
  for (let i = 0; i < plays; i++) {
    events.push({
      trackId,
      mood,
      user: `user-${(i % users) + 1}`,
      endedBy: i < skips ? "skipped" : "completed",
    });
  }
  return events;
}

describe("computeBlockedTracks threshold edges", () => {
  it("blocks when plays >= 8, distinctUsers >= 3, and skipRate >= 0.6", () => {
    // Exact 60% on 10 plays (6/10 = 0.6), 3 users -> blocked
    const events = makeEvents({ plays: 10, skips: 6, users: 3 });
    const blocked = computeBlockedTracks(events);
    assert.equal(blocked.length, 1);
    assert.equal(blocked[0].trackId, "t1");
    assert.equal(blocked[0].mood, "happy");
    assert.equal(blocked[0].plays, 10);
    assert.equal(blocked[0].distinctUsers, 3);
    assert.equal(blocked[0].skipRate, 0.6);

    // Boundary plays = 8, skips = 5 (5/8 = 0.625), users = 3 -> blocked
    assert.equal(
      computeBlockedTracks(makeEvents({ plays: 8, skips: 5, users: 3 })).length,
      1
    );
  });

  it("does not block when plays < 8 (even with 100% skipRate and >= 3 users)", () => {
    const events = makeEvents({ plays: 7, skips: 7, users: 3 });
    assert.deepEqual(computeBlockedTracks(events), []);
  });

  it("does not block when distinctUsers < 3 (even with >= 8 plays and 100% skips)", () => {
    const events = makeEvents({ plays: 10, skips: 10, users: 2 });
    assert.deepEqual(computeBlockedTracks(events), []);
  });

  it("does not block when skipRate < 0.6 (e.g. 5/10 = 0.5 or 4/8 = 0.5)", () => {
    assert.deepEqual(
      computeBlockedTracks(makeEvents({ plays: 10, skips: 5, users: 4 })),
      []
    );
    assert.deepEqual(
      computeBlockedTracks(makeEvents({ plays: 8, skips: 4, users: 3 })),
      []
    );
  });

  it("evaluates each trackId + mood pair independently", () => {
    const events = [
      ...makeEvents({ trackId: "t1", mood: "happy", plays: 10, skips: 6, users: 3 }),
      ...makeEvents({ trackId: "t1", mood: "chill", plays: 10, skips: 2, users: 3 }),
    ];
    const blocked = computeBlockedTracks(events);
    assert.equal(blocked.length, 1);
    assert.equal(blocked[0].mood, "happy");

    const keySet = toBlockedKeySet(blocked);
    const filteredHappy = filterBlockedTracks(
      [
        { _id: "t1", mood: "happy" },
        { _id: "t2", mood: "happy" },
      ],
      keySet,
      "happy"
    );
    assert.deepEqual(
      filteredHappy.map((t) => t._id),
      ["t2"]
    );

    const filteredChill = filterBlockedTracks(
      [{ _id: "t1", mood: "chill" }],
      keySet,
      "chill"
    );
    assert.deepEqual(
      filteredChill.map((t) => t._id),
      ["t1"]
    );
  });

  it("caches Mongo aggregation result in memory for 1h", async () => {
    let aggCalls = 0;
    let fakeNow = 1_000_000;
    const loader = createBlocklistLoader({
      PlayEventModel: {
        async aggregate(pipeline) {
          aggCalls++;
          // Confirm pipeline projects out user IDs via $size
          const projectStage = pipeline.find((s) => s.$project);
          assert.ok(projectStage.$project.distinctUsers.$size);
          return [{ trackId: "blocked-1", mood: "sad", plays: 9, distinctUsers: 3, skipRate: 0.67 }];
        },
      },
      ttlMs: 60 * 60 * 1000,
      now: () => fakeNow,
    });

    const first = await loader();
    assert.equal(aggCalls, 1);
    assert.equal(filterBlockedTracks([{ _id: "blocked-1", mood: "sad" }], first, "sad").length, 0);

    // Within 1h TTL -> served from memory without re-aggregating
    fakeNow += 30 * 60 * 1000;
    await loader();
    assert.equal(aggCalls, 1);

    // Past 1h TTL -> re-aggregates
    fakeNow += 31 * 60 * 1000;
    await loader();
    assert.equal(aggCalls, 2);
  });
});
