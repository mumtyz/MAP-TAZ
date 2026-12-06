import { describe, expect, it } from "vitest";
import { PROJECT_ROLES, assignableRoles, atLeast, canLeave, canManageMember, isProjectRole } from "./roles";

describe("roles", () => {
  it("orders roles from viewer to owner", () => {
    expect([...PROJECT_ROLES]).toEqual(["viewer", "contributor", "editor", "admin", "owner"]);
    expect(atLeast("admin", "editor")).toBe(true);
    expect(atLeast("editor", "admin")).toBe(false);
    expect(atLeast(null, "viewer")).toBe(false);
  });

  it("owners assign up to admin, admins up to editor, others nothing", () => {
    expect(assignableRoles("owner")).toEqual(["viewer", "contributor", "editor", "admin"]);
    expect(assignableRoles("admin")).toEqual(["viewer", "contributor", "editor"]);
    expect(assignableRoles("editor")).toEqual([]);
    expect(assignableRoles("viewer")).toEqual([]);
  });

  it("mirrors the database rules for managing members", () => {
    expect(canManageMember("owner", "admin", false)).toBe(true);
    expect(canManageMember("owner", "owner", false)).toBe(false);
    expect(canManageMember("admin", "editor", false)).toBe(true);
    expect(canManageMember("admin", "admin", false)).toBe(false);
    expect(canManageMember("admin", "owner", false)).toBe(false);
    expect(canManageMember("owner", "viewer", true)).toBe(false);
    expect(canManageMember("editor", "viewer", false)).toBe(false);
  });

  it("lets everyone but the owner leave", () => {
    expect(canLeave("owner")).toBe(false);
    expect(canLeave("viewer")).toBe(true);
  });

  it("validates role strings", () => {
    expect(isProjectRole("admin")).toBe(true);
    expect(isProjectRole("root")).toBe(false);
    expect(isProjectRole(undefined)).toBe(false);
  });
});
