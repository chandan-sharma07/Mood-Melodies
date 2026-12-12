import { describe, it, expect } from "vitest";
import {
  CAMERA_CONSENT_KEY,
  getInitialCameraEnabled,
  saveCameraEnabled,
} from "./cameraConsent.js";

describe("cameraConsent", () => {
  it("defaults to false when localStorage has no saved choice (never requests camera on first load)", () => {
    const emptyStorage = { getItem: () => null };
    expect(getInitialCameraEnabled(emptyStorage)).toBe(false);
    expect(getInitialCameraEnabled(null)).toBe(false);
  });

  it("reads and persists explicit camera consent choices", () => {
    const store = {};
    const storage = {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => {
        store[k] = v;
      },
    };

    saveCameraEnabled(false, storage);
    expect(store[CAMERA_CONSENT_KEY]).toBe("false");
    expect(getInitialCameraEnabled(storage)).toBe(false);

    saveCameraEnabled(true, storage);
    expect(store[CAMERA_CONSENT_KEY]).toBe("true");
    expect(getInitialCameraEnabled(storage)).toBe(true);
  });
});
