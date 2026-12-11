import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid } from "@/lib/uuid";
import { PHOTO_BUCKET, PHOTO_LIMITS, type PhotoMime } from "./constants";
import { photoPaths } from "./paths";
import { processPhoto } from "./process";
import { safeFilename } from "./sizing";

/** Browser-side photo access. Everything runs as the signed-in user: the table policies and the Storage policies decide. */
export type PhotoItem = {
  id: string; featureId: string; storagePath: string; thumbnailPath: string; filename: string | null;
  mime: PhotoMime; width: number; height: number; size: number; createdBy: string | null; createdAt: string;
};

const COLUMNS = "id, feature_id, storage_path, thumbnail_path, original_filename, mime_type, width, height, file_size, created_by, created_at";
type Raw = Record<string, unknown>;

export function mapPhotoRow(r: Raw): PhotoItem | null {
  if (typeof r.id !== "string" || typeof r.storage_path !== "string" || typeof r.thumbnail_path !== "string") return null;
  if (r.mime_type !== "image/webp" && r.mime_type !== "image/jpeg") return null;
  return {
    id: r.id, featureId: String(r.feature_id), storagePath: r.storage_path, thumbnailPath: r.thumbnail_path,
    filename: typeof r.original_filename === "string" ? r.original_filename : null, mime: r.mime_type,
    width: Number(r.width), height: Number(r.height), size: Number(r.file_size),
    createdBy: typeof r.created_by === "string" ? r.created_by : null, createdAt: String(r.created_at ?? ""),
  };
}

export async function listPhotos(sb: SupabaseClient, featureId: string): Promise<PhotoItem[]> {
  if (!isUuid(featureId)) return [];
  const { data, error } = await sb.from("photos").select(COLUMNS).eq("feature_id", featureId).order("created_at");
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((r) => mapPhotoRow(r) ?? []);
}

/** The bucket is private: photos are shown through short-lived signed links. */
export async function signedUrls(sb: SupabaseClient, paths: string[], expiresInSeconds = 3600): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data, error } = await sb.storage.from(PHOTO_BUCKET).createSignedUrls(paths, expiresInSeconds);
  if (error) throw new Error(error.message);
  const out: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
  return out;
}

async function removeQuietly(sb: SupabaseClient, paths: string[]) {
  try { await sb.storage.from(PHOTO_BUCKET).remove(paths); } catch { /* best effort: an unreachable private file is harmless */ }
}

/**
 * Processes, uploads and records one photo. Files first, then the row; if anything fails the files are removed again,
 * so a failed upload never leaves a row pointing at nothing or files nobody can reach.
 */
export async function uploadPhoto(sb: SupabaseClient, args: { projectId: string; featureId: string; file: File }): Promise<PhotoItem> {
  const processed = await processPhoto(args.file);
  const id = crypto.randomUUID();
  const { storagePath, thumbnailPath } = photoPaths(args.projectId, args.featureId, id, processed.mime);
  const store = sb.storage.from(PHOTO_BUCKET);
  const opts = { contentType: processed.mime, upsert: false, cacheControl: "31536000" };

  const main = await store.upload(storagePath, processed.blob, opts);
  if (main.error) throw new Error(uploadMessage(main.error.message));
  const thumb = await store.upload(thumbnailPath, processed.thumb, opts);
  if (thumb.error) { await removeQuietly(sb, [storagePath]); throw new Error(uploadMessage(thumb.error.message)); }

  const { data, error } = await sb.from("photos").insert({
    id, feature_id: args.featureId, storage_path: storagePath, thumbnail_path: thumbnailPath,
    original_filename: safeFilename(args.file.name), mime_type: processed.mime, width: processed.width, height: processed.height, file_size: processed.blob.size,
  }).select(COLUMNS).single();
  const item = data ? mapPhotoRow(data) : null;
  if (!item) {
    await removeQuietly(sb, [storagePath, thumbnailPath]);
    throw new Error(error?.message === "photo_limit" ? `A feature can have at most ${PHOTO_LIMITS.perFeature} photos.` : "Couldn't save the photo. Try again.");
  }
  return item;
}

function uploadMessage(message: string): string {
  return /row-level security|not allowed|403|unauthori/i.test(message) ? "You don't have permission to add photos to this feature." : "Couldn't upload the photo. Check your connection and try again.";
}

/** Row first (the source of truth), then the files. Returns false when nothing was deleted (not allowed or already gone). */
export async function deletePhoto(sb: SupabaseClient, photo: PhotoItem): Promise<boolean> {
  const { data, error } = await sb.from("photos").delete().eq("id", photo.id).select("id");
  if (error) throw new Error("Couldn't delete the photo.");
  if (!data?.length) return false;
  await removeQuietly(sb, [photo.storagePath, photo.thumbnailPath]);
  return true;
}
