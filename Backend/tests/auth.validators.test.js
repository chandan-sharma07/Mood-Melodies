const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcrypt");
const { registerSchema, loginSchema, deleteAccountSchema } = require("../src/validators/auth.validators");
const { planEmailNormalization } = require("../scripts/normalize-emails");

describe("Auth zod validators", () => {
  it("accepts valid register input and trims/lowercases username and email", () => {
    const result = registerSchema.safeParse({
      username: "  alice_01.test-user  ",
      email: "  Alice.User@Example.COM ",
      password: "securePassword1",
    });

    assert.equal(result.success, true);
    assert.deepEqual(result.data, {
      username: "alice_01.test-user",
      email: "alice.user@example.com",
      password: "securePassword1",
    });
  });

  it("accepts valid login input and lowercases/trims email", () => {
    const result = loginSchema.safeParse({
      email: "  DEMO@MoodMelodies.COM  ",
      password: "x",
    });

    assert.equal(result.success, true);
    assert.deepEqual(result.data, {
      email: "demo@moodmelodies.com",
      password: "x",
    });
  });

  it("rejects object email in both register and login (NoSQL operator injection)", () => {
    const reg = registerSchema.safeParse({
      username: "alice",
      email: { $regex: "^a" },
      password: "password123",
    });
    assert.equal(reg.success, false);
    assert.equal(reg.error.issues[0].message, "Email must be a string");

    const login = loginSchema.safeParse({
      email: { $regex: "^a" },
      password: "x",
    });
    assert.equal(login.success, false);
    assert.equal(login.error.issues[0].message, "Email must be a string");
  });

  it("rejects 7-char password on register", () => {
    const result = registerSchema.safeParse({
      username: "alice",
      email: "alice@example.com",
      password: "1234567",
    });
    assert.equal(result.success, false);
    assert.equal(result.error.issues[0].message, "Password must be at least 8 characters");
  });

  it("rejects 73-char password on register and login", () => {
    const longPassword = "a".repeat(73);
    const reg = registerSchema.safeParse({
      username: "alice",
      email: "alice@example.com",
      password: longPassword,
    });
    assert.equal(reg.success, false);
    assert.equal(reg.error.issues[0].message, "Password must be 72 characters or fewer");

    const login = loginSchema.safeParse({
      email: "alice@example.com",
      password: longPassword,
    });
    assert.equal(login.success, false);
    assert.equal(login.error.issues[0].message, "Password must be 72 characters or fewer");
  });

  it("accepts 72-char password and 8-char password on register", () => {
    assert.equal(
      registerSchema.safeParse({
        username: "alice",
        email: "alice@example.com",
        password: "a".repeat(8),
      }).success,
      true
    );
    assert.equal(
      registerSchema.safeParse({
        username: "alice",
        email: "alice@example.com",
        password: "a".repeat(72),
      }).success,
      true
    );
  });

  it("rejects invalid username characters or length", () => {
    assert.equal(
      registerSchema.safeParse({
        username: "ab",
        email: "alice@example.com",
        password: "password123",
      }).success,
      false
    );
    assert.equal(
      registerSchema.safeParse({
        username: "alice$smith",
        email: "alice@example.com",
        password: "password123",
      }).success,
      false
    );
  });

  it("deleteAccountSchema accepts non-empty string passwords up to 72 chars and rejects non-strings", () => {
    assert.equal(deleteAccountSchema.safeParse({ password: "Password123!" }).success, true);
    assert.equal(deleteAccountSchema.safeParse({ password: "" }).success, false);
    assert.equal(deleteAccountSchema.safeParse({ password: { $ne: "" } }).success, false);
    assert.equal(deleteAccountSchema.safeParse({ password: "a".repeat(73) }).success, false);
  });
});

describe("Bcrypt compatibility", () => {
  it("verifies both legacy cost-10 hashes and new cost-12 hashes", async () => {
    const cost10 = await bcrypt.hash("legacyPass1", 10);
    const cost12 = await bcrypt.hash("modernPass1", 12);
    assert.equal(await bcrypt.compare("legacyPass1", cost10), true);
    assert.equal(await bcrypt.compare("modernPass1", cost12), true);
  });
});

describe("Email normalization planner", () => {
  it("normalizes unique emails and skips colliding pairs", () => {
    const plan = planEmailNormalization([
      { _id: "1", username: "a", email: "  Alice@Example.COM " },
      { _id: "2", username: "b", email: "bob@example.com" },
      { _id: "3", username: "c1", email: "Dup@Example.com" },
      { _id: "4", username: "c2", email: "dup@example.com " },
    ]);

    assert.equal(plan.unchanged, 1);
    assert.deepEqual(plan.updates, [
      { _id: "1", username: "a", from: "  Alice@Example.COM ", to: "alice@example.com" },
    ]);
    assert.equal(plan.collisions.length, 1);
    assert.equal(plan.collisions[0].normalized, "dup@example.com");
    assert.equal(plan.collisions[0].users.length, 2);
  });
});
