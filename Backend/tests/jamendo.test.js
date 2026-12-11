const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  createStreamSongs,
  buildUpstreamAttempts,
  filterValidTracks,
  formatTrack,
} = require("../src/controllers/jamendo.controller");

function makeMemoryCache() {
  const store = new Map();
  return {
    store,
    async get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiry && Date.now() > entry.expiry) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    async set(key, value, _mode, ttlSeconds) {
      store.set(key, {
        value,
        ttlSeconds,
        expiry: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null,
      });
      return "OK";
    },
  };
}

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

describe("Jamendo track filters and URL builder", () => {
  it("filterValidTracks drops missing audio, missing image, and durations outside 90-360s", () => {
    const input = [
      { id: "1", name: "Good 90", audio: "https://a.mp3", image: "https://i.jpg", duration: 90 },
      { id: "2", name: "Good 360", audio: "https://b.mp3", image: "https://j.jpg", duration: 360 },
      { id: "3", name: "No audio", audio: "", image: "https://k.jpg", duration: 180 },
      { id: "4", name: "No image", audio: "https://d.mp3", image: "   ", duration: 180 },
      { id: "5", name: "Too short", audio: "https://e.mp3", image: "https://l.jpg", duration: 89 },
      { id: "6", name: "Too long", audio: "https://f.mp3", image: "https://m.jpg", duration: 361 },
      { id: "7", name: "NaN dur", audio: "https://g.mp3", image: "https://n.jpg", duration: "nope" },
    ];

    const filtered = filterValidTracks(input);
    assert.deepEqual(
      filtered.map((t) => t.id),
      ["1", "2"]
    );
  });

  it("buildUpstreamAttempts creates at most 3 URLs using fuzzytags+ and tags", () => {
    const urls = buildUpstreamAttempts("happy", "my-client-id");
    assert.ok(urls.length <= 3 && urls.length >= 1);
    assert.ok(urls[0].includes("fuzzytags=happy+upbeat+pop"));
    assert.ok(urls.every((u) => u.includes("client_id=my-client-id")));
  });

  it("formatTrack maps valid Jamendo track fields cleanly", () => {
    const track = formatTrack(
      {
        id: 42,
        name: "Sunshine",
        artist_name: "Band",
        album_name: "Day",
        duration: 125,
        audio: "https://mp3d.jamendo.com/track.mp3",
        image: "https://usercontent.jamendo.com/cover.jpg",
      },
      "happy"
    );
    assert.deepEqual(track, {
      _id: "42",
      title: "Sunshine",
      artist: "Band",
      album: "Day",
      durationStr: "2:05",
      url: "https://mp3d.jamendo.com/track.mp3",
      posterUrl: "https://usercontent.jamendo.com/cover.jpg",
      mood: "happy",
    });
  });
});

describe("Jamendo streamSongs single-flight, caching, and error handling", () => {
  it("returns 503 when JAMENDO_CLIENT_ID is missing without calling fetch", async () => {
    let fetchCalls = 0;
    const streamSongs = createStreamSongs({
      fetchImpl: async () => {
        fetchCalls++;
        return { ok: true, json: async () => ({}) };
      },
      cacheStore: makeMemoryCache(),
      getEnv: () => ({ JAMENDO_CLIENT_ID: "" }),
    });

    const res = makeRes();
    await streamSongs({ query: { mood: "happy" } }, res);
    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.body, { message: "Music service is not configured" });
    assert.equal(fetchCalls, 0);
  });

  it("shares one upstream fetch across concurrent requests for the same mood (single-flight)", async () => {
    let fetchCalls = 0;
    let releaseFetch;
    const gate = new Promise((resolve) => {
      releaseFetch = resolve;
    });

    const cacheStore = makeMemoryCache();
    const streamSongs = createStreamSongs({
      fetchImpl: async (_url, opts) => {
        fetchCalls++;
        assert.ok(opts?.signal, "AbortSignal.timeout should be passed");
        await gate;
        return {
          ok: true,
          json: async () => ({
            headers: { status: "success" },
            results: [
              {
                id: "101",
                name: "Track 1",
                artist_name: "Artist",
                album_name: "Album",
                duration: 180,
                audio: "https://mp3d.jamendo.com/101.mp3",
                image: "https://usercontent.jamendo.com/101.jpg",
              },
            ],
          }),
        };
      },
      cacheStore,
      getEnv: () => ({ JAMENDO_CLIENT_ID: "cid-123" }),
    });

    const responses = Array.from({ length: 5 }, () => makeRes());
    const pending = Promise.all(
      responses.map((res) => streamSongs({ query: { mood: "happy" } }, res))
    );

    releaseFetch();
    await pending;

    assert.equal(fetchCalls, 1);
    for (const res of responses) {
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.length, 1);
      assert.equal(res.body[0]._id, "101");
    }

    assert.equal(cacheStore.store.get("mood_songs:happy").ttlSeconds, 15 * 60);
    assert.equal(cacheStore.store.get("mood_songs_stale:happy").ttlSeconds, 24 * 60 * 60);
  });

  it("attempts at most 3 sequential upstream calls and falls back to 24h stale copy or 503", async () => {
    let fetchCalls = 0;
    const cacheStore = makeMemoryCache();
    const streamSongs = createStreamSongs({
      fetchImpl: async () => {
        fetchCalls++;
        return { ok: false, status: 502 };
      },
      cacheStore,
      getEnv: () => ({ JAMENDO_CLIENT_ID: "cid-123" }),
    });

    // No fresh and no stale -> 503 after at most 3 attempts
    const res503 = makeRes();
    await streamSongs({ query: { mood: "sad" } }, res503);
    assert.equal(fetchCalls, 3);
    assert.equal(res503.statusCode, 503);
    assert.deepEqual(res503.body, { message: "Songs are unavailable right now" });

    // Seed stale copy (fresh expired/missing) -> returns 200 stale copy
    await cacheStore.set(
      "mood_songs_stale:sad",
      JSON.stringify([{ _id: "stale-1", title: "Stale Song", url: "https://mp3d.jamendo.com/s.mp3", posterUrl: "https://usercontent.jamendo.com/s.jpg", mood: "sad" }]),
      "EX",
      24 * 60 * 60
    );

    fetchCalls = 0;
    const resStale = makeRes();
    await streamSongs({ query: { mood: "sad" } }, resStale);
    assert.equal(fetchCalls, 3);
    assert.equal(resStale.statusCode, 200);
    assert.equal(resStale.body[0]._id, "stale-1");
  });
});
