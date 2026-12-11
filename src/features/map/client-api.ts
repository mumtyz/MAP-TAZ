import type { SupabaseClient } from "@supabase/supabase-js";
import type { FeatureCollection } from "geojson";
import { isUuid } from "@/lib/uuid";
import type { Bounds, FeatureDetail, SearchHit, TrackSummary } from "./types";

/** Browser-side reads. They run as the signed-in user, so Row Level Security decides what comes back. */

export async function fetchFeatures(sb: SupabaseClient, projectId: string, b: Bounds) {
  const { data, error } = await sb.rpc("features_in_bbox", { p_project_id: projectId, p_west: b[0], p_south: b[1], p_east: b[2], p_north: b[3], p_limit: 5000 });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as { features?: unknown; truncated?: unknown };
  const collection: FeatureCollection = { type: "FeatureCollection", features: Array.isArray(raw.features) ? (raw.features as FeatureCollection["features"]) : [] };
  return { collection, truncated: raw.truncated === true };
}

type Raw = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v : null);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function parseTrack(v: unknown): TrackSummary | null {
  if (!isObject(v) || (v.mode !== "line" && v.mode !== "polygon")) return null;
  return {
    mode: v.mode, distanceM: num(v.distance_m) ?? 0, durationS: num(v.duration_s) ?? 0, points: num(v.points) ?? 0,
    startedAt: String(v.started_at ?? ""), endedAt: String(v.ended_at ?? ""), accuracy: isObject(v.accuracy) ? v.accuracy : {},
  };
}

export async function fetchFeatureDetail(sb: SupabaseClient, id: string): Promise<FeatureDetail | null> {
  if (!isUuid(id)) return null;
  const { data, error } = await sb.rpc("get_feature", { p_feature_id: id });
  if (error) throw new Error(error.message);
  const r = data as Raw | null;
  if (!r || typeof r.id !== "string") return null;
  return {
    id: r.id, layerId: String(r.layer_id), layerName: String(r.layer_name ?? ""), title: str(r.title), category: str(r.category), description: str(r.description),
    surveyDate: String(r.survey_date ?? ""), geometryType: String(r.geometry_type), geometry: r.geometry as FeatureDetail["geometry"],
    createdBy: str(r.created_by), createdByName: str(r.created_by_name), createdAt: String(r.created_at), updatedAt: String(r.updated_at),
    lengthM: num(r.length_m), areaM2: num(r.area_m2), perimeterM: num(r.perimeter_m),
    properties: isObject(r.properties) ? r.properties : {},
    source: r.source === "gps" || r.source === "import" ? r.source : "manual", gpsAccuracyM: num(r.gps_accuracy_m),
    capturedAt: str(r.captured_at), track: parseTrack(r.track),
  };
}

export async function searchFeatures(sb: SupabaseClient, projectId: string, q: string): Promise<SearchHit[]> {
  const { data, error } = await sb.rpc("search_features", { p_project_id: projectId, p_query: q, p_limit: 8 });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Raw[]).flatMap((r) => {
    const c = (r.centroid as { coordinates?: unknown } | null)?.coordinates;
    if (typeof r.id !== "string" || !Array.isArray(c) || typeof c[0] !== "number" || typeof c[1] !== "number") return [];
    return [{ id: r.id, layerId: String(r.layer_id), layerName: String(r.layer_name ?? ""), title: str(r.title), category: str(r.category), geometryType: String(r.geometry_type), lng: c[0], lat: c[1] }];
  });
}

export async function fetchLayerExtent(sb: SupabaseClient, projectId: string, layerId: string): Promise<Bounds | null> {
  const { data, error } = await sb.rpc("features_extent", { p_project_id: projectId, p_layer_id: layerId });
  if (error) throw new Error(error.message);
  const v = data as unknown;
  return Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === "number") ? (v as Bounds) : null;
}
