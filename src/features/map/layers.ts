import type { LayerRow } from "./types";

type Raw = Record<string, unknown>;
const GEOMETRY_TYPES = ["Point", "LineString", "Polygon", "Mixed"] as const;

export const LAYER_COLUMNS = "id, project_id, name, description, geometry_type, display_order, visible, created_at";

export function mapLayerRow(r: Raw): LayerRow | null {
  const gt = r.geometry_type;
  if (typeof r.id !== "string" || typeof r.name !== "string" || !GEOMETRY_TYPES.includes(gt as (typeof GEOMETRY_TYPES)[number])) return null;
  return {
    id: r.id, projectId: String(r.project_id), name: r.name, description: typeof r.description === "string" ? r.description : null,
    geometryType: gt as LayerRow["geometryType"], displayOrder: Number(r.display_order ?? 0), visible: r.visible !== false,
    createdAt: String(r.created_at ?? ""),
  };
}

export const compareLayers = (a: LayerRow, b: LayerRow) => a.displayOrder - b.displayOrder || a.createdAt.localeCompare(b.createdAt);
