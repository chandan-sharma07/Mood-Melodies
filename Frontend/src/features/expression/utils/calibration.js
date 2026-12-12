export const CALIBRATION_STORAGE_KEY = "mm_calibration_v1";
export const CALIBRATION_CHANGED_EVENT = "mm-calibration-changed";
export const CALIBRATION_DURATION_SECONDS = 10;
export const MIN_FACE_SAMPLE_RATIO = 0.8;
export const MAX_BASELINE_GUARD = 0.95;

export const CALIBRATION_BLENDSHAPES = Object.freeze([
  "mouthSmileLeft",
  "mouthSmileRight",
  "jawOpen",
  "browInnerUp",
  "mouthFrownLeft",
  "mouthFrownRight",
  "browDownLeft",
  "browDownRight",
]);

export function clamp(value, min = 0, max = 1) {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  if (num < min) return min;
  if (num > max) return max;
  return num;
}

export function median(values) {
  if (!Array.isArray(values) || values.length === 0) return 0;
  const nums = values
    .map(Number)
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  if (nums.length === 0) return 0;

  const mid = Math.floor(nums.length / 2);
  if (nums.length % 2 === 1) {
    return nums[mid];
  }
  return (nums[mid - 1] + nums[mid]) / 2;
}

/**
 * Normalizes a sample (MediaPipe blendshape array or plain score object)
 * into a flat map, or returns null when no face was detected.
 */
export function extractBlendshapeScores(sample) {
  if (!sample) return null;

  if (Array.isArray(sample)) {
    if (sample.length === 0) return null;
    const map = {};
    for (const item of sample) {
      if (item && typeof item.categoryName === "string") {
        map[item.categoryName] = Number(item.score) || 0;
      }
    }
    return Object.keys(map).length > 0 ? map : null;
  }

  if (typeof sample === "object") {
    if (sample.hasFace === false) return null;
    return sample;
  }

  return null;
}

/**
 * Computes per-blendshape median neutral baselines from recorded frames.
 * Rejects calibration unless a face was present in at least 80% of samples.
 */
export function computeCalibrationBaseline(samples) {
  if (!Array.isArray(samples) || samples.length === 0) {
    return {
      ok: false,
      error: "No camera samples were captured. Ensure your camera is active.",
      faceRatio: 0,
      faceSamples: 0,
      totalSamples: 0,
    };
  }

  const totalSamples = samples.length;
  const faceFrames = samples.map(extractBlendshapeScores).filter(Boolean);
  const faceSamples = faceFrames.length;
  const faceRatio = faceSamples / totalSamples;

  if (faceRatio < MIN_FACE_SAMPLE_RATIO) {
    return {
      ok: false,
      error: `Face detected in only ${faceSamples} of ${totalSamples} frames. Keep your face centered for at least 80% of the calibration.`,
      faceRatio,
      faceSamples,
      totalSamples,
    };
  }

  const baseline = {};
  for (const name of CALIBRATION_BLENDSHAPES) {
    const channelValues = faceFrames.map((frame) => Number(frame[name]) || 0);
    baseline[name] = clamp(median(channelValues), 0, 1);
  }

  return {
    ok: true,
    baseline,
    faceRatio,
    faceSamples,
    totalSamples,
  };
}

/**
 * Rescales a single blendshape score above a neutral baseline:
 * clamp((s - b) / (1 - b), 0, 1), returning 0 when b >= 0.95 to avoid
 * dividing by near-zero denominators.
 */
export function adjustScoreWithBaseline(score, baselineValue) {
  const s = Number(score);
  if (!Number.isFinite(s)) return 0;

  const b = Number(baselineValue);
  if (!Number.isFinite(b) || b <= 0) {
    return clamp(s, 0, 1);
  }

  if (b >= MAX_BASELINE_GUARD) {
    return 0;
  }

  return clamp((s - b) / (1 - b), 0, 1);
}

/**
 * Applies a neutral baseline map to either a MediaPipe categories array
 * or a plain `{ blendshapeName: score }` object.
 */
export function applyBaseline(scores, baseline) {
  if (!scores || !baseline || typeof baseline !== "object") {
    return scores;
  }

  if (Array.isArray(scores)) {
    return scores.map((item) => {
      if (!item || typeof item.categoryName !== "string") return item;
      if (!(item.categoryName in baseline)) return item;
      return {
        ...item,
        score: adjustScoreWithBaseline(item.score, baseline[item.categoryName]),
      };
    });
  }

  if (typeof scores === "object") {
    const adjusted = {};
    for (const [key, value] of Object.entries(scores)) {
      adjusted[key] =
        key in baseline ? adjustScoreWithBaseline(value, baseline[key]) : value;
    }
    return adjusted;
  }

  return scores;
}

function getStorage(storageOverride) {
  if (storageOverride) return storageOverride;
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function emitCalibrationChanged() {
  try {
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new Event(CALIBRATION_CHANGED_EVENT));
    }
  } catch {
    // ignore event errors
  }
}

export function loadCalibration(storageOverride) {
  const storage = getStorage(storageOverride);
  if (!storage) return null;

  try {
    const raw = storage.getItem(CALIBRATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !parsed.baseline ||
      typeof parsed.baseline !== "object"
    ) {
      return null;
    }
    return {
      baseline: parsed.baseline,
      calibratedAt: typeof parsed.calibratedAt === "string" ? parsed.calibratedAt : null,
    };
  } catch {
    return null;
  }
}

export function saveCalibration(baseline, storageOverride, now = new Date()) {
  const payload = {
    baseline,
    calibratedAt: (now instanceof Date ? now : new Date(now)).toISOString(),
  };

  const storage = getStorage(storageOverride);
  if (storage) {
    try {
      storage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(payload));
      emitCalibrationChanged();
    } catch {
      // ignore storage errors
    }
  }

  return payload;
}

export function clearCalibration(storageOverride) {
  const storage = getStorage(storageOverride);
  if (storage) {
    try {
      storage.removeItem(CALIBRATION_STORAGE_KEY);
      emitCalibrationChanged();
    } catch {
      // ignore storage errors
    }
  }
}
