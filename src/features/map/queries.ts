import "server-only";
import { createClient } from "@/lib/supabase/server";
import { LAYER_COLUMNS, compareLayers, mapLayerRow } from "./layers";
import type { Bounds, LayerRow } from "./types";

export async function listLayers(projectId: string): Promise<LayerRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("layers").select(LAYER_COLUMNS).eq("project_id", projectId);
  if (error) throw new Error(`layers query failed: ${error.code ?? ""}`);
  return (data ?? []).flatMap((r) => mapLayerRow(r) ?? []).sort(compareLayers);
}

export async function getProjectExtent(projectId: string): Promise<Bounds | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("features_extent", { p_project_id: projectId });
  if (error) return null;
  return parseBounds(data);
}

export function parseBounds(v: unknown): Bounds | null {
  if (!Array.isArray(v) || v.length !== 4 || !v.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  return v as Bounds;
}
