/**
 * Pure functions for CSV formatting of events.
 */

const CSV_FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

const CSV_HEADERS = [
  "Type",
  "Timestamp",
  "Mood",
  "Source",
  "CorrectedTo",
  "TrackId",
  "Title",
  "Artist",
  "SecondsListened",
  "DurationSeconds",
  "EndedBy",
];

function sanitizeCsvCell(val) {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (CSV_FORMULA_PREFIX_RE.test(str)) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvField(val) {
  const safe = sanitizeCsvCell(val);
  if (safe.includes('"') || safe.includes(",") || safe.includes("\n") || safe.includes("\r")) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return `"${safe}"`;
}

function formatCsvRow(fields) {
  return fields.map(escapeCsvField).join(",");
}

function formatMoodEventCsvRow(m) {
  const time = m.createdAt ? new Date(m.createdAt) : new Date();
  return formatCsvRow([
    "mood",
    time.toISOString(),
    m.mood || "",
    m.source || "",
    m.correctedTo || "",
    "",
    "",
    "",
    "",
    "",
    "",
  ]);
}

function formatPlayEventCsvRow(p) {
  const time = p.startedAt ? new Date(p.startedAt) : new Date();
  return formatCsvRow([
    "play",
    time.toISOString(),
    p.mood || "",
    "",
    "",
    p.trackId || "",
    p.title || "",
    p.artist || "",
    p.secondsListened ?? 0,
    p.durationSeconds ?? 0,
    p.endedBy || "",
  ]);
}

function formatEventsCsv(moodEvents = [], playEvents = []) {
  const rows = [formatCsvRow(CSV_HEADERS)];
  const normalized = [];

  for (const m of moodEvents) {
    const time = m.createdAt ? new Date(m.createdAt) : new Date();
    normalized.push({ time, line: formatMoodEventCsvRow(m) });
  }

  for (const p of playEvents) {
    const time = p.startedAt ? new Date(p.startedAt) : new Date();
    normalized.push({ time, line: formatPlayEventCsvRow(p) });
  }

  // Sort descending by timestamp
  normalized.sort((a, b) => b.time.getTime() - a.time.getTime());

  for (const item of normalized) {
    rows.push(item.line);
  }

  return rows.join("\r\n");
}

module.exports = {
  CSV_HEADERS,
  sanitizeCsvCell,
  escapeCsvField,
  formatCsvRow,
  formatMoodEventCsvRow,
  formatPlayEventCsvRow,
  formatEventsCsv,
};
