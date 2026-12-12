import { FilesetResolver, FaceLandmarker } from "@mediapipe/tasks-vision";

import {
  WASM_PATH,
  MODEL_PATH,
  FACE_OPTIONS,
} from "../utils/constants";

import { getExpression } from "../utils/faceUtils";

let faceLandmarker = null;

// -----------------------------
// Initialize MediaPipe
// -----------------------------
export const initializeDetector = async () => {
  const vision = await FilesetResolver.forVisionTasks(WASM_PATH);

  faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: MODEL_PATH,
    },
    ...FACE_OPTIONS,
  });

  return faceLandmarker;
};

// -----------------------------
// Detect Raw Blendshapes
// -----------------------------
export const detectBlendShapes = (videoElement) => {
  if (!faceLandmarker) return null;

  if (!videoElement || videoElement.readyState !== 4) {
    return null;
  }

  const results = faceLandmarker.detectForVideo(
    videoElement,
    performance.now()
  );

  if (!results.faceBlendshapes || results.faceBlendshapes.length === 0) {
    return null;
  }

  return results.faceBlendshapes[0].categories;
};

// -----------------------------
// Detect Face Expression
// -----------------------------
export const detectExpression = (
  videoElement,
  setExpression,
  baseline = null
) => {
  if (!faceLandmarker) return;

  if (!videoElement || videoElement.readyState !== 4) {
    return;
  }

  const blendShapes = detectBlendShapes(videoElement);
  if (!blendShapes) {
    setExpression("no_face");
    return;
  }

  const expression = getExpression(blendShapes, baseline);
  setExpression(expression);
};