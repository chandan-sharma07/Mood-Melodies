const { z } = require("zod");
const logger = require("../utils/logger");

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .optional()
      .default("development"),
    MONGO_URI: z
      .string({ error: "MONGO_URI is required" })
      .trim()
      .min(1, "MONGO_URI is required"),
    JWT_SECRET: z
      .string({ error: "JWT_SECRET is required and must be at least 32 characters" })
      .min(32, "JWT_SECRET must be at least 32 characters"),
    CLIENT_URL: z.string().optional(),
    JAMENDO_CLIENT_ID: z.string().optional(),
    SENTRY_DSN: z.string().optional(),
    COOKIE_SAMESITE: z.string().optional(),
    USE_GOOGLE_DNS: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.NODE_ENV === "production" &&
      (!data.CLIENT_URL || data.CLIENT_URL.trim().length === 0)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["CLIENT_URL"],
        message: "CLIENT_URL is required when NODE_ENV is production",
      });
    }
  });

function validateEnv(env = process.env) {
  const parsed = envSchema.safeParse(env);
  const warnings = [];

  if (!env?.JAMENDO_CLIENT_ID || String(env.JAMENDO_CLIENT_ID).trim().length === 0) {
    warnings.push({
      variable: "JAMENDO_CLIENT_ID",
      rule: "optional, but /api/songs/stream returns 503 until set",
    });
  }
  if (!env?.SENTRY_DSN || String(env.SENTRY_DSN).trim().length === 0) {
    warnings.push({
      variable: "SENTRY_DSN",
      rule: "optional; Sentry error reporting is disabled",
    });
  }

  if (!parsed.success) {
    const errors = parsed.error.issues.map((issue) => ({
      variable: issue.path[0] || "ENV",
      rule: issue.message,
    }));
    return { ok: false, errors, warnings };
  }

  return { ok: true, data: parsed.data, warnings };
}

function assertEnv(
  env = process.env,
  { log = logger, exit = (code) => process.exit(code) } = {}
) {
  const result = validateEnv(env);

  for (const warning of result.warnings) {
    log.warn("Optional environment variable missing", warning);
  }

  if (!result.ok) {
    log.error("Environment validation failed", { errors: result.errors });
    exit(1);
    return null;
  }

  return result.data;
}

module.exports = {
  envSchema,
  validateEnv,
  assertEnv,
};
