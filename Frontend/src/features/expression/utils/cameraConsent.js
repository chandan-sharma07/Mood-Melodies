export const CAMERA_CONSENT_KEY = "mm_camera_enabled";

export function getInitialCameraEnabled(
  storage = typeof window !== "undefined" ? window.localStorage : null
) {
  if (!storage) return false;
  try {
    return storage.getItem(CAMERA_CONSENT_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveCameraEnabled(
  enabled,
  storage = typeof window !== "undefined" ? window.localStorage : null
) {
  if (!storage) return;
  try {
    storage.setItem(CAMERA_CONSENT_KEY, String(Boolean(enabled)));
  } catch {
    // ignore storage errors
  }
}
