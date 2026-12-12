# Implementation Phases

## Batch 1 — Core Security & Input Hardening
- **Phase 1**: Removed `req.body` logging (`auth.controllers.js`) and deleted unused song upload/CRUD stack (`multer`, `node-id3`, `@imagekit/nodejs`, upload middlewares/routes).
- **Phase 2**: Extracted exact-origin CORS allowlist (`Backend/src/config/cors.js`, comma-separated `CLIENT_URL`, localhost allowed only when `NODE_ENV !== "production"`, `403` JSON for disallowed origins).
- **Phase 3**: Added `zod` schemas (`auth.validators.js`) rejecting non-string NoSQL objects, unified login `401` with constant dummy-hash `bcrypt.compare`, bumped bcrypt cost to `12`, normalized email schema + `normalize-emails.js`, and wired Frontend `minLength={8}` + server error display.
- **Phase 4–5**: Upgraded dependencies (Mongoose `>= 9.13.4`, backend `npm audit` clean), verified checks, updated docs.

## Batch 2 — Sessions, Bounds, Jamendo, MediaPipe & Proxy
- **Phase 1**: Signed JWTs with UUID `jti`, verified JWT `HS256` before blacklist lookups (`bl:<jti>` Redis + TTL `Blacklist` collection), wrote `drop-old-blacklist.js`.
- **Phase 2**: Split rate limiting (`loginLimiter` 10/15m IP+email `skipSuccessfulRequests`, `registerLimiter` 5/hr IP, general `restLimiter` 300/15m using `ipKeyGenerator`).
- **Phase 3**: Aligned `SUPPORTED_MOODS`, bounded event strings/durations, added 5000/day caps, strict history ISO/366-day validation, streaming CSV export (`50k`/type), and CSV formula escaping.
- **Phase 4**: Removed hardcoded Jamendo IDs and fake `FALLBACK_CATALOG`; added 3-attempt timeout, single-flight, 15m/24h cache, `authMiddleware` on `/stream`, and Retry UI.
- **Phase 5–6**: Self-hosted MediaPipe WASM + committed `face_landmarker.task`, added enforcing CSP + security headers in `vercel.json`, user-scoped offline queue, and Vercel `/api/(.*)` proxy (`COOKIE_SAMESITE=lax`, `trust proxy 2`).
- **Phase 7**: Verified final Batch 2 checks.

## Batch 3 — Reliability, CI, Privacy, Calibration, Music & Docs
- **Phase 0–1**: Removed `brag-output-*`, gated Google DNS (`USE_GOOGLE_DNS`), removed localhost from CSP, added Zod env boot check (`env.js`), `/health`, `/ready`, JSON logger with redaction, `X-Request-Id`, global error handler, and graceful `SIGTERM`/`SIGINT` shutdown.
- **Phase 2–3**: Added Supertest + `mongodb-memory-server` integration tests, Playwright E2E, GitHub Actions CI, Dependabot, and clean ESLint compliance.
- **Phase 4–5**: Added privacy-scrubbed `@sentry/node` & `@sentry/react`, `DELETE /api/auth/me`, public `/privacy` page, and explicit opt-in camera consent panel.
- **Phase 6–8**: Added `"Wrong mood?"` (`correctedTo` + `cameraAccuracy`), 10s neutral face calibration, Jamendo candidate curation script, curated 70/30 mix + Creative Commons `"License"` link, 1h cached skip-rate blocklist, and repository docs.
