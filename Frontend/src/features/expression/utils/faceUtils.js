import { THRESHOLD } from "./constants";
import { applyBaseline } from "./calibration";


export const getScore = (blendShapes, name) => {
  return (
    blendShapes.find((shape) => shape.categoryName === name)?.score || 0
  );
};

export const getExpression = (blendShapes, baseline = null) => {
  const adjusted = baseline ? applyBaseline(blendShapes, baseline) : blendShapes;

  const smile =
    (getScore(adjusted, "mouthSmileLeft") +
      getScore(adjusted, "mouthSmileRight")) / 2;

  const mouthOpen = getScore(adjusted, "jawOpen");

  const browUp = getScore(adjusted, "browInnerUp");

  const frown =
    (getScore(adjusted, "mouthFrownLeft") +
      getScore(adjusted, "mouthFrownRight")) / 2;

  const browDown =
    (getScore(adjusted, "browDownLeft") +
      getScore(adjusted, "browDownRight")) / 2;

  // -------- Expressions --------
  if (smile > THRESHOLD.SMILE) {
    return "happy";
  }

  if (mouthOpen > THRESHOLD.MOUTH_OPEN && browUp > THRESHOLD.BROW_UP) {
    return "surprised";
  }

  if (frown > 0.25) {
    return "sad";
  }

  if (browDown > 0.30) {
    return "angry";
  }

  return "neutral";
};

export const EXPRESSION_MOOD_MAP = {
  happy: "happy",
  surprised: "uplifting",
  sad: "sad",
  angry: "angry",
  neutral: "chill",
};

export const EXPRESSION_DISPLAY = {
  happy: "Happy",
  surprised: "Surprised",
  sad: "Sad",
  angry: "Angry",
  neutral: "Neutral",
  no_face: "No face in frame",
};

export const expressionToMoodTag = (expression) => {
  if (!expression) return "happy";
  return EXPRESSION_MOOD_MAP[expression] || "happy";
};