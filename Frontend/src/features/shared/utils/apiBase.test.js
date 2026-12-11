import { describe, it, expect } from "vitest";
import { getApiBase } from "./apiBase.js";

describe("getApiBase", () => {
  it("returns empty string (relative /api paths) when VITE_API_URL is unset or blank", () => {
    expect(getApiBase(undefined)).toBe("");
    expect(getApiBase("")).toBe("");
    expect(getApiBase("   ")).toBe("");
  });

  it("returns trimmed VITE_API_URL without trailing slash when set", () => {
    expect(getApiBase("https://api.example.com/")).toBe("https://api.example.com");
    expect(getApiBase("  http://localhost:3000///  ")).toBe("http://localhost:3000");
  });
});
