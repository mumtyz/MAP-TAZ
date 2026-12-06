import { z } from "zod";

/** GeoJSON positions are [longitude, latitude]; 2D only. */
const position = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);

const MAX_VERTICES = 20_000; // UI limit; the database allows more for imports.

const ring = z
  .array(position)
  .min(4, "A polygon ring needs at least 4 positions.")
  .refine((r) => r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1], "A polygon ring must be closed.");

export const pointSchema = z.object({ type: z.literal("Point"), coordinates: position });
export const lineStringSchema = z.object({ type: z.literal("LineString"), coordinates: z.array(position).min(2).max(MAX_VERTICES) });
export const polygonSchema = z.object({ type: z.literal("Polygon"), coordinates: z.array(ring).min(1).max(100) });

/** What the map can draw and edit. Imported Multi* geometries are stored but not editable here. */
const baseGeometry = z.discriminatedUnion("type", [pointSchema, lineStringSchema, polygonSchema]);

export type DrawnGeometry = z.infer<typeof baseGeometry>;
export type DrawTool = "point" | "linestring" | "polygon";

export function countVertices(g: DrawnGeometry): number {
  if (g.type === "Point") return 1;
  if (g.type === "LineString") return g.coordinates.length;
  return g.coordinates.reduce((n, r) => n + r.length, 0);
}

export const drawnGeometrySchema = baseGeometry.refine((g) => countVertices(g) <= MAX_VERTICES, `Too many vertices (maximum ${MAX_VERTICES}).`);

export const TOOL_GEOMETRY: Record<DrawTool, DrawnGeometry["type"]> = {
  point: "Point", linestring: "LineString", polygon: "Polygon",
};

/** Layer geometry type -> may it hold this tool's shape? */
export function layerAccepts(layerType: string, tool: DrawTool): boolean {
  return layerType === "Mixed" || layerType === TOOL_GEOMETRY[tool];
}

export function isEditableGeometryType(type: string): type is DrawnGeometry["type"] {
  return type === "Point" || type === "LineString" || type === "Polygon";
}

export function toolForGeometryType(type: string): DrawTool | null {
  if (type === "Point") return "point";
  if (type === "LineString") return "linestring";
  if (type === "Polygon") return "polygon";
  return null;
}
