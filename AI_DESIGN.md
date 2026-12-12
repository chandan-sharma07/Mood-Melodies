# AI & Expression Estimation Design

## Blendshapes & Expression Rules
MediaPipe FaceLandmarker (`Frontend/src/features/expression/services/detector.js`, `faceUtils.js`, `constants.js`) runs locally on the `<video>` feed at ~5 fps (`200 ms` interval, `numFaces: 1`, `outputFaceBlendshapes: true`) and inspects 8 blendshape scores:

| Blendshape(s) | Condition (Priority Order) | Expression | Mood Tag |
|---|---|---|---|
| `(mouthSmileLeft + mouthSmileRight) / 2` | `> 0.45` (`THRESHOLD.SMILE`) | `happy` | `happy` |
| `jawOpen` and `browInnerUp` | `jawOpen > 0.45 && browInnerUp > 0.45` | `surprised` | `uplifting` |
| `(mouthFrownLeft + mouthFrownRight) / 2` | `> 0.25` | `sad` | `sad` |
| `(browDownLeft + browDownRight) / 2` | `> 0.30` | `angry` | `angry` |
| Fallback when face detected | Otherwise | `neutral` | `chill` |

When no face is present, `detectExpression` emits `"no_face"`, which is displayed as status and ignored by mood transitions.

## Temporal Stabilization (`MoodEngine`)
`Frontend/src/features/expression/utils/moodEngine.js` keeps a sliding window of recent valid labels:
- **Window size (`getWindowSize`)**: `25` samples (~`5.0 s`) at `sensitivity=10`, `15` samples (~`3.0 s`) at `sensitivity=60`, `8` samples (~`1.6 s`) at `sensitivity=100`.
- **Agreement threshold**: one label must hold at least **60%** of the filled window.
- **Cooldown (`getCooldownSeconds`)**: `60 s` at `sensitivity=10`, `~38 s` at `sensitivity=60`, **`20 s` minimum** at `sensitivity=100`.
- **Manual override** (and `"Wrong mood?"` feedback) skips the cooldown and logs `source: "manual"`.

## Neutral Face Calibration (`calibration.js`)
- Settings captures ~5 fps blendshape samples over **10 seconds** while the user holds a neutral expression.
- Rejects calibration unless a face is detected in at least **80%** (`0.8`) of captured frames.
- Computes the per-blendshape **median** baseline `b` and stores `{ baseline, calibratedAt }` locally in `localStorage` under `mm_calibration_v1`.
- Score normalization: `clamp((s - b) / (1 - b), 0, 1)`, returning `0` when `b >= 0.95` to prevent near-zero division amplification.

## Accuracy Limits & Privacy
- Blendshapes measure surface facial movement, not internal emotional state; resting smiles/frowns, dim light, glasses glare, partial occlusion, or camera angle can cause `"no_face"` or misclassifications.
- Users can correct camera mistakes via `"Wrong mood?"` (Insights shows `"You corrected X of Y camera moods"` once `cameraEvents >= 20`).
- **Privacy**: Both FaceLandmarker inference and calibration execute strictly in the browser; no images, video frames, or raw blendshape vectors ever leave the device.
