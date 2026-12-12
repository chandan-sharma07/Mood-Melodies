# CLAUDE.md — Repository Guide

## Commands
- **Backend dev / start**: `cd Backend && npm run dev` / `npm start`
- **Backend unit tests**: `cd Backend && npm test` (`node --test tests/*.test.js`)
- **Backend integration tests**: `cd Backend && npm run test:integration` (`mongodb-memory-server`)
- **Backend prod audit**: `cd Backend && npm audit --omit=dev --audit-level=high`
- **Backend scripts**: `node scripts/curate-candidates.mjs`, `node scripts/normalize-emails.js [--apply]`, `node scripts/drop-old-blacklist.js [--apply]`
- **Frontend dev / build / lint**: `cd Frontend && npm run dev` / `npm run build` / `npm run lint` (`predev` & `prebuild` copy MediaPipe WASM)
- **Frontend unit tests**: `cd Frontend && npm test` (`vitest run`)
- **Frontend E2E tests**: `cd Frontend && npm run test:e2e` (`playwright test`)

## Conventions
- Validate **every** request body with `zod`; return clean JSON `{ "message": "..." }` on error (`400`, `401`, `403`, `404`, `409`, `413`, `429`, `500`, `503`).
- Use `logger` (`Backend/src/utils/logger.js`) in `Backend/src` — never leave `console.log`/`console.error` in backend request/runtime paths.
- Keep pure domain logic (expression math, calibration, moodEngine, CSV sanitization, blocklist scoring, analytics date math, CORS checks) free of framework/DB imports and cover every pure helper with unit tests.
- Follow CSS custom properties in `Frontend/src/styles/tokens.scss`; keep React hooks compliant with React Compiler ESLint rules (avoid synchronous `setState` in `useEffect`).
- Keep `@mediapipe/tasks-vision` version pinned in `Frontend/package.json`; keep `Frontend/public/mediapipe/wasm` gitignored and copied via pre-scripts.

## Never Do
- **Never** open, commit, or log `.env` values, passwords, JWTs, cookies, or `Authorization` headers.
- **Never** add back placeholder/fake audio tracks in `jamendo.controller.js` or client-side Jamendo calls in `song.provider.jsx`.
- **Never** query MongoDB or Redis blacklist before verifying the JWT (`HS256`).
- **Never** enable or start the webcam without user opt-in (`mm_camera_enabled`), and never upload images or video off the browser.
- **Never** add wildcard `*.vercel.app` origins to CORS or `localhost` origins to production `Frontend/vercel.json` CSP.
