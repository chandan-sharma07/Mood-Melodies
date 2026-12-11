const cache = require("../config/cache");

const FRESH_TTL_SECONDS = 15 * 60;
const STALE_TTL_SECONDS = 24 * 60 * 60;
const UPSTREAM_TIMEOUT_MS = 4000;
const MAX_UPSTREAM_ATTEMPTS = 3;
const MIN_DURATION_SECONDS = 90;
const MAX_DURATION_SECONDS = 360;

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
    mood,
  };
}

function createStreamSongs({
  fetchImpl = fetch,
  cacheStore = cache,
  getEnv = () => process.env,
} = {}) {
  const inFlight = new Map();

  return async (req, res) => {
    try {
      const clientId = String(getEnv()?.JAMENDO_CLIENT_ID || "").trim();
      if (!clientId) {
        return res
          .status(503)
          .json({ message: "Music service is not configured" });
      }

      const mood = normalizeMood(req.query?.mood);
      const freshKey = `mood_songs:${mood}`;
      const staleKey = `mood_songs_stale:${mood}`;

      const cachedFresh = await cacheStore.get(freshKey);
      if (cachedFresh) {
        try {
          const parsed = JSON.parse(cachedFresh);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return res.status(200).json(shuffleArray(parsed));
          }
        } catch {
          // fall through to fetch
        }
      }

      let promise = inFlight.get(mood);
      if (!promise) {
        promise = (async () => {
          const attempts = buildUpstreamAttempts(mood, clientId);
          let formattedSongs = null;

          for (const apiUrl of attempts) {
            try {
              const response = await fetchImpl(apiUrl, {
                signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
              });
              if (!response.ok) continue;

              const payload = await response.json();
              if (
                payload?.headers?.status === "success" &&
                Array.isArray(payload.results) &&
                payload.results.length > 0
              ) {
                const valid = filterValidTracks(payload.results);
                if (valid.length > 0) {
                  formattedSongs = valid.map((track) =>
                    formatTrack(track, mood)
                  );
                  break;
                }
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

          const cachedStale = await cacheStore.get(staleKey);
          if (cachedStale) {
            try {
              const parsed = JSON.parse(cachedStale);
              if (Array.isArray(parsed) && parsed.length > 0) {
                return parsed;
              }
            } catch {
              // ignore malformed stale copy
            }
          }

          return null;
        })().finally(() => {
          inFlight.delete(mood);
        });

        inFlight.set(mood, promise);
      }

      const tracks = await promise;
      if (!tracks || tracks.length === 0) {
        return res
          .status(503)
          .json({ message: "Songs are unavailable right now" });
      }

      return res.status(200).json(shuffleArray(tracks));
    } catch (error) {
      console.error("Jamendo Fetch Error:", error);
      return res.status(500).json({ message: "Error streaming songs" });
    }
  };
}

exports.streamSongs = createStreamSongs();
exports.createStreamSongs = createStreamSongs;
exports.normalizeMood = normalizeMood;
exports.shuffleArray = shuffleArray;
exports.buildUpstreamAttempts = buildUpstreamAttempts;
exports.filterValidTracks = filterValidTracks;
exports.formatTrack = formatTrack;
