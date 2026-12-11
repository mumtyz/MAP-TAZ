import { PHOTO_LIMITS } from "./constants";

export const ACCEPTED_INPUT = ["image/jpeg", "image/png", "image/webp"] as const;
/** A decoded 8000 x 8000 bitmap is about 256 MB of memory: refuse inputs that big before decoding. */
export const MAX_INPUT_BYTES = 40_000_000;
export const MAX_INPUT_PIXELS = 64_000_000;

/** Scale to fit a long-side limit, never enlarging; dimensions are whole pixels of at least 1. */
export function fitWithin(width: number, height: number, longSide: number): { width: number; height: number } {
  const scale = Math.min(1, longSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** What to try, in order: lower the quality first, then the size, until the file fits under the cap. */
export function encodingPlan(longSide: number = PHOTO_LIMITS.targetLongSide): { longSide: number; quality: number }[] {
  const plan: { longSide: number; quality: number }[] = [];
  for (const side of [longSide, Math.round(longSide * 0.75), Math.round(longSide * 0.5), Math.round(longSide * 0.35)]) {
    for (const quality of [0.82, 0.7, 0.58]) plan.push({ longSide: side, quality });
  }
  return plan;
}

export type InputCheck = { ok: true } | { ok: false; error: string };
export function checkInput(file: { type: string; size: number; name?: string }): InputCheck {
  if (file.size <= 0) return { ok: false, error: "That file is empty." };
  if (file.size > MAX_INPUT_BYTES) return { ok: false, error: "That photo is too large (over 40 MB)." };
  if (!(ACCEPTED_INPUT as readonly string[]).includes(file.type)) {
    const heic = /heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name ?? "");
    return { ok: false, error: heic ? "HEIC photos can't be read by this browser. Take the photo in JPEG mode, or share it as JPEG." : "Use a JPEG, PNG or WebP photo." };
  }
  return { ok: true };
}

/** Keep only the base name: folder names from the device can carry personal information. */
export function safeFilename(name: string | undefined | null): string | null {
  const base = (name ?? "").split(/[\\/]/).pop()?.replace(/[\u0000-\u001f]/g, "").trim() ?? "";
  return base ? base.slice(0, 255) : null;
}
