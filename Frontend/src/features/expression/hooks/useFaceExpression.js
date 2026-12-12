import { useEffect, useRef, useState } from "react";

import { startWebcam, stopWebcam } from "../services/webcam";

import {
  initializeDetector,
  detectExpression,
} from "../services/detector";
import {
  loadCalibration,
  CALIBRATION_CHANGED_EVENT,
} from "../utils/calibration";

const useFaceExpression = (enabled = true) => {
  const videoRef = useRef(null);
  const animationRef = useRef(null);
  const lastSampleRef = useRef(0);
  const baselineRef = useRef(loadCalibration()?.baseline || null);

  const [expression, setExpression] = useState("Loading...");

  useEffect(() => {
    const syncBaseline = () => {
      baselineRef.current = loadCalibration()?.baseline || null;
    };
    syncBaseline();
    window.addEventListener(CALIBRATION_CHANGED_EVENT, syncBaseline);
    return () => {
      window.removeEventListener(CALIBRATION_CHANGED_EVENT, syncBaseline);
    };
  }, []);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    let stream = null;
    let cancelled = false;

    const run = async () => {
      try {
        // 1. Start Webcam
        stream = await startWebcam(videoRef);
        if (cancelled) {
          stopWebcam(stream);
          return;
        }

        // 2. Initialize MediaPipe
        await initializeDetector();
        if (cancelled) {
          stopWebcam(stream);
          return;
        }

        // 3. Detection Loop (~5 fps / ~200ms)
        const SAMPLE_INTERVAL_MS = 200;
        const detect = (timestamp) => {
          if (cancelled) return;
          if (!lastSampleRef.current || timestamp - lastSampleRef.current >= SAMPLE_INTERVAL_MS) {
            lastSampleRef.current = timestamp;
            detectExpression(
              videoRef.current,
              setExpression,
              baselineRef.current
            );
          }

          animationRef.current =
            requestAnimationFrame(detect);
        };

        animationRef.current = requestAnimationFrame(detect);
      } catch (error) {
        console.error(error);
        if (!cancelled) {
          setExpression("Camera error");
        }
      }
    };

    run();

    return () => {
      cancelled = true;
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }

      stopWebcam(stream);
    };
  }, [enabled]);

  return {
    videoRef,
    expression: enabled ? expression : "Camera disabled",
  };
};

export default useFaceExpression;
