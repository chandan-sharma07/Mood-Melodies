const { z } = require("zod");
const mongoose = require("mongoose");
const MoodEvent = require("../models/moodEvent.model");
const PlayEvent = require("../models/playEvent.model");
const logger = require("../utils/logger");
const {
  CSV_HEADERS,
  formatCsvRow,
  formatMoodEventCsvRow,
  formatPlayEventCsvRow,
} = require("../utils/csv.utils");

const SUPPORTED_MOODS = ["happy", "sad", "angry", "chill", "uplifting"];
const DAILY_EVENT_CAP = 5000;
const EXPORT_ROW_CAP_PER_TYPE = 50000;
const MAX_HISTORY_SPAN_MS = 366 * 24 * 60 * 60 * 1000;
const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2}))?$/;

const requiredString = (field, maxLen) =>
  z
    .string({
      error: (issue) =>
        issue.input === undefined
          ? `${field} is required`
          : `${field} must be a string`,
    })
    .trim()
    .min(1, `${field} is required`)
    .max(maxLen, `${field} must be ${maxLen} characters or fewer`);

const boundedNumber = (label, min, max) =>
  z.coerce
    .number({ error: `${label} must be a number` })
    .refine(Number.isFinite, `${label} must be a finite number`)
    .min(min, `${label} must be between ${min} and ${max}`)
    .max(max, `${label} must be between ${min} and ${max}`);

const moodEnum = z.enum(SUPPORTED_MOODS, {
  error: () => `Mood must be one of: ${SUPPORTED_MOODS.join(", ")}`,
});

const moodSchema = z.object({
  mood: moodEnum,
  source: z.enum(["camera", "manual"], {
    error: () => "Source must be 'camera' or 'manual'",
  }),
});

const correctMoodSchema = z.object({
  mood: moodEnum,
});

const playStartSchema = z.object({
  trackId: requiredString("Track ID", 64),
  title: requiredString("Title", 200),
  artist: z
    .string({ error: "Artist must be a string" })
    .trim()
    .max(200, "Artist must be 200 characters or fewer")
    .optional()
    .default("Unknown"),
  mood: moodEnum.optional().default("happy"),
  durationSeconds: boundedNumber("Duration", 0, 14400).optional().default(0),
});

const playEndSchema = z.object({
  secondsListened: boundedNumber("Seconds listened", 0, 14400),
  endedBy: z.enum(["completed", "skipped", "switched", "closed"], {
    error: () =>
      "endedBy must be 'completed', 'skipped', 'switched', or 'closed'",
  }),
});

