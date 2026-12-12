import { describe, it, expect } from "vitest";
import {
  CALIBRATION_STORAGE_KEY,
  CALIBRATION_BLENDSHAPES,
  median,
  clamp,
  computeCalibrationBaseline,
  adjustScoreWithBaseline,
  applyBaseline,
  loadCalibration,
  saveCalibration,
  clearCalibration,
} from "./calibration";
import { getExpression } from "./faceUtils";

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe("calibration utilities", () => {
  it("computes median for odd, even, and empty arrays", () => {
    expect(median([])).toBe(0);
    expect(median([0.5, 0.1, 0.9])).toBe(0.5);
    expect(median([0.1, 0.4, 0.2, 0.8])).toBeCloseTo(0.3, 6);
  });

  it("clamps values into [0, 1]", () => {
    expect(clamp(-0.2, 0, 1)).toBe(0);
    expect(clamp(1.4, 0, 1)).toBe(1);
    expect(clamp(0.42, 0, 1)).toBe(0.42);
    expect(clamp(NaN, 0, 1)).toBe(0);
  });

  it("applies baseline normalization and guards when b >= 0.95", () => {
    expect(adjustScoreWithBaseline(0.6, 0.2)).toBeCloseTo(0.5, 6);
    expect(adjustScoreWithBaseline(0.1, 0.3)).toBe(0);
    expect(adjustScoreWithBaseline(1.5, 0.5)).toBe(1);

    // Guard when baseline >= 0.95 (must never divide by near-zero / 0)
    expect(adjustScoreWithBaseline(0.97, 0.95)).toBe(0);
    expect(adjustScoreWithBaseline(1, 1)).toBe(0);
    expect(adjustScoreWithBaseline(0.99, 0.98)).toBe(0);

    const adjustedMap = applyBaseline(
      { mouthSmileLeft: 0.6, mouthSmileRight: 0.99, jawOpen: 0.1 },
      { mouthSmileLeft: 0.2, mouthSmileRight: 0.96, jawOpen: 0.2 }
    );
    expect(adjustedMap.mouthSmileLeft).toBeCloseTo(0.5, 6);
    expect(adjustedMap.mouthSmileRight).toBe(0);
    expect(adjustedMap.jawOpen).toBe(0);
  });

  it("applies baseline to MediaPipe category arrays and influences getExpression", () => {
    // Someone with naturally resting smile at 0.50 triggers "happy" without calibration
    const rawRestingSmile = [
      { categoryName: "mouthSmileLeft", score: 0.5 },
      { categoryName: "mouthSmileRight", score: 0.5 },
    ];
    expect(getExpression(rawRestingSmile)).toBe("happy");

    // With resting smile calibrated to 0.5, neutral resting face classifies as neutral
    const baseline = { mouthSmileLeft: 0.5, mouthSmileRight: 0.5 };
    expect(getExpression(rawRestingSmile, baseline)).toBe("neutral");
  });

  it("computes median baseline when >= 80% of samples contain a face", () => {
    const samples = [
      { mouthSmileLeft: 0.1, mouthSmileRight: 0.1 },
      { mouthSmileLeft: 0.2, mouthSmileRight: 0.2 },
      { mouthSmileLeft: 0.9, mouthSmileRight: 0.9 },
      { mouthSmileLeft: 0.15, mouthSmileRight: 0.15 },
      null, // 4 of 5 = 80% valid
    ];

    const res = computeCalibrationBaseline(samples);
    expect(res.ok).toBe(true);
    expect(res.faceSamples).toBe(4);
    expect(res.totalSamples).toBe(5);
    expect(res.faceRatio).toBe(0.8);
    expect(res.baseline.mouthSmileLeft).toBeCloseTo(0.175, 6);
    for (const key of CALIBRATION_BLENDSHAPES) {
      expect(typeof res.baseline[key]).toBe("number");
    }
  });

  it("rejects calibration when fewer than 80% of samples contain a face", () => {
    const samples = [
      { mouthSmileLeft: 0.1 },
      { mouthSmileLeft: 0.2 },
      { mouthSmileLeft: 0.15 },
      null,
      null, // 3 of 5 = 60% valid (< 80%)
    ];

    const res = computeCalibrationBaseline(samples);
    expect(res.ok).toBe(false);
    expect(res.faceSamples).toBe(3);
    expect(res.totalSamples).toBe(5);
    expect(computeCalibrationBaseline([]).ok).toBe(false);
  });

  it("saves, loads, and clears calibration in mm_calibration_v1 with timestamp", () => {
    const storage = makeMemoryStorage();
    const saved = saveCalibration(
      { mouthSmileLeft: 0.12 },
      storage,
      new Date("2026-12-10T10:00:00Z")
    );
    expect(saved.calibratedAt).toBe("2026-12-10T10:00:00.000Z");

    const loaded = loadCalibration(storage);
    expect(loaded).toEqual({
      baseline: { mouthSmileLeft: 0.12 },
      calibratedAt: "2026-12-10T10:00:00.000Z",
    });
    expect(JSON.parse(storage.getItem(CALIBRATION_STORAGE_KEY))).toEqual(loaded);

    clearCalibration(storage);
    expect(loadCalibration(storage)).toBeNull();
  });
});
