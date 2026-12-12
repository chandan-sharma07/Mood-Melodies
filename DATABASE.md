# Database Schema

MongoDB collections managed via Mongoose 9 (`Backend/src/models/`).

## `users` (`User` — `user.models.js`)
| Field | Type | Constraints / Notes |
|---|---|---|
| `username` | `String` | Required, unique |
| `email` | `String` | Required, unique, `lowercase: true`, `trim: true` |
| `password` | `String` | Required, `select: false`, bcrypt cost 12 on new hashes |
| `totalSongsPlayed` | `Number` | Default `0` (dynamically computed on `/api/auth/get-me`) |
| `favoriteMood` | `String` | Default `"Neutral"` (dynamically computed on `/api/auth/get-me`) |
| `moodHistory` | `Array` | Legacy embedded subdocs (`mood`, `source`, `timestamp`) |
| `createdAt`, `updatedAt` | `Date` | Automatic (`timestamps: true`) |

## `moodevents` (`MoodEvent` — `moodEvent.model.js`)
| Field | Type | Constraints / Notes |
|---|---|---|
| `user` | `ObjectId` | Ref `User`, required |
| `mood` | `String` | Required (`happy`, `sad`, `angry`, `chill`, `uplifting`) |
| `source` | `String` | Required, enum `["camera", "manual"]` |
| `correctedTo` | `String \| null` | Enum `["happy", "sad", "angry", "chill", "uplifting", null]`, default `null` |
| `createdAt` | `Date` | Default `Date.now` |

- **Index:** `{ user: 1, createdAt: -1 }`

## `playevents` (`PlayEvent` — `playEvent.model.js`)
| Field | Type | Constraints / Notes |
|---|---|---|
| `user` | `ObjectId` | Ref `User`, required |
| `trackId` | `String` | Required |
| `title` | `String` | Required |
| `artist` | `String` | Default `"Unknown"` |
| `mood` | `String` | Default `"happy"` |
| `startedAt` | `Date` | Default `Date.now` |
| `secondsListened` | `Number` | Default `0` |
| `durationSeconds` | `Number` | Default `0` |
| `endedBy` | `String \| null` | Enum `["completed", "skipped", "switched", "closed", null]`, default `null` |

- **Index:** `{ user: 1, startedAt: -1 }`

## `blacklists` (`Blacklist` — `blacklist.model.js`)
| Field | Type | Constraints / Notes |
|---|---|---|
| `jti` | `String` | Required, unique (JWT ID UUID) |
| `expiresAt` | `Date` | Required (set from JWT `exp` claim) |

- **Indexes:** Unique index on `jti`; TTL index `{ expiresAt: 1 }` with `expireAfterSeconds: 0` so MongoDB automatically purges expired tokens.
- **Redis Mirror:** Key `bl:<jti>` stored with `EX` set to remaining token lifetime in seconds.
