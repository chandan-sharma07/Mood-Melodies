const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { isOriginAllowed } = require("../src/config/cors");

describe("CORS isOriginAllowed", () => {
  const prodEnv = {
    NODE_ENV: "production",
    CLIENT_URL: "https://mood-melodies-pi.vercel.app, https://preview-123.vercel.app/",
  };

  it("allows an exact match from CLIENT_URL", () => {
    assert.equal(isOriginAllowed("https://mood-melodies-pi.vercel.app", prodEnv), true);
    assert.equal(isOriginAllowed("https://preview-123.vercel.app", prodEnv), true);
  });

  it("strips trailing slashes from both origin and CLIENT_URL entries", () => {
    assert.equal(isOriginAllowed("https://mood-melodies-pi.vercel.app/", prodEnv), true);
    assert.equal(isOriginAllowed("https://preview-123.vercel.app/", prodEnv), true);
  });

  it("rejects arbitrary *.vercel.app origins not listed in CLIENT_URL", () => {
    assert.equal(isOriginAllowed("https://evil.vercel.app", prodEnv), false);
    assert.equal(isOriginAllowed("https://mood-melodies-pi-evil.vercel.app", prodEnv), false);
  });

  it("rejects localhost in production unless explicitly listed", () => {
    assert.equal(isOriginAllowed("http://localhost:5173", prodEnv), false);
    assert.equal(isOriginAllowed("http://localhost:5174", prodEnv), false);
  });

  it("allows localhost:5173 and localhost:5174 when NODE_ENV is not production", () => {
    const devEnv = { NODE_ENV: "development", CLIENT_URL: "" };
    assert.equal(isOriginAllowed("http://localhost:5173", devEnv), true);
    assert.equal(isOriginAllowed("http://localhost:5174", devEnv), true);
    assert.equal(isOriginAllowed("http://localhost:3000", devEnv), false);
  });

  it("allows requests with no Origin header", () => {
    assert.equal(isOriginAllowed(undefined, prodEnv), true);
    assert.equal(isOriginAllowed(null, prodEnv), true);
    assert.equal(isOriginAllowed("", prodEnv), true);
  });
});
