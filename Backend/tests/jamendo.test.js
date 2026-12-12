const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  createStreamSongs,
  buildUpstreamAttempts,
  buildCuratedUrl,
  mixCuratedAndDiscovery,
  filterValidTracks,
  formatTrack,
} = require("../src/controllers/jamendo.controller");
const { makeBlockKey } = require("../src/utils/trackBlocklist.utils");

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
        license_ccurl: "http://creativecommons.org/licenses/by-nc-sa/3.0/",
        shareurl: "https://www.jamendo.com/track/42",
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
      licenseUrl: "http://creativecommons.org/licenses/by-nc-sa/3.0/",
      shareUrl: "https://www.jamendo.com/track/42",
      mood: "happy",
    });
  });

  it("buildCuratedUrl passes comma-separated ids in one request", () => {
    assert.equal(buildCuratedUrl([], "cid"), null);
    const url = buildCuratedUrl(["101", "202", "303"], "my-cid");
    assert.ok(url.includes("id=101,202,303"));
    assert.ok(url.includes("limit=3"));
  });

  it("mixCuratedAndDiscovery merges ~70% curated + ~30% discovery without duplicates", () => {
    const discovery = Array.from({ length: 10 }, (_, i) => ({ _id: `d-${i}` }));
    assert.equal(mixCuratedAndDiscovery([], discovery).length, 10);

    const curated = [
      ...Array.from({ length: 7 }, (_, i) => ({ _id: `c-${i}` })),
    ];
    const mixed = mixCuratedAndDiscovery(curated, [...curated.slice(0, 2), ...discovery], 0.7);
    const ids = mixed.map((t) => t._id);
    assert.equal(new Set(ids).size, ids.length);
    const curatedCount = ids.filter((id) => id.startsWith("c-")).length;
    const discoveryCount = ids.filter((id) => id.startsWith("d-")).length;
    assert.equal(curatedCount, 7);
    assert.equal(discoveryCount, 3);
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
      getCuratedIds: () => [],
      getBlockedTrackKeys: async () => new Set(),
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
      getCuratedIds: () => [],
      getBlockedTrackKeys: async () => new Set(),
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

  it("caches curated tracks for 6h and excludes blocked tracks", async () => {
    const cacheStore = makeMemoryCache();
    const fetchedUrls = [];
    const streamSongs = createStreamSongs({
      fetchImpl: async (url) => {
        fetchedUrls.push(url);
        if (url.includes("id=c1,c2")) {
          return {
            ok: true,
            json: async () => ({
              headers: { status: "success" },
              results: [
                {
                  id: "c1",
                  name: "Curated Keep",
                  artist_name: "A1",
                  duration: 180,
                  audio: "https://mp3d.jamendo.com/c1.mp3",
                  image: "https://usercontent.jamendo.com/c1.jpg",
                  license_ccurl: "https://creativecommons.org/licenses/by/3.0/",
                  shareurl: "https://www.jamendo.com/track/c1",
                },
                {
                  id: "c2",
                  name: "Curated Blocked",
                  artist_name: "A2",
                  duration: 180,
                  audio: "https://mp3d.jamendo.com/c2.mp3",
                  image: "https://usercontent.jamendo.com/c2.jpg",
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            headers: { status: "success" },
            results: [
              {
                id: "d1",
                name: "Disc 1",
                artist_name: "A3",
                duration: 200,
                audio: "https://mp3d.jamendo.com/d1.mp3",
                image: "https://usercontent.jamendo.com/d1.jpg",
              },
            ],
          }),
        };
      },
      cacheStore,
      getEnv: () => ({ JAMENDO_CLIENT_ID: "cid-123" }),
      getCuratedIds: () => ["c1", "c2"],
      getBlockedTrackKeys: async () => new Set([makeBlockKey("c2", "happy")]),
    });

    const res = makeRes();
    await streamSongs({ query: { mood: "happy" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(cacheStore.store.get("curated_songs:happy").ttlSeconds, 6 * 60 * 60);
    const ids = res.body.map((t) => t._id);
    assert.ok(ids.includes("c1"));
    assert.ok(ids.includes("d1"));
    assert.equal(ids.includes("c2"), false);
  });
});
