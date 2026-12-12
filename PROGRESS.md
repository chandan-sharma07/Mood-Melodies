# Progress Log

## Completed
- **Batch 1 — Hardening Foundation**: Removed upload/CRUD song code & `ImageKit`/`multer`/`node-id3`, removed sensitive logging, locked down exact CORS origins, added Zod auth validation + bcrypt cost 12 + timing-safe login failures, resolved high/critical backend audit vulnerabilities.
- **Batch 2 — Auth, Bounds, Streaming & Hosting**: Migrated JWT revocation to `jti` + TTL `Blacklist`, split rate limiters (`ipKeyGenerator`), bounded event inputs + daily caps + streaming formula-safe CSV export, hardened Jamendo (`JAMENDO_CLIENT_ID`, 3-attempt timeout, single-flight, 15m/24h cache, no fake fallbacks), self-hosted MediaPipe + enforcing CSP, and deployed same-site Vercel `/api/(.*)` proxy (`trust proxy 2`).
- **Batch 3 — Reliability, Privacy, Calibration, Tracks & Docs**:
  - Added startup Zod env validation (`env.js`), structured JSON logger, `/health` & `/ready`, global error handler, and `SIGTERM`/`SIGINT` graceful shutdown.
  - Added Supertest + `mongodb-memory-server` integration tests, Playwright E2E, ESLint cleanups, GitHub Actions CI, and Dependabot.
  - Added scrubbed `@sentry/node` & `@sentry/react`, `DELETE /api/auth/me`, public `/privacy` notice, and opt-in camera consent panel.
  - Added `"Wrong mood?"` camera feedback, `cameraAccuracy` insights note, 10s local neutral calibration (`calibration.js`), Jamendo candidate curation script, 70/30 curated + discovery mixer, License attribution links, skip-rate blocklist aggregation, and repo documentation.

## Pending / Operational Follow-Ups
- Run `node Backend/scripts/curate-candidates.mjs` locally with a valid `JAMENDO_CLIENT_ID`, review `Backend/data/candidates/candidates.md`, and populate track IDs into `Backend/data/curated.json` (currently shipped empty).
- Optionally configure live `SENTRY_DSN`, `VITE_SENTRY_DSN`, and `VITE_CONTACT_EMAIL` in Render/Vercel environment variables (and add the Sentry ingest host to `Frontend/vercel.json` `connect-src` if enabling frontend Sentry).
