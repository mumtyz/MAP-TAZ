import { describe, expect, it } from "vitest";
import { canCreateFeature, canDeleteFeature, canDeleteLayer, canEditFeature, canManageLayers } from "./permissions";
import { colorExpression, layerColor } from "./palette";

describe("feature and layer permissions (mirror of the RLS policies)", () => {
  it("creation starts at contributor", () => {
    expect(canCreateFeature("viewer")).toBe(false);
    expect(canCreateFeature("contributor")).toBe(true);
  });
  it("contributors edit only their own features; editors edit any", () => {
    expect(canEditFeature("contributor", "me", "me")).toBe(true);
    expect(canEditFeature("contributor", "other", "me")).toBe(false);
    expect(canEditFeature("contributor", null, "me")).toBe(false);
    expect(canEditFeature("editor", "other", "me")).toBe(true);
    expect(canEditFeature("viewer", "me", "me")).toBe(false);
  });
  it("deleting features needs editor; layers need editor to manage and admin to delete", () => {
    expect(canDeleteFeature("contributor")).toBe(false);
    expect(canDeleteFeature("editor")).toBe(true);
    expect(canManageLayers("contributor")).toBe(false);
    expect(canManageLayers("editor")).toBe(true);
    expect(canDeleteLayer("editor")).toBe(false);
    expect(canDeleteLayer("admin")).toBe(true);
  });
});

describe("palette", () => {
  it("wraps around and builds a match expression", () => {
    expect(layerColor(0)).toBe(layerColor(8));
    expect(layerColor(-1)).toBe(layerColor(7));
    expect(colorExpression([])).toBe("#475569");
    const expr = colorExpression(["a", "b"]) as unknown[];
    expect(expr[0]).toBe("match");
    expect(expr).toContain("a");
    expect(expr[expr.length - 1]).toBe("#475569");
  });
});
