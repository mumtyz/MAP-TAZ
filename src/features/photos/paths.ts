import { PHOTO_BUCKET, type PhotoMime } from "./constants";

/** Object names are {project}/{feature}/{photo}[_thumb].{ext}; the database rejects anything else (photos_before_insert). */
export const extFor = (mime: PhotoMime): "webp" | "jpg" => (mime === "image/webp" ? "webp" : "jpg");

export function photoPaths(projectId: string, featureId: string, photoId: string, mime: PhotoMime) {
  const base = `${projectId}/${featureId}/${photoId}`;
  const ext = extFor(mime);
  return { storagePath: `${base}.${ext}`, thumbnailPath: `${base}_thumb.${ext}` };
}

export const PHOTO_BUCKET_NAME = PHOTO_BUCKET;
