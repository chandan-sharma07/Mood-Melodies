# Testing Overview

## Automated Coverage
- **Backend Unit Tests (`npm --prefix Backend test`, `node:test`)**: 76 tests across 24 suites covering:
  - Env Zod validation (`env.js`), structured logger key redaction (`logger.js`), Sentry scrubber (`sentry.js`), and error/readiness handlers (`app.js`).
  - CORS exact-origin helper (`cors.js`), auth Zod schemas & dummy bcrypt timing (`auth.validators.js`), `jti` signing/blacklist timing/middleware order (`auth.middlewares.js`), and IP+email `loginLimiter` (`rateLimiters.js`).
  - Event caps/dates (`event.controllers.js`), CSV formula sanitization & streaming export (`csv.utils.js`), timezone-aware analytics helpers & `computeCameraAccuracy` (`analytics.utils.js`).
  - Jamendo filtering, multi-attempt upstream/stale cache, single-flight, `curated.json` 70/30 mixing (`jamendo.controller.js`), and skip-rate blocklist thresholds (`trackBlocklist.utils.js`).
- **Backend Integration Tests (`npm --prefix Backend run test:integration`, Supertest + `mongodb-memory-server`)**: 10 tests covering register -> login -> get-me -> logout -> 401, 11th failed login -> 429, CORS rejection, cross-user event isolation, event/history bounds, CSV formula escaping, `/api/events/me` deletion, analytics summary & `cameraAccuracy`, `PATCH /api/events/mood/:id/correct`, and `DELETE /api/auth/me`.
- **Frontend Unit Tests (`npm --prefix Frontend test`, Vitest)**: 42 tests across 7 files covering `moodEngine.js`, `calibration.js` + `faceUtils.js`, `cameraConsent.js`, `insights.utils.js`, `eventQueue.js`, `apiBase.js`, and `sentry.js`.
- **Frontend E2E Tests (`npm --prefix Frontend run test:e2e`, Playwright Chromium)**: 1 end-to-end flow with fake media stream flags and mocked `/api/**` routes: login -> Listen queue + License link -> manual override triggers new `/api/songs/stream` -> Insights renders -> History export link present.
- **CI (`.github/workflows/ci.yml`)**: Runs Backend unit + integration + `npm audit --omit=dev --audit-level=high`, Frontend lint + unit + build, and Playwright E2E on push and pull requests.

## Not Covered by Automated Tests
- Live Jamendo HTTP requests (`curate-candidates.mjs` and production network failures/quotas).
- Live MongoDB Atlas connectivity, Redis server failovers, and Render cold-start timing.
- Real physical webcam detection accuracy across varied lighting, hardware, and browsers.
- Live Sentry event ingestion with an active DSN.
