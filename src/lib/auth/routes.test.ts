import { describe, expect, it } from "vitest";
import { isGuestOnlyPath, isProtectedPath, needsSession } from "./routes";

describe("route classification", () => {
  it("protects the app area and its children, not look-alike prefixes", () => {
    expect(isProtectedPath("/dashboard")).toBe(true);
    expect(isProtectedPath("/projects/123/map")).toBe(true);
    expect(isProtectedPath("/invitations/accept")).toBe(true);
    expect(isProtectedPath("/dashboard-fake")).toBe(false);
    expect(isProtectedPath("/")).toBe(false);
  });

  it("treats sign-in screens as guest-only but not reset-password", () => {
    expect(isGuestOnlyPath("/login")).toBe(true);
    expect(isGuestOnlyPath("/forgot-password")).toBe(true);
    expect(isGuestOnlyPath("/reset-password")).toBe(false);
  });

  it("skips the session round-trip on public pages", () => {
    expect(needsSession("/")).toBe(false);
    expect(needsSession("/auth/callback")).toBe(false);
    expect(needsSession("/reset-password")).toBe(true);
    expect(needsSession("/profile")).toBe(true);
  });
});
