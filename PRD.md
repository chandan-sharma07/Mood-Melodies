# Product Requirements Document (PRD)

## Problem
Choosing music while working or relaxing adds friction. Mood Melodies reduces that friction by estimating facial expressions locally in the browser and queuing matching tracks automatically, while logging mood and listening history for personal insights.

## Target Users
- Desktop/laptop web users with a webcam who want mood-reactive background music without uploading video off their device.
- Users without a webcam (or preferring manual selection) who use the mood selector, player, and listening analytics.

## V1 Scope
- **Authentication & Account Lifecycle**: Email/password registration and login (`httpOnly` JWT cookie, bcrypt hashing), logout with `jti` token blacklisting, session restore (`/api/auth/get-me`), and self-serve account deletion (`DELETE /api/auth/me`).
- **In-Browser Mood Detection**: Opt-in webcam capture processed locally via self-hosted MediaPipe FaceLandmarker WASM, smoothed with a sliding majority window + cooldown (`MoodEngine`), plus 10-second per-device neutral baseline calibration (`mm_calibration_v1`).
- **Manual Mood Control & Feedback**: Immediate manual mood override across 5 supported moods (`happy`, `sad`, `angry`, `chill`, `uplifting`) and a "Wrong mood?" correction control (`PATCH /api/events/mood/:id/correct`).
- **Music Playback**: Backend-proxied Jamendo track streaming (`/api/songs/stream`), 15-minute/24-hour discovery cache, optional curated mix (`curated.json`), automatic skip-rate blocklisting, and Creative Commons license attribution links.
- **Analytics & History**: Timezone-aware 7d/30d/90d summaries (`/insights`), paginated mood/play history (`/history`), CSV formula-safe export, and user event deletion (`/api/events/me`).
- **Privacy & Operations**: Public `/privacy` notice, camera consent prompt, structured JSON logging, Zod env/body validation, health/readiness probes, CI, and scrubbed Sentry reporting.

## Non-Goals
- Clinical emotion diagnosis or biometric identity recognition.
- Uploading, recording, or storing webcam video/frames on any server.
- Uploading or hosting user-owned audio files.
- Real-time bidirectional WebSocket streaming or multi-user social feeds.
- Native mobile apps.
