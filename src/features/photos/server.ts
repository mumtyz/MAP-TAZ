import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PHOTO_BUCKET } from "./constants";

/**
 * Removing photo rows (directly or through a cascade from a feature, layer or project) does not remove the files:
 * Storage is a separate service. Callers collect the paths first, delete the data, then remove the objects.
 * Failures here only leave unreachable private files behind, so they are logged, not shown to the user.
 */
export type PhotoScope = { featureId: string } | { layerId: string } | { projectId: string };

const PAGE = 500;

export async function listPhotoPaths(sb: SupabaseClient, scope: PhotoScope): Promise<string[]> {
  const out: string[] = [];
  for (let from = 0; ; from += PAGE) {
    // A layer's photos are found through their features (the join is inner, so photos of other layers drop out).
    const columns = "layerId" in scope ? "storage_path, thumbnail_path, features!inner(layer_id)" : "storage_path, thumbnail_path";
    let q = sb.from("photos").select(columns).order("id").range(from, from + PAGE - 1);
    if ("featureId" in scope) q = q.eq("feature_id", scope.featureId);
    else if ("layerId" in scope) q = q.eq("features.layer_id", scope.layerId);
    else q = q.eq("project_id", scope.projectId);
    const { data, error } = await q;
    if (error) throw new Error(`photo path lookup failed: ${error.code ?? ""}`);
    for (const r of (data ?? []) as unknown as { storage_path: string; thumbnail_path: string }[]) out.push(r.storage_path, r.thumbnail_path);
    if ((data?.length ?? 0) < PAGE) return out;
  }
}

export async function removePhotoObjects(sb: SupabaseClient, paths: string[]): Promise<void> {
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await sb.storage.from(PHOTO_BUCKET).remove(paths.slice(i, i + 100));
    if (error) console.error("photo cleanup failed", error.message);
  }
}
