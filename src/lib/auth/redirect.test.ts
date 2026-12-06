import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "./redirect";

describe("safeRedirectPath", () => {
  it("keeps same-origin relative paths, including query strings", () => {
    expect(safeRedirectPath("/projects/abc?tab=layers")).toBe("/projects/abc?tab=layers");
    expect(safeRedirectPath("/dashboard")).toBe("/dashboard");
  });

  it.each([
    "https://evil.example/phish",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "dashboard",
    "/ok\nHeader: injected",
    "",
  ])("rejects %j", (value) => {
    expect(safeRedirectPath(value)).toBe("/dashboard");
  });

  it("falls back for non-strings and over-long input", () => {
    expect(safeRedirectPath(undefined)).toBe("/dashboard");
    expect(safeRedirectPath(["/a"])).toBe("/dashboard");
    expect(safeRedirectPath(`/${"a".repeat(3000)}`)).toBe("/dashboard");
  });

  it("honours a custom fallback", () => {
    expect(safeRedirectPath("//x", "/home")).toBe("/home");
  });
});
