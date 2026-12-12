const { z } = require("zod");

const requiredString = (field) =>
  z.string({
    error: (issue) =>
      issue.input === undefined
        ? `${field} is required`
        : `${field} must be a string`,
  });

const registerSchema = z.object({
  username: requiredString("Username")
    .trim()
    .min(3, "Username must be at least 3 characters")
    .max(30, "Username must be 30 characters or fewer")
    .regex(
      /^[a-zA-Z0-9_.-]+$/,
      "Username can only contain letters, numbers, underscores, dots, and hyphens"
    ),
  email: requiredString("Email")
    .trim()
    .toLowerCase()
    .max(254, "Email must be 254 characters or fewer")
    .email("Please enter a valid email address"),
  password: requiredString("Password")
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password must be 72 characters or fewer"),
});

const loginSchema = z.object({
  email: requiredString("Email")
    .trim()
    .toLowerCase()
    .min(1, "Email is required"),
  password: requiredString("Password")
    .min(1, "Password is required")
    .max(72, "Password must be 72 characters or fewer"),
});

const deleteAccountSchema = z.object({
  password: requiredString("Password")
    .min(1, "Password is required")
    .max(72, "Password must be 72 characters or fewer"),
});

module.exports = {
  registerSchema,
  loginSchema,
  deleteAccountSchema,
};
