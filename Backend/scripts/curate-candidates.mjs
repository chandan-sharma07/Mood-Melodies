import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, "..");

dotenv.config({ path: path.join(BACKEND_ROOT, ".env") });

const SUPPORTED_MOODS = ["happy", "sad", "angry", "chill", "uplifting"];

const MOOD_TAGS = {
  happy: ["happy", "upbeat", "pop"],
  sad: ["melancholy", "sad", "piano"],
  angry: ["angry", "rock", "metal"],
  chill: ["chill", "relaxing", "ambient"],
  uplifting: ["uplifting", "inspiring", "positive"],
};

const CANDIDATE_LIMIT = 60;
const FETCH_LIMIT = 80;
const MIN_DURATION = 90;
const MAX_DURATION = 360;

/**
 * Builds the Jamendo /v3.0/tracks candidate search URL using:
 * - fuzzytags (space/+-separated OR tag match)
 * - order=popularity_total (all-time popularity descending)
 * - durationbetween=90_360 (90 to 360 seconds inclusive)
 */
export function buildCandidateUrl(mood, clientId) {
  const tags = MOOD_TAGS[mood] || [mood];
  const params = new URLSearchParams({
    client_id: clientId,
    format: "json",
    audioformat: "mp32",
    durationbetween: `${MIN_DURATION}_${MAX_DURATION}`,
    order: "popularity_total",
    limit: String(FETCH_LIMIT),
  });
  return `https://api.jamendo.com/v3.0/tracks/?${params.toString()}&fuzzytags=${tags
    .map(encodeURIComponent)
    .join("+")}`;
}

export function mapCandidateTrack(track) {
  return {
    id: String(track.id),
    name: track.name || "Untitled Track",
    artist: track.artist_name || "Unknown Artist",
    duration: Number(track.duration) || 0,
    licenseUrl: typeof track.license_ccurl === "string" ? track.license_ccurl : "",
    shareUrl: typeof track.shareurl === "string" ? track.shareurl : "",
    image: typeof track.image === "string" ? track.image : "",
  };
}

export function filterCandidateResults(results) {
  if (!Array.isArray(results)) return [];
  return results
    .filter((track) => {
      if (!track || typeof track !== "object") return false;
      if (typeof track.image !== "string" || !track.image.trim()) return false;
      if (typeof track.audio !== "string" || !track.audio.trim()) return false;
      const dur = Number(track.duration);
      return Number.isFinite(dur) && dur >= MIN_DURATION && dur <= MAX_DURATION;
    })
    .slice(0, CANDIDATE_LIMIT)
    .map(mapCandidateTrack);
}

function escapeMdCell(value) {
  return String(value ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ");
}

function formatCandidatesMarkdown(byMood) {
  const lines = [
    "# Jamendo Candidate Tracks",
    "",
    `Generated on ${new Date().toISOString()}. Pick candidate track IDs and place them into \`Backend/data/curated.json\`.`,
    "",
  ];

  for (const mood of SUPPORTED_MOODS) {
    const tracks = byMood[mood] || [];
    lines.push(`## ${mood} (${tracks.length})`);
    lines.push("");
    lines.push("| ID | Name | Artist | Duration (s) | License | Share | Image |");
    lines.push("| --- | --- | --- | ---: | --- | --- | --- |");
    for (const t of tracks) {
      lines.push(
        `| ${escapeMdCell(t.id)} | ${escapeMdCell(t.name)} | ${escapeMdCell(t.artist)} | ${t.duration} | ${escapeMdCell(t.licenseUrl)} | ${escapeMdCell(t.shareUrl)} | ${escapeMdCell(t.image)} |`
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

async function main() {
  const clientId = String(process.env.JAMENDO_CLIENT_ID || "").trim();
  if (!clientId) {
    console.error("Error: JAMENDO_CLIENT_ID is required to fetch candidates.");
    process.exit(1);
  }

  const outDir = path.join(BACKEND_ROOT, "data", "candidates");
  await fs.mkdir(outDir, { recursive: true });

  const byMood = {};
  for (const mood of SUPPORTED_MOODS) {
    const url = buildCandidateUrl(mood, clientId);
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) {
      throw new Error(`Jamendo HTTP ${response.status} for mood "${mood}"`);
    }
    const payload = await response.json();
    const candidates = filterCandidateResults(payload?.results);
    byMood[mood] = candidates;

    const jsonPath = path.join(outDir, `${mood}.json`);
    await fs.writeFile(jsonPath, JSON.stringify(candidates, null, 2) + "\n", "utf8");
    console.log(`Wrote ${candidates.length} candidates to ${jsonPath}`);
  }

  const mdPath = path.join(outDir, "candidates.md");
  await fs.writeFile(mdPath, formatCandidatesMarkdown(byMood), "utf8");
  console.log(`Wrote review table to ${mdPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("Candidate curation failed:", err.message);
    process.exit(1);
  });
}
