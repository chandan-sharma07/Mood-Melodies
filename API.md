# API Reference

All routes except `/health`, `/ready`, `/api/auth/register`, and `/api/auth/login` require the `httpOnly` `token` cookie (`HS256` JWT verified before any blacklist DB lookup). Request bodies are capped at `10kb` (`413` if exceeded) and validated with Zod. Error responses return JSON `{ "message": "<reason>" }` without stack traces.

## Operational Probes (No Auth, No Rate Limit)
| Method | Path | Response |
|---|---|---|
| `GET` | `/health` | `200 { "status": "ok" }` (no DB check) |
| `GET` | `/ready` | Pings MongoDB admin; `200 { "status": "ok" }` or `503 { "message": "Database is not ready" }` |

## General Rate Limits (In-Memory Store, Single Instance)
- **Global REST (`/api/*`)**: `300` requests / `15 min` per IP (`429` JSON + `Retry-After`).

## Auth (`/api/auth`)
| Method | Path | Auth & Limiter | Request / Query Limits & Notes |
|---|---|---|---|
| `POST` | `/register` | Public, `5/hr` per IP | `username` (`3–30`, `a-zA-Z0-9_.-`), `email` (string, max `254`), `password` (`8–72`). Sets cookie, `201`. `409` on duplicate. |
| `POST` | `/login` | Public, `10/15m` per `IP+email` (`skipSuccessfulRequests`) | `email` (string), `password` (`1–72`). Identical `401` (`"Invalid email or password"`) with dummy bcrypt compare on unknown user. |
| `POST` | `/logout` | Public | Verifies cookie if present, blacklists `jti` (Redis + Mongo), clears cookie, `200`. |
| `GET` | `/get-me` | `authMiddleware` | Returns user profile + live `totalSongsPlayed`, `favoriteMood`, recent `moodHistory`. |
| `DELETE` | `/me` | `authMiddleware`, `10/15m` per `IP+user` | `{ password }` (`1–72`). Verifies password (`401`), deletes user + `MoodEvent` + `PlayEvent`, blacklists `jti`, clears cookie, `200`. |
| `GET` | `/recommended-artists` | `authMiddleware` | Returns static recommended artists list. |

## Songs (`/api/songs`)
| Method | Path | Auth | Query & Response |
|---|---|---|---|
| `GET` | `/stream` | `authMiddleware` | `?mood=<mood>`. Returns `200` array of tracks (`_id`, `title`, `artist`, `album`, `durationStr`, `url`, `posterUrl`, `licenseUrl`, `shareUrl`, `mood`) minus skip-rate blocked tracks, or `503` if unconfigured/unavailable. |

## Events (`/api/events`, all behind `authMiddleware`)
| Method | Path | Limits & Behavior |
|---|---|---|
| `POST` | `/mood` | `{ mood, source }` (`happy\|sad\|angry\|chill\|uplifting`; `camera\|manual`). Daily cap `5000`/UTC day (`429`). |
| `PATCH` | `/mood/:id/correct` | `{ mood }`. Owner only (`404`), `source === "camera"` (`400`), idempotent update of `correctedTo`, `200`. |
| `POST` | `/play` | `{ trackId (<=64), title (<=200), artist (<=200), mood, durationSeconds (0–14400) }`. Daily cap `5000`/UTC day (`429`). |
| `POST` | `/play/:id/end` | `{ secondsListened (0–14400), endedBy (completed\|skipped\|switched\|closed) }`. Owner only (`404`). |
| `GET` | `/history` | `?type=mood\|play&from&to&page&limit(1..100)`. ISO dates, `from <= to`, max `366`-day span (`400` on invalid). |
| `GET` | `/export` | Streams CSV with `CorrectedTo` column and formula neutralization (`=,+,-,@,\t,\r`), max `50,000` rows per type. |
| `DELETE` | `/me` | Requires `confirm=true` (body or query). Deletes caller's `MoodEvent` and `PlayEvent` docs. |

## Analytics (`/api/analytics`, behind `authMiddleware`)
| Method | Path | Query & Response |
|---|---|---|
| `GET` | `/summary` | `?range=7d\|30d\|90d&tz=<IANA>`. Returns `totals`, `moodDistribution`, `moodByHour`, `dailyListening`, `skipRateByMood`, `topArtists`, `cameraAccuracy`. |
