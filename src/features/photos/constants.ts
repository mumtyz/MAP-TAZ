/** Shared by the browser upload code and the server-side cleanup. Mirrors the Phase 4 migration. */
export const PHOTO_BUCKET = "photos";
export const PHOTO_LIMITS = {
  perFeature: 20, maxBytes: 2_000_000, maxSide: 8000,
  /** What we aim for: well under the 2 MB cap, and big enough for field evidence. */
  targetLongSide: 2048, thumbLongSide: 320,
} as const;
export type PhotoMime = "image/webp" | "image/jpeg";
