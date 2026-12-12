const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { PassThrough } = require("node:stream");
const {
  sanitizeCsvCell,
  escapeCsvField,
  formatEventsCsv,
} = require("../src/utils/csv.utils");
const {
  SUPPORTED_MOODS,
  DAILY_EVENT_CAP,
  moodSchema,
  correctMoodSchema,
  playStartSchema,
  playEndSchema,
  getUtcDayBounds,
  parseIsoDate,
  parseHistoryDateRange,
  streamCsvExport,
  logMoodEvent,
  startPlayEvent,
  getHistory,
} = require("../src/controllers/event.controllers");
const MoodEvent = require("../src/models/moodEvent.model");
const PlayEvent = require("../src/models/playEvent.model");

function makeRes() {
  const res = { statusCode: null, body: null, headers: {} };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.setHeader = (k, v) => {
    res.headers[k] = v;
  };
  res.json = (payload) => {
    res.body = payload;
    return res;
  };
  return res;
}

describe("CSV Utility pure functions", () => {
  it("escapes fields correctly", () => {
    assert.equal(escapeCsvField("simple"), '"simple"');
    assert.equal(escapeCsvField('with "quotes"'), '"with ""quotes"""');
    assert.equal(escapeCsvField("with, comma"), '"with, comma"');
    assert.equal(escapeCsvField(null), '""');
    assert.equal(escapeCsvField(123), '"123"');
  });

  it("prefixes a single quote for cells starting with =, +, -, @, tab, or CR", () => {
    assert.equal(sanitizeCsvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
    assert.equal(sanitizeCsvCell("+cmd|'/C calc'!A0"), "'+cmd|'/C calc'!A0");
    assert.equal(sanitizeCsvCell("-1+1"), "'-1+1");
    assert.equal(sanitizeCsvCell("@SUM(1,1)"), "'@SUM(1,1)");
    assert.equal(sanitizeCsvCell("\tcmd"), "'\tcmd");
    assert.equal(sanitizeCsvCell("\rcmd"), "'\rcmd");

    assert.equal(escapeCsvField("=1+1"), '"\'=1+1"');
    assert.equal(escapeCsvField("+1"), '"\'+1"');
    assert.equal(escapeCsvField("-1"), '"\'-1"');
    assert.equal(escapeCsvField("@user"), '"\'@user"');
    assert.equal(escapeCsvField("\tcell"), '"\'\tcell"');
    assert.equal(escapeCsvField("\rcell"), '"\'\rcell"');
  });

  it("formats mixed events sorted by timestamp descending", () => {
    const moodEvents = [
      {
        mood: "happy",
        source: "camera",
        correctedTo: "chill",
        createdAt: new Date("2026-10-10T12:00:00Z"),
      },
    ];
    const playEvents = [
      {
        trackId: "track_1",
        title: "Song One",
        artist: "Artist A",
        mood: "happy",
        startedAt: new Date("2026-10-10T12:05:00Z"),
        secondsListened: 120,
        durationSeconds: 180,
        endedBy: "completed",
      },
    ];

    const csv = formatEventsCsv(moodEvents, playEvents);
    const lines = csv.split("\r\n");

    assert.equal(lines.length, 3);
    assert.ok(lines[0].includes("Type"));
    assert.ok(lines[0].includes("CorrectedTo"));
    assert.ok(lines[0].includes("EndedBy"));
    assert.ok(lines[1].includes('"play"'));
    assert.ok(lines[1].includes('"Song One"'));
    assert.ok(lines[1].includes('"completed"'));
    assert.ok(lines[2].includes('"mood"'));
    assert.ok(lines[2].includes('"happy"'));
    assert.ok(lines[2].includes('"camera"'));
    assert.ok(lines[2].includes('"chill"'));
  });
});

describe("Event controller validation limits", () => {
  it("accepts all 5 frontend moods and rejects unsupported moods", () => {
    assert.deepEqual(SUPPORTED_MOODS, ["happy", "sad", "angry", "chill", "uplifting"]);
    for (const mood of SUPPORTED_MOODS) {
      assert.equal(moodSchema.safeParse({ mood, source: "camera" }).success, true);
      assert.equal(moodSchema.safeParse({ mood, source: "manual" }).success, true);
    }
    assert.equal(moodSchema.safeParse({ mood: "excited", source: "manual" }).success, false);
    assert.equal(correctMoodSchema.safeParse({ mood: "chill" }).success, true);
    assert.equal(correctMoodSchema.safeParse({ mood: "excited" }).success, false);
  });

  it("trims strings and enforces playStartSchema / playEndSchema bounds", () => {
    const ok = playStartSchema.safeParse({
      trackId: "  t-123  ",
      title: "  Hello World  ",
      artist: "  Artist Name  ",
      mood: "uplifting",
      durationSeconds: 14400,
    });
    assert.equal(ok.success, true);
    assert.equal(ok.data.trackId, "t-123");
    assert.equal(ok.data.title, "Hello World");
    assert.equal(ok.data.artist, "Artist Name");

    assert.equal(
      playStartSchema.safeParse({ trackId: "a".repeat(65), title: "Ok" }).success,
      false
    );
    assert.equal(
      playStartSchema.safeParse({ trackId: "1", title: "a".repeat(201) }).success,
      false
    );
    assert.equal(
      playStartSchema.safeParse({ trackId: "1", title: "Ok", artist: "a".repeat(201) }).success,
      false
    );
    assert.equal(
      playStartSchema.safeParse({ trackId: "1", title: "Ok", durationSeconds: 14401 }).success,
      false
    );
    assert.equal(
      playStartSchema.safeParse({ trackId: "1", title: "Ok", durationSeconds: -1 }).success,
      false
    );

    assert.equal(playEndSchema.safeParse({ secondsListened: 0, endedBy: "skipped" }).success, true);
    assert.equal(playEndSchema.safeParse({ secondsListened: 14400, endedBy: "completed" }).success, true);
    assert.equal(playEndSchema.safeParse({ secondsListened: 14401, endedBy: "completed" }).success, false);
    assert.equal(playEndSchema.safeParse({ secondsListened: -1, endedBy: "completed" }).success, false);
  });
});

describe("UTC day bounds and per-user daily caps", () => {
  it("getUtcDayBounds returns [00:00:00.000Z, next day 00:00:00.000Z)", () => {
    const { start, end } = getUtcDayBounds(new Date("2026-10-13T18:45:12.345Z"));
    assert.equal(start.toISOString(), "2026-10-13T00:00:00.000Z");
    assert.equal(end.toISOString(), "2026-10-14T00:00:00.000Z");
  });

  it("returns 429 when daily mood or play cap (5000) is reached", async () => {
    const origMoodCount = MoodEvent.countDocuments;
    const origPlayCount = PlayEvent.countDocuments;
    try {
      MoodEvent.countDocuments = async () => DAILY_EVENT_CAP;
      PlayEvent.countDocuments = async () => DAILY_EVENT_CAP;

      const moodRes = makeRes();
      await logMoodEvent({ user: { id: "u1" }, body: { mood: "happy", source: "camera" } }, moodRes);
      assert.equal(moodRes.statusCode, 429);
      assert.equal(typeof moodRes.body.message, "string");

      const playRes = makeRes();
      await startPlayEvent(
        { user: { id: "u1" }, body: { trackId: "1", title: "Song", durationSeconds: 120 } },
        playRes
      );
      assert.equal(playRes.statusCode, 429);
      assert.equal(typeof playRes.body.message, "string");
    } finally {
      MoodEvent.countDocuments = origMoodCount;
      PlayEvent.countDocuments = origPlayCount;
    }
  });
});

describe("History date range validation", () => {
  it("accepts valid ISO dates and rejects invalid, inverted, or >366d spans", () => {
    assert.ok(parseIsoDate("2026-10-10"));
    assert.ok(parseIsoDate("2026-10-10T23:59:59.999Z"));
    assert.equal(parseIsoDate("not-a-date"), null);
    assert.equal(parseIsoDate("2026-02-31"), null);
    assert.equal(parseIsoDate("2026-02-31T00:00:00Z"), null);

    const valid = parseHistoryDateRange("2026-01-01T00:00:00Z", "2026-12-31T23:59:59Z");
    assert.equal(valid.error, undefined);
    assert.ok(valid.fromDate instanceof Date);
    assert.ok(valid.toDate instanceof Date);

    assert.ok(parseHistoryDateRange("2026-10-10", "2026-10-09").error);
    assert.ok(parseHistoryDateRange("2025-01-01T00:00:00Z", "2026-01-03T00:00:01Z").error);
    assert.ok(parseHistoryDateRange("garbage", undefined).error);
  });

  it("getHistory returns 400 (never 500) for invalid from/to dates", async () => {
    const res = makeRes();
    await getHistory(
      { user: { id: "u1" }, query: { type: "play", from: "not-a-date" } },
      res
    );
    assert.equal(res.statusCode, 400);
    assert.equal(typeof res.body.message, "string");
  });
});

describe("Streaming CSV export", () => {
  it("streams rows from Mongoose cursors and enforces cap per type", async () => {
    const makeFakeModel = (rows) => ({
      find() {
        return {
          sort() { return this; },
          limit() { return this; },
          lean() { return this; },
          cursor() {
            return {
              async *[Symbol.asyncIterator]() {
                for (const row of rows) {
                  yield row;
                }
              },
              async close() {},
            };
          },
        };
      },
    });

    const moods = [
      { mood: "happy", source: "camera", createdAt: new Date("2026-10-10T10:00:00Z") },
      { mood: "sad", source: "manual", createdAt: new Date("2026-10-10T09:00:00Z") },
      { mood: "angry", source: "camera", createdAt: new Date("2026-10-10T08:00:00Z") },
    ];
    const plays = [
      {
        trackId: "1",
        title: "=HYPERLINK(\"http://evil\")",
        artist: "@bad",
        mood: "happy",
        startedAt: new Date("2026-10-10T11:00:00Z"),
        secondsListened: 60,
        durationSeconds: 180,
        endedBy: "completed",
      },
      {
        trackId: "2",
        title: "Normal",
        artist: "Artist",
        mood: "chill",
        startedAt: new Date("2026-10-10T07:00:00Z"),
        secondsListened: 30,
        durationSeconds: 180,
        endedBy: "skipped",
      },
      {
        trackId: "3",
        title: "Skipped by cap",
        artist: "Artist",
        mood: "chill",
        startedAt: new Date("2026-10-10T06:00:00Z"),
      },
    ];

    const stream = new PassThrough();
    stream.status = () => stream;
    stream.headers = {};
    stream.setHeader = (k, v) => {
      stream.headers[k] = v;
    };

    const chunks = [];
    stream.on("data", (chunk) => chunks.push(chunk.toString("utf8")));

    await streamCsvExport({
      userId: "u1",
      MoodEventModel: makeFakeModel(moods),
      PlayEventModel: makeFakeModel(plays),
      res: stream,
      cap: 2,
    });

    const output = chunks.join("");
    const lines = output.trim().split("\r\n");
    // 1 header + 2 moods + 2 plays = 5 lines
    assert.equal(lines.length, 5);
    assert.equal(stream.headers["Content-Type"], "text/csv; charset=utf-8");
    assert.ok(output.includes("\"'=HYPERLINK"));
    assert.ok(output.includes("\"'@bad\""));
    assert.equal(output.includes("Skipped by cap"), false);
  });
});
