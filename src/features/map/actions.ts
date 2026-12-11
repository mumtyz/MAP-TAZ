"use server";

import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/user";
import { dbErrorCode, friendlyError, GENERIC_ERROR } from "@/features/projects/errors";
import { uuidSchema } from "@/features/projects/schemas";
import { listPhotoPaths, removePhotoObjects } from "@/features/photos/server";
import { polygonSelfIntersects } from "./measure";
import { LAYER_COLUMNS, mapLayerRow } from "./layers";
import { createFeatureSchema, createLayerSchema, createTrackFeatureSchema, renameLayerSchema, updateFeatureSchema, updateGeometrySchema } from "./schemas";
import type { LayerRow } from "./types";

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; code: string; error: string };

const failCode = (code: string, fallback?: string): ActionResult<never> => ({ ok: false, code, error: friendlyError(code, fallback ?? GENERIC_ERROR) });
const failDb = (error: { message?: string | null; code?: string | null } | null): ActionResult<never> => failCode(dbErrorCode(error));
const failInput = (issue?: string): ActionResult<never> => ({ ok: false, code: "invalid_value", error: issue ?? friendlyError("invalid_value") });

// ------------------------------------------------------------------ layers

export async function createLayer(input: unknown): Promise<ActionResult<LayerRow>> {
  await requireUser();
  const parsed = createLayerSchema.safeParse(input);
  if (!parsed.success) return failInput(parsed.error.issues[0]?.message);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("layers")
    .insert({ project_id: parsed.data.projectId, name: parsed.data.name, description: parsed.data.description, geometry_type: parsed.data.geometryType })
    .select(LAYER_COLUMNS)
    .single();
  const layer = data ? mapLayerRow(data) : null;
  return layer ? { ok: true, data: layer } : failDb(error);
}

export async function renameLayer(input: unknown): Promise<ActionResult<LayerRow>> {
  await requireUser();
  const parsed = renameLayerSchema.safeParse(input);
  if (!parsed.success) return failInput(parsed.error.issues[0]?.message);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("layers").update({ name: parsed.data.name, description: parsed.data.description }).eq("id", parsed.data.layerId).select(LAYER_COLUMNS);
  const layer = data?.[0] ? mapLayerRow(data[0]) : null;
  return layer ? { ok: true, data: layer } : error ? failDb(error) : failCode("forbidden");
}

export async function deleteLayer(layerId: unknown): Promise<ActionResult> {
  await requireUser();
  const id = uuidSchema.safeParse(layerId);
  if (!id.success) return failInput();
  const supabase = await createClient();
  const paths = await listPhotoPaths(supabase, { layerId: id.data }).catch(() => [] as string[]);   // collected before the cascade removes the rows
  const { data, error } = await supabase.from("layers").delete().eq("id", id.data).select("id");
  if (!data?.length) return error ? failDb(error) : failCode("forbidden");
  await removePhotoObjects(supabase, paths);
  return { ok: true, data: null };
}

// ------------------------------------------------------------------ features
// Geometry is sent to PostgREST as GeoJSON text; PostGIS parses it, and triggers re-validate everything.

export async function createFeature(input: unknown): Promise<ActionResult<{ id: string }>> {
  await requireUser();
  const parsed = createFeatureSchema.safeParse(input);
  if (!parsed.success) return failInput(parsed.error.issues[0]?.message);
  const { layerId, geometry, title, category, description, surveyDate, properties, gps } = parsed.data;
  if (polygonSelfIntersects(geometry)) return failCode("invalid_geometry");

  const supabase = await createClient();
  const row: Record<string, unknown> = { layer_id: layerId, geometry: JSON.stringify(geometry), title, category, description };
  if (surveyDate) row.survey_date = surveyDate;
  if (properties) row.properties = properties;
  if (gps) Object.assign(row, { source: "gps", gps_accuracy_m: gps.accuracyM, captured_at: gps.capturedAt });
  const { data, error } = await supabase.from("features").insert(row).select("id").single();
  return data?.id ? { ok: true, data: { id: String(data.id) } } : failDb(error);
}

export async function updateFeatureAttributes(input: unknown): Promise<ActionResult> {
  await requireUser();
  const parsed = updateFeatureSchema.safeParse(input);
  if (!parsed.success) return failInput(parsed.error.issues[0]?.message);
  const { featureId, title, category, description, surveyDate, properties, expectedUpdatedAt } = parsed.data;
  const patch: Record<string, unknown> = { title, category, description };
  if (surveyDate) patch.survey_date = surveyDate;
  if (properties) patch.properties = properties;
  const supabase = await createClient();
  let query = supabase.from("features").update(patch).eq("id", featureId);
  if (expectedUpdatedAt) query = query.eq("updated_at", expectedUpdatedAt);   // compare-and-set: no lost updates
  const { data, error } = await query.select("id");
  if (data?.length) return { ok: true, data: null };
  if (error) return failDb(error);
  if (expectedUpdatedAt) {
    // Nothing matched: either it changed since the editor opened it, or it is gone / not theirs.
    const { data: still } = await supabase.from("features").select("id").eq("id", featureId);
    if (still?.length) return failCode("edit_conflict");
  }
  return failCode("forbidden");
}

export async function updateFeatureGeometry(input: unknown): Promise<ActionResult> {
  await requireUser();
  const parsed = updateGeometrySchema.safeParse(input);
  if (!parsed.success) return failInput(parsed.error.issues[0]?.message);
  if (polygonSelfIntersects(parsed.data.geometry)) return failCode("invalid_geometry");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("features").update({ geometry: JSON.stringify(parsed.data.geometry) }).eq("id", parsed.data.featureId).select("id");
  return data?.length ? { ok: true, data: null } : error ? failDb(error) : failCode("forbidden");
}

export async function deleteFeature(featureId: unknown): Promise<ActionResult> {
  await requireUser();
  const id = uuidSchema.safeParse(featureId);
  if (!id.success) return failInput();
  const supabase = await createClient();
  const paths = await listPhotoPaths(supabase, { featureId: id.data }).catch(() => [] as string[]);   // the cascade removes the rows, not the files
  const { data, error } = await supabase.from("features").delete().eq("id", id.data).select("id");
  if (!data?.length) return error ? failDb(error) : failCode("forbidden");
  await removePhotoObjects(supabase, paths);
  return { ok: true, data: null };
}

/** Saves a recorded GPS walk. One RPC call = one transaction: the track and the feature are created together or not at all. */
export async function createFeatureFromTrack(input: unknown): Promise<ActionResult<{ id: string }>> {
  await requireUser();
  const parsed = createTrackFeatureSchema.safeParse(input);
  if (!parsed.success) return failInput(parsed.error.issues[0]?.message);
  const v = parsed.data;
  if (polygonSelfIntersects(v.geometry)) return failCode("invalid_geometry");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_feature_from_track", {
    p_layer_id: v.layerId, p_mode: v.mode, p_track: v.track, p_geometry: v.geometry, p_started_at: v.startedAt, p_ended_at: v.endedAt,
    p_accuracy: v.accuracy, p_title: v.title, p_category: v.category, p_description: v.description, p_survey_date: v.surveyDate ?? null,
    p_properties: v.properties ?? {},
  });
  return typeof data === "string" ? { ok: true, data: { id: data } } : failDb(error);
}