const historyQuerySchema = z.object({
  type: z.enum(["mood", "play"]).default("play"),
  from: z.string().optional(),
  to: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const deleteConfirmSchema = z.object({
  confirm: z.union([z.literal(true), z.literal("true")]),
});

function getUtcDayBounds(now = new Date()) {
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
  );
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

function parseIsoDate(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!ISO_DATE_RE.test(trimmed)) return null;

  const [y, m, d] = trimmed.slice(0, 10).split("-").map(Number);
  const calendarCheck = new Date(Date.UTC(y, m - 1, d));
  if (
    calendarCheck.getUTCFullYear() !== y ||
    calendarCheck.getUTCMonth() + 1 !== m ||
    calendarCheck.getUTCDate() !== d
  ) {
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function parseHistoryDateRange(from, to) {
  let fromDate = null;
  let toDate = null;

  if (from !== undefined) {
    fromDate = parseIsoDate(from);
    if (!fromDate) {
      return { error: "Invalid 'from' ISO date" };
    }
  }

  if (to !== undefined) {
    toDate = parseIsoDate(to);
    if (!toDate) {
      return { error: "Invalid 'to' ISO date" };
    }
  }

  if (fromDate && toDate) {
    if (fromDate.getTime() > toDate.getTime()) {
      return { error: "'from' date must be before or equal to 'to' date" };
    }
    if (toDate.getTime() - fromDate.getTime() > MAX_HISTORY_SPAN_MS) {
      return { error: "Date range cannot exceed 366 days" };
    }
  }

  return { fromDate, toDate };
}

async function writeLineWithBackpressure(res, line) {
  if (res.writableEnded || res.destroyed) return false;
  const ok = res.write(`${line}\r\n`);
  if (!ok) {
    await new Promise((resolve) => res.once("drain", resolve));
  }
  return true;
}

async function streamCsvExport({
  userId,
  MoodEventModel = MoodEvent,
  PlayEventModel = PlayEvent,
  res,
  cap = EXPORT_ROW_CAP_PER_TYPE,
}) {
  let activeCursor = null;
  let aborted = false;

  const onClose = () => {
    if (!res.writableFinished) {
      aborted = true;
      if (activeCursor && typeof activeCursor.close === "function") {
        activeCursor.close().catch(() => {});
      }
    }
  };

  if (typeof res.on === "function") {
    res.on("close", onClose);
  }

  try {
    res.status(200);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="events.csv"');

    if (!(await writeLineWithBackpressure(res, formatCsvRow(CSV_HEADERS)))) {
      return;
    }

    const moodCursor = MoodEventModel.find({ user: userId })
      .sort({ createdAt: -1 })
      .limit(cap)
      .lean()
      .cursor();
    activeCursor = moodCursor;

    let moodCount = 0;
    for await (const doc of moodCursor) {
      if (aborted || moodCount >= cap) break;
      moodCount++;
      if (!(await writeLineWithBackpressure(res, formatMoodEventCsvRow(doc)))) {
        return;
      }
    }
    if (typeof moodCursor.close === "function") {
      await moodCursor.close().catch(() => {});
    }

    if (aborted) return;

    const playCursor = PlayEventModel.find({ user: userId })
      .sort({ startedAt: -1 })
      .limit(cap)
      .lean()
      .cursor();
    activeCursor = playCursor;

    let playCount = 0;
    for await (const doc of playCursor) {
      if (aborted || playCount >= cap) break;
      playCount++;
      if (!(await writeLineWithBackpressure(res, formatPlayEventCsvRow(doc)))) {
        return;
      }
    }
    if (typeof playCursor.close === "function") {
      await playCursor.close().catch(() => {});
    }

    activeCursor = null;
    if (!res.writableEnded && !res.destroyed) {
      res.end();
    }
  } finally {
    if (typeof res.off === "function") {
      res.off("close", onClose);
    } else if (typeof res.removeListener === "function") {
      res.removeListener("close", onClose);
    }
  }
}

exports.logMoodEvent = async (req, res) => {
  try {
    const parseResult = moodSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res
        .status(400)
        .json({ message: parseResult.error.issues[0]?.message || "Invalid input" });
    }

    const { start, end } = getUtcDayBounds();
    const todayCount = await MoodEvent.countDocuments({
      user: req.user.id,
      createdAt: { $gte: start, $lt: end },
    });
    if (todayCount >= DAILY_EVENT_CAP) {
      return res.status(429).json({
        message: "Daily mood event limit reached. Please try again tomorrow.",
      });
    }

    const { mood, source } = parseResult.data;
    const event = await MoodEvent.create({
      user: req.user.id,
      mood,
      source,
      createdAt: new Date(),
    });

    return res.status(201).json(event);
  } catch (err) {
    logger.error("logMoodEvent error", { requestId: req.id, error: err });
    return res.status(500).json({ message: "Failed to record mood event" });
  }
};

exports.correctMoodEvent = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid mood event ID" });
    }

    const parseResult = correctMoodSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res
        .status(400)
        .json({ message: parseResult.error.issues[0]?.message || "Invalid input" });
    }

    const event = await MoodEvent.findOne({ _id: id, user: req.user.id });
    if (!event) {
      return res.status(404).json({ message: "Mood event not found" });
    }

    if (event.source !== "camera") {
      return res.status(400).json({
        message: "Only camera-detected mood events can be corrected",
      });
    }

    event.correctedTo = parseResult.data.mood;
    await event.save();

    return res.status(200).json(event);
  } catch (err) {
    logger.error("correctMoodEvent error", { requestId: req.id, error: err });
    return res.status(500).json({ message: "Failed to correct mood event" });
  }
};

exports.startPlayEvent = async (req, res) => {
  try {
    const parseResult = playStartSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res
        .status(400)
        .json({ message: parseResult.error.issues[0]?.message || "Invalid input" });
    }

    const { start, end } = getUtcDayBounds();
    const todayCount = await PlayEvent.countDocuments({
      user: req.user.id,
      startedAt: { $gte: start, $lt: end },
    });
    if (todayCount >= DAILY_EVENT_CAP) {
      return res.status(429).json({
        message: "Daily play event limit reached. Please try again tomorrow.",
      });
    }

    const { trackId, title, artist, mood, durationSeconds } = parseResult.data;
    const event = await PlayEvent.create({
      user: req.user.id,
      trackId,
      title,
      artist: artist || "Unknown",
      mood,
      durationSeconds,
      startedAt: new Date(),
    });

    return res.status(201).json(event);
  } catch (err) {
    logger.error("startPlayEvent error", { requestId: req.id, error: err });
    return res.status(500).json({ message: "Failed to start play event" });
  }
};

