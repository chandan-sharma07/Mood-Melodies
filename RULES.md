# Project Rules & Constraints

## Allowed vs. Avoided Libraries
- **Backend Use**: `express`, `mongoose`, `zod`, `helmet`, `cors`, `cookie-parser`, `bcrypt`, `jsonwebtoken`, `express-rate-limit` (with `ipKeyGenerator`), `ioredis`, `@sentry/node`, `dotenv`.
- **Frontend Use**: `react`, `react-dom`, `react-router-dom`, `axios`, `recharts`, `lucide-react`, `@mediapipe/tasks-vision` (pinned `0.10.35`, self-hosted WASM), `@sentry/react`, `sass`.
- **Avoid**: File upload/media ID3/cloud image SDKs (`multer`, `node-id3`, `@imagekit/nodejs` — removed), client-side date/time dependencies (use native `Intl.DateTimeFormat` + pure UTC helpers), `localStorage` auth tokens, and CDN script loading of MediaPipe assets.

## Validation Rule
- Every HTTP request body MUST pass a `zod` schema before reaching Mongoose (`auth.validators.js`, `event.controllers.js`).
- Auth string inputs must reject non-string values (`{"$regex": ...}`) with HTTP `400`.
- Query ranges (`analytics.controllers.js`, `event.controllers.js`) must also validate through `zod` and strict calendar ISO checks.
- Environment variables are validated via `zod` at startup (`Backend/src/config/env.js`); missing `MONGO_URI`, short/missing `JWT_SECRET` (< 32 chars), or missing `CLIENT_URL` in production prints only variable names and rules and exits `1`.

## Error Handling Rules
- Always return JSON with a `message` string (`{ "message": "..." }`).
- Never return stack traces, Mongo/driver errors, or raw internal `error.message` to clients.
- Unknown routes return JSON `404`; malformed JSON returns `400`; payloads over `10kb` return `413`; unhandled errors return `500 { message: "Something went wrong" }`.
- Server logs use structured JSON (`Backend/src/utils/logger.js`) with recursive key redaction for `password`, `token`, `cookie`, and `authorization`. Do not use `console.log`/`console.error` in `Backend/src`.
- Sentry `beforeSend` scrubbers drop request bodies, cookies, headers, user PII (backend), query strings, and browser noise (frontend).

## Privacy Rules for Camera & Data
- Never enable or open the webcam automatically on first load; require clicking `"Enable camera"` (`mm_camera_enabled` defaults to `false`).
- Process all video frames and MediaPipe inference strictly in the browser; never upload images, frames, or raw blendshape vectors.
- Per-user neutral calibration stays in browser `localStorage` (`mm_calibration_v1`).
- Use exact CORS origins from `CLIENT_URL` (no wildcard `*.vercel.app`).
- Verify HS256 JWT signatures before touching MongoDB or Redis blacklists.
