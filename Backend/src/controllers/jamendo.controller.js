const fs = require("node:fs");
const path = require("node:path");
const cache = require("../config/cache");
const logger = require("../utils/logger");
const {
  createBlocklistLoader,
  filterBlockedTracks,
} = require("../utils/trackBlocklist.utils");

const FRESH_TTL_SECONDS = 15 * 60;
const STALE_TTL_SECONDS = 24 * 60 * 60;
const CURATED_TTL_SECONDS = 6 * 60 * 60;
const UPSTREAM_TIMEOUT_MS = 4000;
const MAX_UPSTREAM_ATTEMPTS = 3;
const MIN_DURATION_SECONDS = 90;
const MAX_DURATION_SECONDS = 360;
const DEFAULT_CURATED_PATH = path.resolve(__dirname, "../../data/curated.json");

const normalizeMood = (rawMood) => {
  const mood = (rawMood || "happy").toLowerCase().trim();
  const knownTags = [
    "happy",
    "sad",
    "angry",
    "energetic",
    "chill",
    "romantic",
    "relaxing",
    "uplifting",
    "melancholic",
    "playful",
    "motivational",
    "dreamy",
    "joyful",
  ];
  const match = knownTags.find((tag) => mood.includes(tag));
  return match || "happy";
};

const shuffleArray = (array) => {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

// Priority tags per mood for Jamendo API
const MOOD_JAMENDO_TAGS = {
  happy: ["happy", "upbeat", "pop"],
  sad: ["melancholy", "sad", "piano"],
  melancholic: ["melancholy", "sad", "piano"],
  angry: ["angry", "rock", "metal"],
  chill: ["chill", "relaxing", "ambient"],
  relaxing: ["chill", "relaxing", "ambient"],
  dreamy: ["chill", "relaxing", "ambient"],
  uplifting: ["uplifting", "inspiring", "positive"],
  energetic: ["uplifting", "inspiring", "dance"],
  motivational: ["uplifting", "inspiring", "positive"],
};

function buildUpstreamAttempts(mood, clientId) {
  const tags = MOOD_JAMENDO_TAGS[mood] || [mood];
  const encodedClientId = encodeURIComponent(clientId);
  const base = `https://api.jamendo.com/v3.0/tracks/?client_id=${encodedClientId}&format=json&limit=25&audioformat=mp32`;

  const multiFuzzy = `${base}&fuzzytags=${tags.map(encodeURIComponent).join("+")}`;
  const primaryFuzzy = `${base}&fuzzytags=${encodeURIComponent(tags[0])}`;
  const strictFallback = `${base}&tags=${encodeURIComponent(tags[1] || tags[0])}`;

  return [...new Set([multiFuzzy, primaryFuzzy, strictFallback])].slice(
    0,
    MAX_UPSTREAM_ATTEMPTS
  );
}

function buildCuratedUrl(ids, clientId) {
  const cleanIds = Array.isArray(ids)
    ? ids.map((id) => String(id).trim()).filter(Boolean)
    : [];
  if (cleanIds.length === 0) return null;

  const params = new URLSearchParams({
    client_id: clientId,
    format: "json",
    audioformat: "mp32",
    limit: String(cleanIds.length),
  });
  return `https://api.jamendo.com/v3.0/tracks/?${params.toString()}&id=${cleanIds
    .map(encodeURIComponent)
    .join(",")}`;
}

function defaultGetCuratedIds(mood, curatedPath = DEFAULT_CURATED_PATH) {
  try {
    const raw = fs.readFileSync(curatedPath, "utf8");
    const parsed = JSON.parse(raw);
    const list = parsed?.[mood];
    if (!Array.isArray(list)) return [];
    return [...new Set(list.map((id) => String(id).trim()).filter(Boolean))];
  } catch {
    return [];
  }
}

/**
 * Combines curated and discovery tracks at roughly a 70/30 curated/discovery
 * ratio (deduplicated by _id, keeping curated tracks on overlap).
 * When curated is empty, returns discovery tracks as-is.
 */
function mixCuratedAndDiscovery(curatedTracks = [], discoveryTracks = [], curatedRatio = 0.7) {
  const curated = Array.isArray(curatedTracks) ? curatedTracks : [];
  const discovery = Array.isArray(discoveryTracks) ? discoveryTracks : [];

  if (curated.length === 0) {
    return [...discovery];
  }

  const curatedIds = new Set(curated.map((t) => String(t._id)));
  const uniqueDiscovery = discovery.filter((t) => !curatedIds.has(String(t._id)));

  if (uniqueDiscovery.length === 0) {
    return [...curated];
  }

  const maxQueueSize = 25;
  const maxCurated = Math.max(1, Math.round(maxQueueSize * curatedRatio));
  const selectedCurated =
    curated.length > maxCurated ? shuffleArray(curated).slice(0, maxCurated) : [...curated];

  const desiredDiscovery = Math.max(
    1,
    Math.round((selectedCurated.length * (1 - curatedRatio)) / curatedRatio)
  );
  const selectedDiscovery = shuffleArray(uniqueDiscovery).slice(0, desiredDiscovery);

  return [...selectedCurated, ...selectedDiscovery];
}

function filterValidTracks(results) {
  if (!Array.isArray(results)) return [];
  return results.filter((track) => {
    if (!track || typeof track !== "object") return false;
    if (typeof track.audio !== "string" || track.audio.trim().length === 0) {
      return false;
    }
    if (typeof track.image !== "string" || track.image.trim().length === 0) {
      return false;
    }
    const duration = Number(track.duration);
    if (
      !Number.isFinite(duration) ||
      duration < MIN_DURATION_SECONDS ||
      duration > MAX_DURATION_SECONDS
    ) {
      return false;
    }
    return true;
  });
}

function formatTrack(track, mood) {
  const min = Math.floor(track.duration / 60);
  const sec = Math.floor(track.duration % 60);
  const durationStr = `${min}:${sec < 10 ? "0" : ""}${sec}`;

  return {
    _id: String(track.id),
    title: track.name || "Untitled Track",
    artist: track.artist_name || "Unknown Artist",
    album: track.album_name || track.name || "Unknown Album",
    durationStr,
    url: track.audio,
    posterUrl: track.image,
    licenseUrl: typeof track.license_ccurl === "string" ? track.license_ccurl : "",
    shareUrl: typeof track.shareurl === "string" ? track.shareurl : "",
    mood,
  };
}

async function readCachedArray(cacheStore, key) {
  const raw = await cacheStore.get(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function createStreamSongs({
  fetchImpl = fetch,
  cacheStore = cache,
  getEnv = () => process.env,
  getCuratedIds = defaultGetCuratedIds,
  getBlockedTrackKeys = createBlocklistLoader(),
} = {}) {
  const inFlightDiscovery = new Map();
  const inFlightCurated = new Map();

  const fetchTrackList = async (url, mood) => {
    const response = await fetchImpl(url, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!response.ok) return null;

    const payload = await response.json();
    if (
      payload?.headers?.status === "success" &&
      Array.isArray(payload.results) &&
      payload.results.length > 0
    ) {
      const valid = filterValidTracks(payload.results);
      if (valid.length > 0) {
        return valid.map((track) => formatTrack(track, mood));
      }
    }
    return null;
  };

  const getDiscoveryTracks = async (mood, clientId) => {
    const freshKey = `mood_songs:${mood}`;
    const staleKey = `mood_songs_stale:${mood}`;

    const cachedFresh = await readCachedArray(cacheStore, freshKey);
    if (cachedFresh) return cachedFresh;

    let promise = inFlightDiscovery.get(mood);
    if (!promise) {
      promise = (async () => {
        const attempts = buildUpstreamAttempts(mood, clientId);
        let formattedSongs = null;

        for (const apiUrl of attempts) {
          try {
            formattedSongs = await fetchTrackList(apiUrl, mood);
            if (formattedSongs && formattedSongs.length > 0) {
              break;
            }
          } catch {
            // Timeout or network error; try next upstream attempt
          }
        }

        if (formattedSongs && formattedSongs.length > 0) {
          const serialized = JSON.stringify(formattedSongs);
          await Promise.all([
            cacheStore.set(freshKey, serialized, "EX", FRESH_TTL_SECONDS),
            cacheStore.set(staleKey, serialized, "EX", STALE_TTL_SECONDS),
          ]);
          return formattedSongs;
        }

        return readCachedArray(cacheStore, staleKey);
      })().finally(() => {
        inFlightDiscovery.delete(mood);
      });

      inFlightDiscovery.set(mood, promise);
    }

    return promise;
  };

  const getCuratedTracks = async (mood, clientId) => {
    const ids = await getCuratedIds(mood);
    if (!Array.isArray(ids) || ids.length === 0) return [];

    const curatedKey = `curated_songs:${mood}`;
    const cachedCurated = await readCachedArray(cacheStore, curatedKey);
    if (cachedCurated) return cachedCurated;

    let promise = inFlightCurated.get(mood);
    if (!promise) {
      promise = (async () => {
        const url = buildCuratedUrl(ids, clientId);
        if (!url) return [];
        try {
          const tracks = await fetchTrackList(url, mood);
          if (tracks && tracks.length > 0) {
            await cacheStore.set(
              curatedKey,
              JSON.stringify(tracks),
              "EX",
              CURATED_TTL_SECONDS
            );
            return tracks;
          }
        } catch {
          // Curated upstream failed; fall back to discovery tracks
        }
        return [];
      })().finally(() => {
        inFlightCurated.delete(mood);
      });

      inFlightCurated.set(mood, promise);
    }

    return promise;
  };

  return async (req, res) => {
    try {
      const clientId = String(getEnv()?.JAMENDO_CLIENT_ID || "").trim();
      if (!clientId) {
        return res
          .status(503)
          .json({ message: "Music service is not configured" });
      }

      const mood = normalizeMood(req.query?.mood);

      const [curatedTracks, discoveryTracks, blockedKeys] = await Promise.all([
        getCuratedTracks(mood, clientId),
        getDiscoveryTracks(mood, clientId),
        getBlockedTrackKeys(),
      ]);

      const safeCurated = filterBlockedTracks(curatedTracks || [], blockedKeys, mood);
      const safeDiscovery = filterBlockedTracks(discoveryTracks || [], blockedKeys, mood);

      const combined = mixCuratedAndDiscovery(safeCurated, safeDiscovery);
      if (!combined || combined.length === 0) {
        return res
          .status(503)
          .json({ message: "Songs are unavailable right now" });
      }

      return res.status(200).json(shuffleArray(combined));
    } catch (error) {
      logger.error("Jamendo Fetch Error", { requestId: req.id, error });
      return res.status(500).json({ message: "Error streaming songs" });
    }
  };
}

exports.streamSongs = createStreamSongs();
exports.createStreamSongs = createStreamSongs;
exports.normalizeMood = normalizeMood;
exports.shuffleArray = shuffleArray;
exports.buildUpstreamAttempts = buildUpstreamAttempts;
exports.buildCuratedUrl = buildCuratedUrl;
exports.mixCuratedAndDiscovery = mixCuratedAndDiscovery;
exports.filterValidTracks = filterValidTracks;
exports.formatTrack = formatTrack;