exports.endPlayEvent = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid play event ID" });
    }

    let body = req.body;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ message: "Invalid JSON body" });
      }
    }

    const parseResult = playEndSchema.safeParse(body);
    if (!parseResult.success) {
      return res
        .status(400)
        .json({ message: parseResult.error.issues[0]?.message || "Invalid input" });
    }

    const { secondsListened, endedBy } = parseResult.data;
    const event = await PlayEvent.findOne({
      _id: id,
      user: req.user.id,
    });

    if (!event) {
      return res.status(404).json({ message: "Play event not found" });
    }

    event.secondsListened = secondsListened;
    event.endedBy = endedBy;
    await event.save();

    return res.status(200).json(event);
  } catch (err) {
    logger.error("endPlayEvent error", { requestId: req.id, error: err });
    return res.status(500).json({ message: "Failed to end play event" });
  }
};

exports.getHistory = async (req, res) => {
  try {
    const parseResult = historyQuerySchema.safeParse(req.query);
    if (!parseResult.success) {
      return res.status(400).json({
        message: parseResult.error.issues[0]?.message || "Invalid query parameters",
      });
    }

    const { type, from, to, page, limit } = parseResult.data;
    const dateRange = parseHistoryDateRange(from, to);
    if (dateRange.error) {
      return res.status(400).json({ message: dateRange.error });
    }

    const { fromDate, toDate } = dateRange;
    const skip = (page - 1) * limit;

    if (type === "mood") {
      const filter = { user: req.user.id };
      if (fromDate || toDate) {
        filter.createdAt = {};
        if (fromDate) filter.createdAt.$gte = fromDate;
        if (toDate) filter.createdAt.$lte = toDate;
      }

      const [events, total] = await Promise.all([
        MoodEvent.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        MoodEvent.countDocuments(filter),
      ]);

      return res.status(200).json({
        events,
        total,
        page,
        totalPages: Math.ceil(total / limit) || 1,
      });
    }

    const filter = { user: req.user.id };
    if (fromDate || toDate) {
      filter.startedAt = {};
      if (fromDate) filter.startedAt.$gte = fromDate;
      if (toDate) filter.startedAt.$lte = toDate;
    }

    const [events, total] = await Promise.all([
      PlayEvent.find(filter).sort({ startedAt: -1 }).skip(skip).limit(limit).lean(),
      PlayEvent.countDocuments(filter),
    ]);

    return res.status(200).json({
      events,
      total,
      page,
      totalPages: Math.ceil(total / limit) || 1,
    });
  } catch (err) {
    logger.error("getHistory error", { requestId: req.id, error: err });
    return res.status(500).json({ message: "Failed to fetch event history" });
  }
};

exports.exportEventsCsv = async (req, res) => {
  try {
    await streamCsvExport({ userId: req.user.id, res });
  } catch (err) {
    logger.error("exportEventsCsv error", { requestId: req.id, error: err });
    if (!res.headersSent) {
      return res.status(500).json({ message: "Failed to export events" });
    }
    res.destroy();
  }
};

exports.deleteUserEvents = async (req, res) => {
  try {
    const payload = {
      confirm: req.body?.confirm ?? req.query?.confirm,
    };

    const parseResult = deleteConfirmSchema.safeParse(payload);
    if (!parseResult.success) {
      return res.status(400).json({
        message: "Confirmation required to delete all events (confirm=true)",
      });
    }

    await Promise.all([
      MoodEvent.deleteMany({ user: req.user.id }),
      PlayEvent.deleteMany({ user: req.user.id }),
    ]);

    return res.status(200).json({
      message: "All user events deleted successfully",
    });
  } catch (err) {
    logger.error("deleteUserEvents error", { requestId: req.id, error: err });
    return res.status(500).json({ message: "Failed to delete user events" });
  }
};

exports.SUPPORTED_MOODS = SUPPORTED_MOODS;
exports.DAILY_EVENT_CAP = DAILY_EVENT_CAP;
exports.EXPORT_ROW_CAP_PER_TYPE = EXPORT_ROW_CAP_PER_TYPE;
exports.moodSchema = moodSchema;
exports.correctMoodSchema = correctMoodSchema;
exports.playStartSchema = playStartSchema;
exports.playEndSchema = playEndSchema;
exports.historyQuerySchema = historyQuerySchema;
exports.getUtcDayBounds = getUtcDayBounds;
exports.parseIsoDate = parseIsoDate;
exports.parseHistoryDateRange = parseHistoryDateRange;
exports.streamCsvExport = streamCsvExport;
