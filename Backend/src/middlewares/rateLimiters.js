const { rateLimit, ipKeyGenerator } = require("express-rate-limit");

function normalizeEmailForRateLimit(body) {
  if (!body || typeof body.email !== "string") return "";
  return body.email.trim().toLowerCase();
}

function loginKeyGenerator(req) {
  const ip = req.ip ? ipKeyGenerator(req.ip) : "unknown";
  const email = normalizeEmailForRateLimit(req.body);
  return `${ip}:${email}`;
}

function deleteAccountKeyGenerator(req) {
  const ip = req.ip ? ipKeyGenerator(req.ip) : "unknown";
  const userId = req.user?.id ? String(req.user.id) : "";
  return `${ip}:${userId}`;
}

function createRateLimiters() {
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    skipSuccessfulRequests: true,
    keyGenerator: loginKeyGenerator,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many login attempts, please try again later." },
  });

  const deleteAccountLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    skipSuccessfulRequests: true,
    keyGenerator: deleteAccountKeyGenerator,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many account deletion attempts, please try again later." },
  });

  const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many registration attempts, please try again later." },
  });

  const restLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many requests, please try again later." },
  });

  return { loginLimiter, deleteAccountLimiter, registerLimiter, restLimiter };
}

const defaultLimiters = createRateLimiters();

module.exports = {
  ...defaultLimiters,
  createRateLimiters,
  loginKeyGenerator,
  deleteAccountKeyGenerator,
  normalizeEmailForRateLimit,
};
