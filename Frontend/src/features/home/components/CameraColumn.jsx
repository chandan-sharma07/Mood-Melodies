import { useContext, useEffect, useState } from "react";
import useFaceExpression from "../../expression/hooks/useFaceExpression";
import { SongContext } from "../song.context";
import MoodBadge from "../../shared/components/MoodBadge";

const CameraColumn = () => {
  const {
    processFaceDetection,
    currentMood,
    setCurrentMood,
    correctCurrentMood,
    lastCameraMoodId,
    cameraEnabled,
    setCameraEnabled,
  } = useContext(SongContext);

  const [correctOpen, setCorrectOpen] = useState(false);

  const { videoRef, expression } = useFaceExpression(cameraEnabled);

  useEffect(() => {
    if (!cameraEnabled) return;
    if (!expression || expression === "Loading..." || expression.startsWith("Camera")) return;
    if (processFaceDetection) {
      processFaceDetection(expression);
    }
  }, [expression, processFaceDetection, cameraEnabled]);

  const isNoFace = !cameraEnabled || expression === "no_face" || expression === "Loading..." || expression.startsWith("Camera");
  const statusText = !cameraEnabled
    ? "Camera off"
    : isNoFace
    ? "No face in frame"
    : "Face detected";

  const supportedMoods = ["happy", "sad", "angry", "chill", "uplifting"];

  return (
    <div className="camera-column-card">
      {/* Camera Preview Card */}
      <div
        style={{
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius)",
          padding: "var(--space-3)",
        }}
      >
        <div
          style={{
            fontSize: "var(--font-xs)",
            fontWeight: "var(--weight-medium)",
            color: "var(--text-muted)",
            marginBottom: "var(--space-2)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span>Camera</span>
          <span style={{ color: isNoFace ? "var(--text-muted)" : "var(--accent)" }}>
            {statusText}
          </span>
        </div>

        <div
          style={{
            width: "100%",
            height: "160px",
            backgroundColor: "var(--bg)",
            borderRadius: "var(--radius)",
            overflow: "hidden",
            position: "relative",
            border: "1px solid var(--border)",
          }}
        >
          {cameraEnabled ? (
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                display: "block",
              }}
            />
          ) : (
            <div
              style={{
                width: "100%",
                height: "100%",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "var(--space-2)",
                color: "var(--text-muted)",
                fontSize: "var(--font-xs)",
                padding: "var(--space-3)",
                textAlign: "center",
              }}
            >
              <p style={{ margin: 0, lineHeight: 1.4 }}>
                Your video is processed in this browser and never uploaded.
              </p>
              <button
                type="button"
                onClick={() => setCameraEnabled(true)}
                style={{
                  padding: "6px 12px",
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-contrast)",
                  border: "none",
                  borderRadius: "var(--radius)",
                  fontSize: "var(--font-xs)",
                  fontWeight: "var(--weight-medium)",
                  cursor: "pointer",
                }}
              >
                Enable camera
              </button>
            </div>
          )}
        </div>

        {/* Current Mood */}
        <div
          style={{
            marginTop: "var(--space-3)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "var(--space-2)",
          }}
        >
          <span style={{ fontSize: "var(--font-xs)", color: "var(--text-muted)" }}>
            Current mood
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
            {lastCameraMoodId && (
              <button
                type="button"
                onClick={() => setCorrectOpen((prev) => !prev)}
                style={{
                  background: "none",
                  border: "none",
                  padding: 0,
                  color: "var(--text-muted)",
                  fontSize: "var(--font-xs)",
                  textDecoration: "underline",
                  cursor: "pointer",
                }}
              >
                Wrong mood?
              </button>
            )}
            <MoodBadge mood={currentMood} />
          </div>
        </div>

        {correctOpen && lastCameraMoodId && (
          <div style={{ marginTop: "var(--space-2)" }}>
            <label
              htmlFor="correct-mood-select"
              style={{
                display: "block",
                fontSize: "var(--font-xs)",
                color: "var(--text-muted)",
                marginBottom: "var(--space-1)",
              }}
            >
              Correct detected mood
            </label>
            <select
              id="correct-mood-select"
              aria-label="Correct detected mood"
              value=""
              onChange={(e) => {
                const chosen = e.target.value;
                if (!chosen) return;
                setCorrectOpen(false);
                correctCurrentMood(chosen);
              }}
              style={{
                width: "100%",
                padding: "var(--space-2)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius)",
                fontSize: "var(--font-xs)",
                cursor: "pointer",
              }}
            >
              <option value="" disabled>
                Choose the actual mood...
              </option>
              {supportedMoods.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Manual Override Select */}
        <div style={{ marginTop: "var(--space-3)" }}>
          <label
            htmlFor="mood-select"
            style={{
              display: "block",
              fontSize: "var(--font-xs)",
              color: "var(--text-muted)",
              marginBottom: "var(--space-1)",
            }}
          >
            Manual override
          </label>
          <select
            id="mood-select"
            value={currentMood}
            onChange={(e) => setCurrentMood(e.target.value)}
            style={{
              width: "100%",
              padding: "var(--space-2)",
              backgroundColor: "var(--surface)",
              color: "var(--text)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius)",
              fontSize: "var(--font-sm)",
              cursor: "pointer",
            }}
          >
            {supportedMoods.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Disclaimers */}
      <div
        style={{
          padding: "var(--space-3)",
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius)",
          fontSize: "var(--font-xs)",
          color: "var(--text-muted)",
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-2)",
          lineHeight: 1.4,
        }}
      >
        <p style={{ margin: 0 }}>
          Expression is estimated from facial movement. It is a guess, not a measure of how you feel.
        </p>
        <p style={{ margin: 0 }}>
          Video stays in your browser. Nothing is uploaded.
        </p>
      </div>
    </div>
  );
};

export default CameraColumn;
