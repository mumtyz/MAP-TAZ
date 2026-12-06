import { describe, expect, it } from "vitest";
import { drawnGeometrySchema, isEditableGeometryType, layerAccepts, toolForGeometryType } from "./geometry";

const solo = [110.8243, -7.5561];

describe("drawn geometry schema", () => {
  it("accepts points, lines and closed polygons", () => {
    expect(drawnGeometrySchema.safeParse({ type: "Point", coordinates: solo }).success).toBe(true);
    expect(drawnGeometrySchema.safeParse({ type: "LineString", coordinates: [solo, [110.9, -7.6]] }).success).toBe(true);
    expect(drawnGeometrySchema.safeParse({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }).success).toBe(true);
  });
  it("rejects out-of-range coordinates (lng/lat order matters)", () => {
    expect(drawnGeometrySchema.safeParse({ type: "Point", coordinates: [-7.5561, 110.8243] }).success).toBe(false);
    expect(drawnGeometrySchema.safeParse({ type: "Point", coordinates: [181, 0] }).success).toBe(false);
    expect(drawnGeometrySchema.safeParse({ type: "Point", coordinates: [0, -91] }).success).toBe(false);
  });
  it("rejects 3D positions, short lines, unclosed or tiny rings, and unsupported types", () => {
    expect(drawnGeometrySchema.safeParse({ type: "Point", coordinates: [1, 2, 3] }).success).toBe(false);
    expect(drawnGeometrySchema.safeParse({ type: "LineString", coordinates: [solo] }).success).toBe(false);
    expect(drawnGeometrySchema.safeParse({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1]]] }).success).toBe(false);
    expect(drawnGeometrySchema.safeParse({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [0, 0]]] }).success).toBe(false);
    expect(drawnGeometrySchema.safeParse({ type: "MultiPoint", coordinates: [solo] }).success).toBe(false);
    expect(drawnGeometrySchema.safeParse({ type: "GeometryCollection", geometries: [] }).success).toBe(false);
  });
  it("knows which layers accept which tool", () => {
    expect(layerAccepts("Mixed", "polygon")).toBe(true);
    expect(layerAccepts("Point", "point")).toBe(true);
    expect(layerAccepts("Point", "linestring")).toBe(false);
    expect(layerAccepts("Polygon", "point")).toBe(false);
  });
  it("only simple geometries are editable in the map", () => {
    expect(isEditableGeometryType("Polygon")).toBe(true);
    expect(isEditableGeometryType("MultiPolygon")).toBe(false);
    expect(toolForGeometryType("LineString")).toBe("linestring");
    expect(toolForGeometryType("MultiPoint")).toBeNull();
  });
});
