# Architecture

## Request and Data Flow
1. **Expression Pipeline (Browser)**: With explicit consent (`mm_camera_enabled`), `useFaceExpression` samples the webcam at ~5 fps, runs self-hosted MediaPipe FaceLandmarker (`/mediapipe/wasm`, `/models/face_landmarker.task`), applies any local neutral baseline (`mm_calibration_v1`), and maps blendshapes to expression labels (`faceUtils.js`).
2. **Stabilization**: `MoodEngine` requires a 60% majority over a sensitivity-scaled window (`8`–`25` samples) and a cooldown (`20`–`60` s) before emitting a camera mood change.
3. **API & Routing**: In production, Vercel serves the React SPA, enforces security headers/CSP (`Frontend/vercel.json`), and rewrites `/api/*` to the Render Express backend so cookies remain first-party (`SameSite=Lax`). Direct cross-origin mode (`VITE_API_URL` + `COOKIE_SAMESITE=none`) is also supported.
4. **Backend Processing**: Express 5 assigns `X-Request-Id`, validates origins/CORS, rate limits endpoints, verifies HS256 JWT cookies against Redis/Mongo `jti` blacklists, validates JSON bodies with Zod, queries MongoDB (`User`, `MoodEvent`, `PlayEvent`, `Blacklist`), and fetches/caches Jamendo tracks.
5. **Offline Queue & Unload**: Failed `/api/events/*` client writes buffer per user in `localStorage` (`eventQueue.js`) and flush when online; tab closes fire `navigator.sendBeacon` to `/api/events/play/:id/end`.

## Tech Stack
| Layer | Stack |
|---|---|
| Frontend | React 19, Vite 8, React Router 7, SCSS tokens, Axios, Recharts, lucide-react, `@mediapipe/tasks-vision`, `@sentry/react` |
| Backend | Node.js 22, Express 5, Mongoose 9, Zod 4, Helmet 8, cors, cookie-parser, bcrypt, jsonwebtoken, express-rate-limit 8, ioredis, `@sentry/node` |
| Persistence & Cache | MongoDB Atlas, Redis (`ioredis`) with in-memory `Map` fallback |
| External Music API | Jamendo v3.0 (`/v3.0/tracks`) |
| Testing & CI | `node:test`, Supertest, `mongodb-memory-server`, Vitest, Playwright, ESLint, GitHub Actions |

## Folder Structure
```text
MoodMelodies/
├── .github/workflows/ci.yml     # CI pipeline (backend, frontend, e2e)
├── Backend/
│   ├── data/curated.json        # Per-mood curated Jamendo track IDs
│   ├── scripts/                 # Maintenance & candidate curation scripts
│   ├── src/
│   │   ├── config/              # env, database, cors, cache, sentry
│   │   ├── controllers/         # auth, event, analytics, jamendo
│   │   ├── middlewares/         # auth, rateLimiters
│   │   ├── models/              # User, MoodEvent, PlayEvent, Blacklist
│   │   ├── routes/              # auth, song, event, analytics routes
│   │   ├── utils/               # analytics, csv, logger, trackBlocklist
│   │   └── validators/          # auth Zod schemas
│   └── tests/                   # Unit tests + integration/
└── Frontend/
    ├── e2e/                     # Playwright E2E spec
    ├── public/models/           # Committed face_landmarker.task
    ├── scripts/                 # copy-mediapipe.mjs (predev/prebuild/pretest:e2e)
    └── src/
        ├── config/              # Sentry config & unit tests
        └── features/
            ├── auth/            # AuthContext, Login, Register, auth.api
            ├── expression/      # webcam, detector, moodEngine, calibration, consent
            ├── home/            # song provider, pages, components, eventQueue
            └── shared/          # Layout, NavRail, MoodBadge, PrivacyPage, apiBase
```
