import { useContext, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { SongContext } from "../song.context";
import { AuthContext } from "../../auth/auth.context.js";
import { deleteMe } from "../../auth/services/auth.api";
import { clearQueue } from "../utils/eventQueue";
import { getWindowSize, getCooldownSeconds } from "../../expression/utils/moodEngine";
import { startWebcam, stopWebcam } from "../../expression/services/webcam";
import { initializeDetector, detectBlendShapes } from "../../expression/services/detector";
import {
  CALIBRATION_DURATION_SECONDS,
  computeCalibrationBaseline,
  loadCalibration,
  saveCalibration,
  clearCalibration,
} from "../../expression/utils/calibration";

const SettingsPage = () => {
  const { setUser } = useContext(AuthContext);
  const navigate = useNavigate();
  const {
    autoplayEnabled,
    setAutoplayEnabled,
    cameraEnabled,
    setCameraEnabled,
    sensitivity,
    setSensitivity,
    timezone,
    setTimezone,
  } = useContext(SongContext);

  const [tzInput, setTzInput] = useState(timezone);
  const [tzFeedback, setTzFeedback] = useState("");
  const [calibrationInfo, setCalibrationInfo] = useState(() => loadCalibration());
  const [calibrating, setCalibrating] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(CALIBRATION_DURATION_SECONDS);
  const [calibrationMessage, setCalibrationMessage] = useState(null);
  const calVideoRef = useRef(null);
  const calSamplesRef = useRef([]);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!calibrating) return undefined;

    let cancelled = false;
    let stream = null;
    let rafId = null;
    let timerId = null;
    let lastSampleTime = 0;

    const runCalibration = async () => {
      try {
        stream = await startWebcam(calVideoRef);
        if (cancelled) {
          stopWebcam(stream);
          return;
        }

        await initializeDetector();
        if (cancelled) {
          stopWebcam(stream);
          return;
        }

        const SAMPLE_INTERVAL_MS = 200;
        const sampleLoop = (timestamp) => {
          if (cancelled) return;
          if (!lastSampleTime || timestamp - lastSampleTime >= SAMPLE_INTERVAL_MS) {
            lastSampleTime = timestamp;
            calSamplesRef.current.push(detectBlendShapes(calVideoRef.current));
          }
          rafId = requestAnimationFrame(sampleLoop);
        };
        rafId = requestAnimationFrame(sampleLoop);

        let remaining = CALIBRATION_DURATION_SECONDS;
        timerId = setInterval(() => {
          if (cancelled) return;
          remaining -= 1;
          setSecondsLeft(Math.max(0, remaining));
          if (remaining <= 0) {
            clearInterval(timerId);
            if (rafId) cancelAnimationFrame(rafId);
            stopWebcam(stream);

            const result = computeCalibrationBaseline(calSamplesRef.current);
            if (result.ok) {
              const saved = saveCalibration(result.baseline);
              setCalibrationInfo(saved);
              setCalibrationMessage({
                type: "success",
                text: `Calibration saved (${result.faceSamples}/${result.totalSamples} frames). Neutral expressions will now use your personal baseline.`,
              });
            } else {
              setCalibrationMessage({
                type: "error",
                text: result.error,
              });
            }
            setCalibrating(false);
          }
        }, 1000);
      } catch {
        stopWebcam(stream);
        if (!cancelled) {
          setCalibrationMessage({
            type: "error",
            text: "Could not access the camera for calibration.",
          });
          setCalibrating(false);
        }
      }
    };

    runCalibration();

    return () => {
      cancelled = true;
      if (timerId) clearInterval(timerId);
      if (rafId) cancelAnimationFrame(rafId);
      stopWebcam(stream);
    };
  }, [calibrating]);

  const handleStartCalibration = () => {
    calSamplesRef.current = [];
    setCalibrationMessage(null);
    setSecondsLeft(CALIBRATION_DURATION_SECONDS);
    setCalibrating(true);
  };

  const handleResetCalibration = () => {
    clearCalibration();
    setCalibrationInfo(null);
    setCalibrationMessage({
      type: "success",
      text: "Calibration reset to default thresholds.",
    });
  };

  const handleDeleteAccount = async (e) => {
    e.preventDefault();
    if (deleteConfirm !== "DELETE" || !deletePassword) return;
    setDeleteError("");
    setDeleting(true);
    try {
      await deleteMe(deletePassword);
      clearQueue();
      setUser(null);
      navigate("/login");
    } catch (err) {
      setDeleteError(
        err?.response?.data?.message || "Could not delete account."
      );
    } finally {
      setDeleting(false);
    }
  };

  const windowSize = getWindowSize(sensitivity);
  const cooldownSeconds = getCooldownSeconds(sensitivity);

  const handleTzChange = (e) => {
    const val = e.target.value;
    setTzInput(val);
    try {
      Intl.DateTimeFormat(undefined, { timeZone: val });
      setTimezone(val);
      setTzFeedback("Timezone saved.");
    } catch {
      setTzFeedback("Invalid IANA timezone.");
    }
  };

  const handleResetTz = () => {
    const detected =
      typeof Intl !== "undefined" && Intl.DateTimeFormat
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
        : "UTC";
    setTzInput(detected);
    setTimezone(detected);
    setTzFeedback("Reset to detected timezone.");
  };

  return (
    <div style={{ maxWidth: "640px" }}>
      <h1
        style={{
          fontSize: "var(--font-lg)",
          fontWeight: "var(--weight-medium)",
          marginBottom: "var(--space-4)",
          color: "var(--text)",
        }}
      >
        Settings
      </h1>

      <div
        style={{
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius)",
          padding: "var(--space-5)",
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-5)",
        }}
      >
        {/* Playback Settings */}
        <div>
          <div
            style={{
              fontSize: "var(--font-base)",
              fontWeight: "var(--weight-medium)",
              color: "var(--text)",
              marginBottom: "var(--space-2)",
            }}
          >
            Playback
          </div>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--space-2)",
              fontSize: "var(--font-sm)",
              color: "var(--text)",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={autoplayEnabled}
              onChange={(e) => setAutoplayEnabled(e.target.checked)}
              style={{ cursor: "pointer" }}
            />
            <span>Autoplay next track when finished</span>
          </label>
        </div>

        <div style={{ height: "1px", backgroundColor: "var(--border)" }} />

        {/* Camera and Detection Settings */}
        <div>
          <div
            style={{
              fontSize: "var(--font-base)",
              fontWeight: "var(--weight-medium)",
              color: "var(--text)",
              marginBottom: "var(--space-3)",
            }}
          >
            Detection
          </div>

          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--space-2)",
              fontSize: "var(--font-sm)",
              color: "var(--text)",
              cursor: "pointer",
              marginBottom: "var(--space-4)",
            }}
          >
            <input
              type="checkbox"
              checked={cameraEnabled}
              onChange={(e) => setCameraEnabled(e.target.checked)}
              style={{ cursor: "pointer" }}
            />
            <span>Enable camera detection</span>
          </label>

          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "var(--font-sm)",
                marginBottom: "var(--space-1)",
              }}
            >
              <label htmlFor="sensitivity-slider" style={{ color: "var(--text)" }}>
                Sensitivity
              </label>
              <span style={{ color: "var(--text-muted)" }}>{sensitivity}</span>
            </div>

            <input
              id="sensitivity-slider"
              type="range"
              min="10"
              max="100"
              value={sensitivity}
              onChange={(e) => setSensitivity(Number(e.target.value))}
              style={{
                width: "100%",
                accentColor: "var(--accent)",
                cursor: "pointer",
              }}
            />

            <p
              style={{
                fontSize: "var(--font-xs)",
                color: "var(--text-muted)",
                marginTop: "var(--space-2)",
                lineHeight: 1.4,
              }}
            >
              Higher sensitivity means a shorter sample window ({windowSize} samples) and shorter cooldown ({cooldownSeconds}s).
            </p>
          </div>
        </div>

        <div style={{ height: "1px", backgroundColor: "var(--border)" }} />

        {/* Expression Calibration */}
        <div>
          <div
            style={{
              fontSize: "var(--font-base)",
              fontWeight: "var(--weight-medium)",
              color: "var(--text)",
              marginBottom: "var(--space-2)",
            }}
          >
            Face calibration
          </div>

          <p
            style={{
              fontSize: "var(--font-xs)",
              color: "var(--text-muted)",
              marginBottom: "var(--space-3)",
              lineHeight: 1.4,
            }}
          >
            Hold a relaxed, neutral expression while looking at the camera for 10 seconds so your resting face is not misread. Calibration stays on this device and is never uploaded.
          </p>

          {calibrating && (
            <div style={{ marginBottom: "var(--space-3)" }}>
              <video
                ref={calVideoRef}
                autoPlay
                muted
                playsInline
                style={{
                  width: "160px",
                  height: "120px",
                  objectFit: "cover",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--border)",
                  display: "block",
                  marginBottom: "var(--space-2)",
                }}
              />
              <p style={{ fontSize: "var(--font-xs)", color: "var(--accent)", margin: 0 }}>
                Keep a neutral face... {secondsLeft}s remaining
              </p>
            </div>
          )}

          <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
            {!calibrating ? (
              <button
                type="button"
                onClick={handleStartCalibration}
                style={{
                  padding: "var(--space-2) var(--space-3)",
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-contrast)",
                  border: "none",
                  borderRadius: "var(--radius)",
                  fontSize: "var(--font-xs)",
                  fontWeight: "var(--weight-medium)",
                  cursor: "pointer",
                }}
              >
                Calibrate
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setCalibrating(false)}
                style={{
                  padding: "var(--space-2) var(--space-3)",
                  backgroundColor: "var(--surface)",
                  color: "var(--text)",
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius)",
                  fontSize: "var(--font-xs)",
                  cursor: "pointer",
                }}
              >
                Cancel calibration
              </button>
            )}

            <button
              type="button"
              onClick={handleResetCalibration}
              disabled={!calibrationInfo || calibrating}
              style={{
                padding: "var(--space-2) var(--space-3)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius)",
                fontSize: "var(--font-xs)",
                cursor: !calibrationInfo || calibrating ? "not-allowed" : "pointer",
                opacity: !calibrationInfo || calibrating ? 0.5 : 1,
              }}
            >
              Reset calibration
            </button>
          </div>

          {calibrationInfo?.calibratedAt && !calibrating && (
            <p
              style={{
                fontSize: "var(--font-xs)",
                color: "var(--text-muted)",
                marginTop: "var(--space-2)",
                marginBottom: 0,
              }}
            >
              Active baseline saved on {new Date(calibrationInfo.calibratedAt).toLocaleString()}.
            </p>
          )}

          {calibrationMessage && (
            <p
              style={{
                fontSize: "var(--font-xs)",
                color: calibrationMessage.type === "error" ? "var(--danger)" : "var(--accent)",
                marginTop: "var(--space-2)",
                marginBottom: 0,
              }}
            >
              {calibrationMessage.text}
            </p>
          )}
        </div>

        <div style={{ height: "1px", backgroundColor: "var(--border)" }} />

        {/* Timezone Settings */}
        <div>
          <div
            style={{
              fontSize: "var(--font-base)",
              fontWeight: "var(--weight-medium)",
              color: "var(--text)",
              marginBottom: "var(--space-2)",
            }}
          >
            Timezone
          </div>

          <p
            style={{
              fontSize: "var(--font-xs)",
              color: "var(--text-muted)",
              marginBottom: "var(--space-3)",
            }}
          >
            Analytics and daily listening summaries use this timezone to group activity.
          </p>

          <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
            <input
              type="text"
              value={tzInput}
              onChange={handleTzChange}
              placeholder="e.g. Asia/Kolkata, America/New_York, UTC"
              style={{
                flex: 1,
                padding: "var(--space-2) var(--space-3)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
                fontSize: "var(--font-sm)",
              }}
            />
            <button
              type="button"
              onClick={handleResetTz}
              style={{
                padding: "var(--space-2) var(--space-3)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
                fontSize: "var(--font-xs)",
                cursor: "pointer",
              }}
            >
              Detect
            </button>
          </div>

          {tzFeedback && (
            <p
              style={{
                fontSize: "var(--font-xs)",
                color: tzFeedback.includes("Invalid") ? "var(--danger)" : "var(--accent)",
                marginTop: "var(--space-1)",
              }}
            >
              {tzFeedback}
            </p>
          )}
        </div>

        <div style={{ height: "1px", backgroundColor: "var(--border)" }} />

        {/* Privacy */}
        <div>
          <div
            style={{
              fontSize: "var(--font-base)",
              fontWeight: "var(--weight-medium)",
              color: "var(--text)",
              marginBottom: "var(--space-2)",
            }}
          >
            Privacy
          </div>
          <p
            style={{
              fontSize: "var(--font-xs)",
              color: "var(--text-muted)",
              marginBottom: "var(--space-2)",
            }}
          >
            Review what Mood Melodies stores and how webcam frames stay on your device.
          </p>
          <Link to="/privacy" style={{ fontSize: "var(--font-sm)", color: "var(--accent)" }}>
            Read privacy notice
          </Link>
        </div>

        <div style={{ height: "1px", backgroundColor: "var(--border)" }} />

        {/* Delete Account */}
        <form onSubmit={handleDeleteAccount}>
          <div
            style={{
              fontSize: "var(--font-base)",
              fontWeight: "var(--weight-medium)",
              color: "var(--danger)",
              marginBottom: "var(--space-2)",
            }}
          >
            Delete account
          </div>
          <p
            style={{
              fontSize: "var(--font-xs)",
              color: "var(--text-muted)",
              marginBottom: "var(--space-3)",
              lineHeight: 1.4,
            }}
          >
            Permanently deletes your account, mood events, and listening history. This cannot be undone.
          </p>

          {deleteError && (
            <p style={{ fontSize: "var(--font-xs)", color: "var(--danger)", marginBottom: "var(--space-2)" }}>
              {deleteError}
            </p>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)" }}>
            <label htmlFor="delete-confirm" style={{ fontSize: "var(--font-xs)", color: "var(--text-muted)" }}>
              Type DELETE to confirm
            </label>
            <input
              id="delete-confirm"
              type="text"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="DELETE"
              style={{
                padding: "var(--space-2) var(--space-3)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
                fontSize: "var(--font-sm)",
              }}
            />

            <label htmlFor="delete-password" style={{ fontSize: "var(--font-xs)", color: "var(--text-muted)" }}>
              Password
            </label>
            <input
              id="delete-password"
              type="password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="Enter your password"
              autoComplete="current-password"
              style={{
                padding: "var(--space-2) var(--space-3)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
                fontSize: "var(--font-sm)",
              }}
            />

            <button
              type="submit"
              disabled={deleteConfirm !== "DELETE" || !deletePassword || deleting}
              style={{
                marginTop: "var(--space-2)",
                alignSelf: "flex-start",
                padding: "var(--space-2) var(--space-4)",
                backgroundColor: "var(--danger)",
                color: "#ffffff",
                border: "none",
                borderRadius: "var(--radius)",
                fontSize: "var(--font-xs)",
                fontWeight: "var(--weight-medium)",
                cursor:
                  deleteConfirm !== "DELETE" || !deletePassword || deleting
                    ? "not-allowed"
                    : "pointer",
                opacity:
                  deleteConfirm !== "DELETE" || !deletePassword || deleting ? 0.5 : 1,
              }}
            >
              {deleting ? "Deleting..." : "Delete my account"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default SettingsPage;
