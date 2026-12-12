const SENSITIVE_KEY_RE = /(password|token|cookie|authorization)/i;
const REDACTED = "[REDACTED]";

function redactValue(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value !== "object") return value;

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (seen.has(value)) {
    return "[Circular]";
  }
  seen.add(value);

  if (value instanceof Error) {
    const out = {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
    for (const key of Object.keys(value)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        out[key] = REDACTED;
      } else {
        out[key] = redactValue(value[key], seen);
      }
    }
    return out;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, seen));
  }

  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      out[key] = REDACTED;
    } else {
      out[key] = redactValue(val, seen);
    }
  }
  return out;
}

function formatLogEntry(level, message, meta = {}) {
  const safeMeta =
    meta && typeof meta === "object" && !Array.isArray(meta)
      ? redactValue(meta)
      : { detail: redactValue(meta) };

  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message: String(message),
    ...safeMeta,
  };

  return JSON.stringify(entry);
}

function writeLog(level, message, meta) {
  const line = formatLogEntry(level, message, meta);
  if (level === "error" || level === "warn") {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}

module.exports = {
  REDACTED,
  redactValue,
  formatLogEntry,
  info: (message, meta) => writeLog("info", message, meta),
  warn: (message, meta) => writeLog("warn", message, meta),
  error: (message, meta) => writeLog("error", message, meta),
};
