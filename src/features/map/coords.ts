export type LngLat = { lng: number; lat: number };

const NUM = String.raw`[-+]?\d+(?:[.,]\d+)?`;
const PAIR = new RegExp(String.raw`^\s*(${NUM})\s*(?:[,;]|\s)\s*(${NUM})\s*$`);

const toNumber = (s: string) => Number(s.replace(",", "."));
const inLat = (v: number) => v >= -90 && v <= 90;
const inLng = (v: number) => v >= -180 && v <= 180;

/**
 * Parses "lat, lng" (the common order) or "lng, lat" in decimal degrees.
 * If the first value cannot be a latitude but the pair works the other way round
 * (e.g. 110.8243, -7.5561), it is read as lng, lat. Returns null when it is not a coordinate pair.
 */
export function parseCoordinateQuery(input: string): LngLat | null {
  const m = PAIR.exec(input);
  if (!m) return null;
  // "-7,5561 110,8243" style decimals are ambiguous with "a,b" pairs, so a comma is a separator unless the
  // text has no other separator and two dots-free numbers; keep it simple: treat the comma as a separator.
  const a = toNumber(m[1].replace(",", "."));
  const b = toNumber(m[2].replace(",", "."));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (inLat(a) && inLng(b)) return { lat: a, lng: b };
  if (inLng(a) && inLat(b)) return { lng: a, lat: b };
  return null;
}

export function formatLngLat({ lng, lat }: LngLat, digits = 6): string {
  return `${lat.toFixed(digits)}, ${lng.toFixed(digits)}`;
}

/** Clamp a map's bounds to valid WGS 84 ranges (zoomed-out maps report longitudes beyond ±180). */
export function clampBounds(b: { west: number; south: number; east: number; north: number }) {
  return {
    west: Math.max(-180, Math.min(180, b.west)), east: Math.max(-180, Math.min(180, b.east)),
    south: Math.max(-90, Math.min(90, b.south)), north: Math.max(-90, Math.min(90, b.north)),
  };
}
