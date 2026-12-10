# Hyperframes Composition Brief: Mood Melodies

## Objective
Create a polished 20-second landscape launch video for Mood Melodies. Show the working listen flow: camera expression status or manual mood selection → matching track queue → playback → browser privacy line.

## Output
- Composition directory: `brag-output-2026-12-05-114445/composition/`
- Rendered video: `brag-output-2026-12-05-114445/brag.mp4`
- Format: landscape — 1920x1080 at 30fps
- Duration: 20 seconds

## Source Material
- Project root: `C:\Programming\BackEnd\MoodMelodies`
- Primary files read: `README.md`, `Frontend/index.html`, `Frontend/src/styles/tokens.scss`, `Frontend/src/features/home/pages/ListenPage.jsx`, `CameraColumn.jsx`, `QueueTable.jsx`, `PlayerView.jsx`
- Product name: Mood Melodies (package title: music-by-faces)
- Tagline / strongest claim: “Plays music that matches your facial expression.”
- Key UI or visual moment to recreate: Listen screen camera status, current mood badge, manual override, queue table, and player controls.
- Copy that must appear verbatim:
  - “Video stays in your browser. Nothing is uploaded.”
  - “Manual override”
  - “Queue”
- Use fictional, illustrative track titles/artists and generic cover art. Do not include actual webcam imagery, demo credentials, personal names, or user event data.

## Creative Direction
- Tone preset: polished
- Creative direction: quiet premium product film with a small, human wink
- Interpretation: restrained motion, confident holds, minimal copy, warm clean music, readable interface.
- Angle: the UI handles the tiny “what should I listen to?” decision: it reads an expression estimate or accepts a manual mood choice, then presents a matching queue.
- Hook: “Music for this face.” over the real Listen UI; a fictional camera status and chill badge settle in.
- Outro / punchline: “Video stays in your browser. Nothing is uploaded.”
- Avoid: Generic SaaS language, abstract filler visuals, unrelated visual redesign, claims that the app measures a person's feelings.

## Visual Identity
- Background: #f7f6f2
- Text: #1d1d1b
- Accent: #2f6f5e
- Display font: system-ui
- Body font: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif
- Visual references: restrained borders (#e3e1d9), white surfaces, 6px corners, compact labels, mood badge colors from `Frontend/src/styles/tokens.scss`.

## Storyboard
Use `brag-plan.md` as the creative contract.
1. A read, not a verdict — 3s — Listen UI with “Music for this face.”, “Face detected”, chill.
2. Choose the mood — 4s — Select happy using “Manual override”; badge changes.
3. The queue follows — 6s — Three illustrative rows reveal sequentially; first selected.
4. Press play — 4s — Player with fictional artwork and moving progress.
5. Privacy, plainly — 3s — “Video stays in your browser. Nothing is uploaded.” and Mood Melodies.

## Audio
- Audio role: warm bed with sparse professional accents
- Audio arc: quiet bed, tactile selection, gentle queue motion, restrained player payoff, fade under privacy line.
- Music: `assets/music/happy-beats-business-moves-vol-12-by-ende-dot-app.mp3`
- Music treatment: low and steady, short fade-in, fade-out over the last two seconds, volume no higher than 0.4.
- Music cue guidance: use `assets/music/cues/happy-beats-business-moves-vol-12-by-ende-dot-app.music-cues.json` (109.96 BPM). Candidate strong cues at 8.74s, 13.11s, and 17.47s; use only if they preserve natural pacing and legibility. Sequential rows can use beat spacing around 10.37–13.64s, with a settled readable hold.
- Audio-reactive treatment: subtle player accent or cover presence response; no waveform/equalizer.
- Audio-coupled moments: manual mood selection click; queue row reveals; player reveal.
- SFX selection guidance: sparse motion-matched gentle click/drop and one soft reveal.
- SFX analysis guidance: `<brag-skill-dir>/assets/sfx/sfx-analysis.md` if present.
- Exact SFX choice: Hyperframes chooses based on the implemented animation.
- Audio files: bundled music and cue metadata are staged in composition assets.

## Hyperframes Instructions
Use Hyperframes 0.10.15 current project conventions. The source skill provides the storyboard and audio direction; composition implementation should use native data attributes, seek-safe motion, readable text, local assets, and a local render. Do not create a SPEC.md or unrelated storyline. Run `npx hyperframes check` before rendering; render locally only.

