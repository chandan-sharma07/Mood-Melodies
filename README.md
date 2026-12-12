# Mood Melodies

Plays music that matches your facial expression. The camera runs in your browser, a mood is estimated from facial movement, and tracks for that mood stream from Jamendo. Every mood change and every play is saved, so the Insights page shows what you actually listen to and when.

**Live demo:** https://mood-melodies-pi.vercel.app

The backend runs on a free tier, so the first request after a quiet period can take up to a minute.

![Camera estimate changes the mood and the playlist](screenshots/demo.gif)

**No camera?** Choose a mood manually on the Listen page. To see the analytics without waiting days for data, log in with the demo account (seeded with 30 days of sample events):

- Email: `demo@moodmelodies.com`
- Password: `demo1234`

[Features](#features) · [Tech stack](#tech-stack) · [Documentation](#documentation) · [How mood estimation works](#how-mood-estimation-works) · [Privacy and security](#privacy-and-security) · [Limitations](#limitations) · [Architecture](#architecture) · [Data model](#data-model) · [API](#api-endpoints) · [Run locally](#run-locally) · [Tests](#tests) · [Deployment](#deployment) · [Troubleshooting](#troubleshooting)

## Documentation
- [PRD.md](PRD.md) — Problem statement, users, V1 scope, non-goals
- [ARCHITECTURE.md](ARCHITECTURE.md) — System data flow, tech stack, folder structure
- [DATABASE.md](DATABASE.md) — MongoDB collections, fields, indexes
- [API.md](API.md) — Endpoints, auth, Zod limits, error shapes
- [DESIGN.md](DESIGN.md) — Light/dark color tokens, typography, spacing
- [RULES.md](RULES.md) — Approved libraries, validation, error handling, camera privacy rules
- [AI_DESIGN.md](AI_DESIGN.md) — Blendshapes, thresholds, sliding window, cooldown, calibration
- [PHASES.md](PHASES.md) — Hardening and feature batches (Batches 1–3)
- [DECISIONS.md](DECISIONS.md) — Architectural and engineering decision records
- [TESTING.md](TESTING.md) — Automated coverage and uncovered areas
- [PROGRESS.md](PROGRESS.md) — Completed work and operational follow-ups
- [CLAUDE.md](CLAUDE.md) — Commands, repository conventions, and guardrails

---

## Features

- **In-browser expression estimation.** MediaPipe FaceLandmarker runs as WebAssembly in the browser (self-hosted under `/mediapipe/wasm` and `/models/face_landmarker.task`, SHA-256 `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`). Camera access requires an explicit "Enable camera" click, and video frames never leave the device.
- **Stable mood changes & calibration.** A sliding window + cooldown decides mood transitions, with optional 10-second neutral-face calibration stored in browser `localStorage` (`mm_calibration_v1`).
- **Five moods:** `happy`, `sad`, `angry`, `chill` (neutral) and `uplifting` (surprised).
- **Manual override & feedback.** Override mood manually or click "Wrong mood?" on a camera mood to log a correction (`PATCH /api/events/mood/:id/correct`) and switch immediately.
- **Curated + discovery streaming & license links.** Jamendo tracks combine optional curated tracks (`Backend/data/curated.json`) with discovery results, exclude tracks exceeding skip-rate thresholds, and link to each track's Creative Commons license.
- **Event logging.** Mood changes (`MoodEvent`) and plays with listen time and skip behaviour (`PlayEvent`) are saved per user. Failed requests wait in a user-scoped `localStorage` queue and flush when online. `navigator.sendBeacon` ends the current play when the tab closes.
- **Insights page** (`/insights`): tracks played, listening time, most frequent mood, skip rate, mood distribution, a 7 by 24 weekday and hour grid, daily listening, skip rate by mood, top artists, and camera correction accuracy (shown once `cameraEvents >= 20`).
- **History page** (`/history`): paginated tables, date filters, formula-safe CSV export, and a "Delete my data" action.
- **Settings & Privacy:** autoplay, sensitivity, timezone, camera toggle, neutral calibration, `/privacy` notice, and self-serve account deletion (`DELETE /api/auth/me`).

## Tech stack

| Area | Tools |
|---|---|
| Frontend | React 19, Vite 8, SCSS (design tokens), react-router-dom, Recharts, lucide-react, `@sentry/react` |
| Backend | Node.js 22, Express 5, Mongoose 9, zod, helmet, express-rate-limit, `@sentry/node` |
| Data | MongoDB Atlas, Redis (optional, in-memory fallback) |
| Face estimation | `@mediapipe/tasks-vision` (WASM, self-hosted in browser) |
| Music | Jamendo API v3.0 |
| Tests & CI | `node:test`, Supertest, `mongodb-memory-server`, Vitest, Playwright, GitHub Actions |
| Hosting | Vercel (frontend + `/api/*` proxy), Render (backend) |

## How mood estimation works

1. The webcam feed is sampled about 5 times per second.
2. MediaPipe returns facial blendshape scores for each sample. These are mapped to an expression label:

   | Facial movement | Label | Mood tag |
   |---|---|---|
   | Smile | happy | `happy` |
   | Frown | sad | `sad` |
   | Brows pulled down | angry | `angry` |
   | Relaxed face | neutral | `chill` |
   | Mouth open, brows up | surprised | `uplifting` |

3. Labels go into a sliding window. The mood changes only if one label holds at least 60% of the window.
4. Automatic changes are at least 20 seconds apart. The sensitivity setting shortens or lengthens both the window and this cooldown.
5. "No face in frame" is shown as a status. It never changes the mood and is never logged.
6. A mood is logged only when the stable mood changes or the user overrides it, never on page load.

The logic lives in `Frontend/src/features/expression/utils/moodEngine.js` as pure functions with no React, so it can be unit tested.

## Design decisions

- **Events live in their own collections.** The first version pushed every mood into an array on the user document. That loaded and saved the whole document on every log and grew without limit. `MoodEvent` and `PlayEvent` are indexed by user and time instead.
- **A mood change needs agreement, not one frame.** Without the window and cooldown, a blink or a lost face reloaded the playlist.
- **Plain POST instead of WebSocket.** Data only flows from the client to the server, so there is nothing to push. A retry queue and `sendBeacon` cover flaky connections and tab closes.
- **Timezone-aware analytics.** Events are stored in UTC. The weekday and hour grid is grouped with `$dateToParts` in the user's IANA timezone, so "evening" means the user's evening.
- **Jamendo results are cached for 15 minutes per mood** (Redis, or an in-memory Map when Redis is not configured). A mood change does not always cost an API call.
- **Plain UI on purpose.** One accent colour, system font, 1px borders, tables instead of cards, no emoji. Colours are CSS variables in `Frontend/src/styles/tokens.scss`, with a dark theme through `prefers-color-scheme`.

## Privacy and security

- Video is processed in the browser after explicit consent ("Enable camera") and never uploaded. Calibration stays in browser `localStorage` (`mm_calibration_v1`). The server stores only account records, mood labels, track details, and timestamps. See [RULES.md](RULES.md) and `/privacy`.
- Users can export all their events as formula-safe CSV, delete event history (`/history`), or permanently delete their account and all events (`/settings`).
- Passwords are hashed with bcrypt (cost `12` for new accounts). The `HS256` JWT (with UUID `jti`) is stored in an `httpOnly` cookie and verified before checking the Redis/Mongo blacklist on logout or account deletion.
- `helmet`, in-memory `express-rate-limit` v8 with `ipKeyGenerator` (`10` failed logins / `15 min` per `IP+email`, `10` failed deletes / `15 min` per `IP+user`, `5` registrations / `hr` per IP, `300` general requests / `15 min`), exact `CLIENT_URL` CORS allowlist, and `zod` validation on every request body.
- Error responses return JSON `{ "message": "..." }` with no stack traces; optional Sentry reporting scrubs bodies, cookies, headers, and query strings.

## Limitations

- **Facial movement is a rough proxy.** The app estimates surface expressions from facial movement. It does not measure how you feel.
- **Lighting and angle matter.** Dim light, low-resolution webcams, glasses glare, hands over the face or a tilted head can make the detector report "No face in frame".
- **Catalog.** Music comes from Jamendo's Creative Commons catalog. Genres and tag accuracy vary by track.
- **In-memory rate limiting.** Rate-limit counters live in Node memory for a single backend instance and reset on restart.
- **Cold starts.** The free backend tier sleeps when idle. The app shows a "Server is starting" message after a few seconds of waiting.

---

## Architecture

```mermaid
flowchart TD
    subgraph Browser["Client (React 19 + Vite)"]
        Cam["Webcam video stream"]
        MP["MediaPipe FaceLandmarker (WASM)"]
        Engine["moodEngine (majority window + cooldown)"]
        Player["HTML5 audio player"]
        Queue["Offline event queue (localStorage)"]
        UI["Pages: Listen, Insights, History, Settings"]
    end

    subgraph Server["Backend (Express 5 on Render)"]
        Security["Helmet, rate limiting, cookie parser"]
        AuthMid["JWT auth middleware"]
        AuthCtrl["Auth controller"]
        EventCtrl["Event controller"]
        AnalyticsCtrl["Analytics aggregations"]
        JamendoCtrl["Jamendo controller (15 min cache, shuffle)"]
    end

    subgraph Data["Data stores and external services"]
        Mongo[("MongoDB Atlas: Users, MoodEvents, PlayEvents")]
        Cache[("Redis or in-memory Map")]
        JamendoAPI["Jamendo API"]
    end

    Cam --> MP
    MP --> Engine
    Engine --> UI
    UI --> Player
    UI --> Queue

    Player -.->|POST /api/events/play| EventCtrl
    Queue -.->|POST /api/events/*| EventCtrl
    UI -.->|GET /api/analytics/summary| AnalyticsCtrl
    Engine -.->|GET /api/songs/stream| JamendoCtrl

    Security --> AuthMid
    AuthMid --> AuthCtrl
    AuthMid --> EventCtrl
    AuthMid --> AnalyticsCtrl
    JamendoCtrl --> JamendoAPI

    AuthCtrl --> Mongo
    EventCtrl --> Mongo
    AnalyticsCtrl --> Mongo
    JamendoCtrl --> Cache
```

## Data model

```mermaid
erDiagram
    User ||--o{ MoodEvent : "logs"
    User ||--o{ PlayEvent : "generates"

    User {
        ObjectId _id PK
        string username
        string email UK
        string password
        Date createdAt
        Date updatedAt
    }

    MoodEvent {
        ObjectId _id PK
        ObjectId user FK
        string mood "happy | sad | angry | chill | uplifting"
        string source "camera | manual"
        string correctedTo "nullable mood"
        Date createdAt "index: user 1, createdAt -1"
    }

    PlayEvent {
        ObjectId _id PK
        ObjectId user FK
        string trackId
        string title
        string artist
        string mood
        Date startedAt "index: user 1, startedAt -1"
        number secondsListened
        number durationSeconds
        string endedBy "completed | skipped | switched | closed"
    }

    Blacklist {
        ObjectId _id PK
        string jti UK
        Date expiresAt "TTL index (expireAfterSeconds: 0)"
    }
```

A play counts as skipped when the user moves to another track before 30 seconds have been listened to. See [DATABASE.md](DATABASE.md) for all schema constraints.

## API endpoints

All endpoints except `/health`, `/ready`, register, login, and logout need the auth cookie. See [API.md](API.md) for schemas and validation limits.

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/health` | Process liveness probe (`200 { status: "ok" }`). |
| `GET` | `/ready` | Database readiness probe (`200` or `503`). |
| `POST` | `/api/auth/register` | Create an account (`username`, `email`, `password`). |
| `POST` | `/api/auth/login` | Check credentials and set the `token` httpOnly cookie. |
| `POST` | `/api/auth/logout` | Clear the cookie and blacklist the active `jti`. |
| `GET` | `/api/auth/get-me` | Current user, with totals computed from events. |
| `DELETE` | `/api/auth/me` | Verify password, delete user + events, blacklist `jti`, clear cookie. |
| `POST` | `/api/events/mood` | Log a mood change (`mood`, `source`). |
| `PATCH` | `/api/events/mood/:id/correct` | Set `correctedTo` on a camera-detected mood event. |
| `POST` | `/api/events/play` | Log the start of a track (`trackId`, `title`, `artist`, `mood`, `durationSeconds`). |
| `POST` | `/api/events/play/:id/end` | Finish a play (`secondsListened`, `endedBy`). Works with `sendBeacon`. |
| `GET` | `/api/events/history` | Paginated history (`type=mood\|play`, `from`, `to`, `page`, `limit`). |
| `GET` | `/api/events/export` | Stream all user events as CSV (with `CorrectedTo`). |
| `DELETE` | `/api/events/me` | Delete all of the user's events (`confirm=true`). |
| `GET` | `/api/analytics/summary` | Aggregated stats (`range=7d\|30d\|90d`, `tz=<IANA>`), including `cameraAccuracy`. |
| `GET` | `/api/songs/stream` | Tracks for a mood (auth required, 15m/24h discovery + curated mix + blocklist). |

The summary response contains `totals`, `moodDistribution`, `moodByHour`, `dailyListening`, `skipRateByMood`, `topArtists`, and `cameraAccuracy`.

## Project structure

```
Mood Melodies
├── Backend
│   ├── src
│   │   ├── config          database, cache (Redis or memory), cors
│   │   ├── controllers     auth, events, analytics, jamendo
│   │   ├── middlewares     auth
│   │   ├── models          User, MoodEvent, PlayEvent
│   │   ├── routes
│   │   ├── validators      auth
│   │   └── app.js
│   ├── scripts             migrate-mood-history.js, normalize-emails.js, seed-demo-data.js
│   └── .env.example
└── Frontend
    ├── src
    │   ├── features
    │   │   ├── expression  camera hook, detector, moodEngine
    │   │   └── home        player, queue, pages
    │   └── styles          tokens.scss
    └── .env.example
```

## Environment variables

### Backend (`Backend/.env`)

| Variable | Description | Example |
|---|---|---|
| `PORT` | Local server port | `3000` |
| `MONGO_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/moodmelodies` |
| `JWT_SECRET` | Secret used to sign tokens (minimum 32 chars) | a long random 32+ char string |
| `CLIENT_URL` | Comma-separated list of allowed frontend origins for CORS (required in production) | `http://localhost:5173,https://mood-melodies-pi.vercel.app` |
| `JAMENDO_CLIENT_ID` | Client ID from developer.jamendo.com | `your_jamendo_client_id` |
| `SENTRY_DSN` | Optional Sentry DSN for scrubbed backend error reporting | `https://...@sentry.io/...` |
| `REDIS_HOST` | Optional Redis host. The in-memory Map is used when absent | `127.0.0.1` |
| `REDIS_PORT` | Optional Redis port (defaults to `6379`) | `6379` |
| `REDIS_PASSWORD` | Optional Redis password | `your_redis_password` |
| `NODE_ENV` | `development`, `test`, or `production` | `development` |
| `COOKIE_SAMESITE` | `lax` for Vercel proxy (default); `none` only for direct cross-origin mode | `lax` |
| `USE_GOOGLE_DNS` | `true` only on networks whose DNS blocks MongoDB SRV lookups | `false` |

### Frontend (`Frontend/.env`)

| Variable | Description | Example |
|---|---|---|
| `VITE_API_URL` | Optional direct backend URL; leave empty to use `/api` proxy | `""` |
| `VITE_SENTRY_DSN` | Optional Sentry DSN (requires ingest host in `vercel.json` CSP if set) | `""` |
| `VITE_CONTACT_EMAIL` | Optional contact email displayed on `/privacy` | `""` |

Restart the Vite dev server after changing a `VITE_` variable.

## Run locally

**Prerequisites:** Node.js 18 or newer, a MongoDB instance (local or Atlas) and a free Jamendo client ID.

```bash
# Backend
cd Backend
cp .env.example .env      # fill in the values
npm install
npm run dev

# Frontend (second terminal)
cd Frontend
cp .env.example .env
npm install
npm run dev
```

Open http://localhost:5173 and allow camera access when asked.

**Sample data:** to fill a demo user with 30 days of events so Insights has something to show:

```bash
cd Backend
npm run seed:demo
```

**Existing data from the first version:** if you have old entries in `User.moodHistory`, copy them into `MoodEvent` once (safe to run again):

```bash
cd Backend
node scripts/migrate-mood-history.js
```

## Tests

```bash
cd Backend && npm test                  # node:test unit tests
cd Backend && npm run test:integration  # Supertest + mongodb-memory-server
cd Frontend && npm run lint             # ESLint
cd Frontend && npm test                 # Vitest unit tests
cd Frontend && npm run test:e2e         # Playwright (Chromium with fake media stream)
```

See [TESTING.md](TESTING.md) for full details of covered suites and manual operational boundaries.

## Deployment

- **Frontend (Vercel):** `Frontend/vercel.json` proxies `/api/(.*)` to the Render backend and enforces security headers (`Content-Security-Policy`, `Permissions-Policy`, `X-Content-Type-Options`, `Referrer-Policy`). Leave `VITE_API_URL` unset for same-site proxy mode.
- **Backend (Render):** set the required variables from the table above (`MONGO_URI`, `JWT_SECRET` >= 32 chars, `CLIENT_URL`, `JAMENDO_CLIENT_ID`, `NODE_ENV=production`). Set `CLIENT_URL` to a comma-separated list of allowed frontend origins (wildcard subdomains are not allowed).
- **Cookies & Proxy:** same-site proxy mode uses `COOKIE_SAMESITE=lax` (with `trust proxy 2` matching Vercel + Render hops). Use `COOKIE_SAMESITE=none` only if serving direct cross-origin requests via `VITE_API_URL`.
- **Cold start:** Render's free tier sleeps when idle. The first request can take up to a minute.

## Troubleshooting

| Problem | What to check |
|---|---|
| Camera does not start | Allow camera access in the browser's site settings. The page must be on `localhost` or HTTPS. |
| "No face in frame" most of the time | Face the light, keep your face fully in view, and remove anything covering it. |
| No music plays | Check that `JAMENDO_CLIENT_ID` is set and the backend is reachable. |
| Login works locally but not in production | Allow third-party cookies for the site, and check `CLIENT_URL` and `NODE_ENV=production` on the backend. |
| First load is very slow | The backend is waking up on the free tier. Wait about a minute and retry. |
| Frontend ignores a changed `.env` value | Variables must start with `VITE_`, and the dev server needs a restart. |

## Roadmap

- Populate `Backend/data/curated.json` with reviewed Jamendo track IDs from `Backend/scripts/curate-candidates.mjs`.
- Configure live Sentry DSNs (`SENTRY_DSN`, `VITE_SENTRY_DSN`) and contact email (`VITE_CONTACT_EMAIL`) in production.
- Weekly summary view in Insights.
- Better layout checks on small phones.

## Screenshots

### Listen
![Listen page](screenshots/listen.png)

Player, queue, and the camera panel with expression status and mood source.

### Insights
![Insights page](screenshots/insights.png)

Stat blocks, mood distribution, weekday and hour grid, daily listening, skip rate by mood and top artists.

### History
![History page](screenshots/history.png)

Mood and play tables with date filters, CSV export and data deletion.

### Settings
![Settings page](screenshots/settings.png)

Autoplay, sensitivity, timezone and camera controls.

## Credits

- Music from [Jamendo](https://www.jamendo.com). Each track is under its own Creative Commons license, so check the license before reusing a track outside this app.
- Face landmarks and blendshapes from [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker).

## Author

Chandan Kumar Sharma · [GitHub](https://github.com/chandan-sharma07) · [LinkedIn](https://www.linkedin.com/in/chandansharma07/)

## License

MIT. Add a `LICENSE` file to the repository root.