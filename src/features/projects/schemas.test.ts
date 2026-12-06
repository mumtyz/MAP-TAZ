import { describe, expect, it } from "vitest";
import { createProjectSchema, inviteSchema, projectSettingsSchema } from "./schemas";

const id = "6f1c2d3e-4b5a-4c6d-8e7f-0123456789ab";

describe("project schemas", () => {
  it("trims names and rejects blanks or over-long names", () => {
    expect(createProjectSchema.parse({ name: "  Road Survey ", description: "" }).name).toBe("Road Survey");
    expect(createProjectSchema.safeParse({ name: "   ", description: "" }).success).toBe(false);
    expect(createProjectSchema.safeParse({ name: "x".repeat(121), description: "" }).success).toBe(false);
    expect(createProjectSchema.safeParse({ name: "ok", description: "d".repeat(2001) }).success).toBe(false);
  });

  it("restricts settings to known CRS and basemap values", () => {
    const base = { projectId: id, name: "P", description: "", defaultCrs: "EPSG:32749", defaultBasemap: "" };
    expect(projectSettingsSchema.safeParse(base).success).toBe(true);
    expect(projectSettingsSchema.safeParse({ ...base, defaultBasemap: "satellite" }).success).toBe(true);
    expect(projectSettingsSchema.safeParse({ ...base, defaultCrs: "EPSG:1; drop table" }).success).toBe(false);
    expect(projectSettingsSchema.safeParse({ ...base, defaultBasemap: "moon" }).success).toBe(false);
    expect(projectSettingsSchema.safeParse({ ...base, projectId: "not-a-uuid" }).success).toBe(false);
  });

  it("invites never offer the owner role", () => {
    const base = { projectId: id, email: " Field@Example.COM ", role: "viewer" };
    expect(inviteSchema.parse(base).email).toBe("field@example.com");
    expect(inviteSchema.safeParse({ ...base, role: "owner" }).success).toBe(false);
    expect(inviteSchema.safeParse({ ...base, email: "nope" }).success).toBe(false);
  });
});
