import area from "@turf/area";
import length from "@turf/length";
import kinks from "@turf/kinks";
import { lineString, polygon } from "@turf/helpers";
import type { DrawnGeometry } from "./geometry";

export function formatLength(meters: number): string {
  if (!Number.isFinite(meters)) return "–";
  return meters < 1000 ? `${meters.toFixed(meters < 10 ? 2 : 1)} m` : `${(meters / 1000).toFixed(3)} km`;
}

export function formatArea(m2: number): string {
  if (!Number.isFinite(m2)) return "–";
  if (m2 < 10_000) return `${m2.toFixed(m2 < 100 ? 2 : 1)} m²`;
  if (m2 < 1_000_000) return `${(m2 / 10_000).toFixed(2)} ha`;
  return `${(m2 / 1_000_000).toFixed(3)} km²`;
}

export type DraftMetrics = { lengthM?: number; areaM2?: number; perimeterM?: number; vertices: number };

/**
 * Quick estimates for a shape that is not saved yet. Saved shapes use the database's geodesic figures
 * (PostGIS on the WGS 84 spheroid); these turf values are only a preview and can differ slightly.
 */
export function draftMetrics(g: DrawnGeometry): DraftMetrics {
  if (g.type === "Point") return { vertices: 1 };
  if (g.type === "LineString") return { vertices: g.coordinates.length, lengthM: length(lineString(g.coordinates), { units: "meters" }) };
  return {
    vertices: g.coordinates[0].length - 1,
    areaM2: area(polygon(g.coordinates)),
    perimeterM: length(lineString(g.coordinates[0]), { units: "meters" }),
  };
}

/** True when a polygon's boundary crosses itself (the database would reject it as invalid). */
export function polygonSelfIntersects(g: DrawnGeometry): boolean {
  if (g.type !== "Polygon") return false;
  return kinks(polygon(g.coordinates)).features.length > 0;
}
