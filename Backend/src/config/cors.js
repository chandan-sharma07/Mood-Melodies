const DEV_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:5174",
];

function normalizeOrigin(origin) {
  return origin.trim().replace(/\/+$/, "");
}

function getAllowedOrigins(env = process.env) {
  const clientOrigins = (env?.CLIENT_URL || "")
    .split(",")
    .map((entry) => normalizeOrigin(entry))
    .filter(Boolean);

  const devOrigins = env?.NODE_ENV !== "production" ? DEV_ORIGINS : [];

  return [...new Set([...clientOrigins, ...devOrigins])];
}

function isOriginAllowed(origin, env = process.env) {
  if (!origin) return true;
  if (typeof origin !== "string") return false;

  const normalized = normalizeOrigin(origin);
  if (!normalized) return true;

  return getAllowedOrigins(env).includes(normalized);
}

const corsOptions = {
  origin: (origin, callback) => {
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true,
};

module.exports = {
  isOriginAllowed,
  getAllowedOrigins,
  corsOptions,
};
