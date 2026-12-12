const mongoose = require("mongoose");
const PlayEvent = require("../models/playEvent.model");
const logger = require("../utils/logger");

const BLOCK_MIN_PLAYS = 8;
const BLOCK_MIN_DISTINCT_USERS = 3;
const BLOCK_MIN_SKIP_RATE = 0.6;
const BLOCKLIST_TTL_MS = 60 * 60 * 1000;

function makeBlockKey(trackId, mood) {
  return `${String(trackId)}\u0000${String(mood)}`;
}

/**
 * Pure threshold evaluator over raw playEvents.
 * Groups by trackId + mood and blocks when plays >= 8,
 * distinct users >= 3, and skipRate >= 0.6.
 */
function computeBlockedTracks(playEvents) {
  if (!Array.isArray(playEvents) || playEvents.length === 0) {
    return [];
  }

  const buckets = new Map();

  for (const event of playEvents) {
    if (!event || !event.trackId || !event.mood) continue;
    const trackId = String(event.trackId);
    const mood = String(event.mood);
    const key = makeBlockKey(trackId, mood);

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        trackId,
        mood,
        plays: 0,
        skips: 0,
        users: new Set(),
      };
      buckets.set(key, bucket);
    }

    bucket.plays += 1;
    if (event.endedBy === "skipped") {
      bucket.skips += 1;
    }
    if (event.user !== undefined && event.user !== null && event.user !== "") {
      bucket.users.add(String(event.user));
    }
  }

  const blocked = [];
  for (const bucket of buckets.values()) {
    const distinctUsers = bucket.users.size;
    const skipRate = bucket.plays === 0 ? 0 : bucket.skips / bucket.plays;
    // Exact check for skips / plays >= 0.6 alongside the threshold constants
    if (
      bucket.plays >= BLOCK_MIN_PLAYS &&
      distinctUsers >= BLOCK_MIN_DISTINCT_USERS &&
      bucket.skips * 5 >= bucket.plays * 3
    ) {
      blocked.push({
        trackId: bucket.trackId,
        mood: bucket.mood,
        plays: bucket.plays,
        distinctUsers,
        skipRate: Number(skipRate.toFixed(4)),
      });
    }
  }

  return blocked;
}

/**
 * Builds an in-memory Set of "trackId\0mood" keys from computeBlockedTracks output.
 */
function toBlockedKeySet(blockedRows) {
  const keys = new Set();
  for (const row of Array.isArray(blockedRows) ? blockedRows : []) {
    if (row && row.trackId && row.mood) {
      keys.add(makeBlockKey(row.trackId, row.mood));
    }
  }
  return keys;
}

function filterBlockedTracks(tracks, blockedKeys, mood) {
  if (!Array.isArray(tracks) || !blockedKeys || blockedKeys.size === 0) {
    return Array.isArray(tracks) ? tracks : [];
  }
  return tracks.filter(
    (track) => track && !blockedKeys.has(makeBlockKey(track._id, track.mood || mood))
  );
}

/**
 * Aggregation pipeline for PlayEvent. No user IDs leave MongoDB ($size converts
 * the $addToSet user set to distinctUsers count before $project returns).
 */
const BLOCKED_TRACKS_PIPELINE = [
  {
    $group: {
      _id: { trackId: "$trackId", mood: "$mood" },
      plays: { $sum: 1 },
      skips: {
        $sum: { $cond: [{ $eq: ["$endedBy", "skipped"] }, 1, 0] },
      },
      users: { $addToSet: "$user" },
    },
  },
  {
    $project: {
      _id: 0,
      trackId: "$_id.trackId",
      mood: "$_id.mood",
      plays: 1,
      distinctUsers: { $size: "$users" },
      skipRate: {
        $cond: [
          { $eq: ["$plays", 0] },
          0,
          { $divide: ["$skips", "$plays"] },
        ],
      },
    },
  },
  {
    $match: {
      plays: { $gte: BLOCK_MIN_PLAYS },
      distinctUsers: { $gte: BLOCK_MIN_DISTINCT_USERS },
      skipRate: { $gte: BLOCK_MIN_SKIP_RATE },
    },
  },
];

function createBlocklistLoader({
  PlayEventModel = PlayEvent,
  ttlMs = BLOCKLIST_TTL_MS,
  now = () => Date.now(),
} = {}) {
  let cachedKeys = null;
  let expiresAt = 0;

  return async () => {
    const currentTime = now();
    if (cachedKeys && currentTime < expiresAt) {
      return cachedKeys;
    }

    if (
      PlayEventModel === PlayEvent &&
      mongoose.connection.readyState !== 1
    ) {
      return cachedKeys || new Set();
    }

    try {
      const rows = await PlayEventModel.aggregate(BLOCKED_TRACKS_PIPELINE);
      cachedKeys = toBlockedKeySet(rows);
      expiresAt = currentTime + ttlMs;
      logger.info("Computed skip-rate track blocklist", {
        blockedCount: cachedKeys.size,
      });
      return cachedKeys;
    } catch (err) {
      logger.warn("Failed to compute track blocklist", { error: err });
      return cachedKeys || new Set();
    }
  };
}

module.exports = {
  BLOCK_MIN_PLAYS,
  BLOCK_MIN_DISTINCT_USERS,
  BLOCK_MIN_SKIP_RATE,
  BLOCKLIST_TTL_MS,
  BLOCKED_TRACKS_PIPELINE,
  makeBlockKey,
  computeBlockedTracks,
  toBlockedKeySet,
  filterBlockedTracks,
  createBlocklistLoader,
};
