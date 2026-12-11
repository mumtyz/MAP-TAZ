import { PHOTO_LIMITS, type PhotoMime } from "./constants";
import { MAX_INPUT_PIXELS, checkInput, encodingPlan, fitWithin } from "./sizing";

/** Browser-only: decodes a photo, re-encodes it under the size cap and makes a thumbnail. */
export type ProcessedPhoto = {
  blob: Blob; mime: PhotoMime; width: number; height: number;
  thumb: Blob; thumbWidth: number; thumbHeight: number;
};

type Canvas = HTMLCanvasElement | OffscreenCanvas;

function makeCanvas(w: number, h: number): Canvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas"); c.width = w; c.height = h; return c;
}

function toBlob(c: Canvas, type: string, quality: number): Promise<Blob | null> {
  if ("convertToBlob" in c) return c.convertToBlob({ type, quality }).catch(() => null);
  return new Promise((resolve) => c.toBlob(resolve, type, quality));
}

async function draw(bitmap: ImageBitmap, width: number, height: number): Promise<Canvas> {
  const c = makeCanvas(width, height);
  const ctx = c.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new Error("This browser can't process photos.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  return c;
}

/** WebP where the browser can encode it (it silently returns PNG otherwise), JPEG elsewhere. */
async function encode(c: Canvas, quality: number): Promise<{ blob: Blob; mime: PhotoMime } | null> {
  const webp = await toBlob(c, "image/webp", quality);
  if (webp && webp.type === "image/webp") return { blob: webp, mime: "image/webp" };
  const jpeg = await toBlob(c, "image/jpeg", quality);
  return jpeg && jpeg.type === "image/jpeg" ? { blob: jpeg, mime: "image/jpeg" } : null;
}

export async function processPhoto(file: File): Promise<ProcessedPhoto> {
  const check = checkInput(file);
  if (!check.ok) throw new Error(check.error);

  // "from-image" applies the EXIF rotation. Re-encoding through a canvas also drops all metadata, including the
  // GPS position the camera embedded: the feature's own captured position is what we keep.
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch { throw new Error("That file couldn't be read as a photo."); }
  try {
    if (bitmap.width * bitmap.height > MAX_INPUT_PIXELS) throw new Error("That photo has too many pixels to process here.");
    let last: { blob: Blob; mime: PhotoMime; width: number; height: number } | null = null;
    for (const step of encodingPlan()) {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, step.longSide);
      const out = await encode(await draw(bitmap, width, height), step.quality);
      if (!out) throw new Error("This browser can't encode photos.");
      last = { ...out, width, height };
      if (out.blob.size <= PHOTO_LIMITS.maxBytes) break;
    }
    if (!last || last.blob.size > PHOTO_LIMITS.maxBytes) throw new Error("That photo is too detailed to shrink under 2 MB.");

    const t = fitWithin(bitmap.width, bitmap.height, PHOTO_LIMITS.thumbLongSide);
    const thumbOut = await encode(await draw(bitmap, t.width, t.height), 0.7);
    if (!thumbOut) throw new Error("This browser can't encode photos.");
    // The thumbnail's extension follows the main image's MIME type (the database derives both paths from one type).
    const thumb = thumbOut.mime === last.mime ? thumbOut.blob : (await toBlob(await draw(bitmap, t.width, t.height), last.mime, 0.7)) ?? thumbOut.blob;
    if (thumb.type !== last.mime) throw new Error("This browser can't encode photos.");
    return { ...last, thumb, thumbWidth: t.width, thumbHeight: t.height };
  } finally {
    bitmap.close();
  }
}
