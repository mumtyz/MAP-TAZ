import type { DrawnGeometry } from "@/features/map/geometry";
import { polygonSelfIntersects } from "@/features/map/measure";

/** One GPS reading. `t` is epoch milliseconds (the position's own timestamp). */
export type GpsFix = { lng: number; lat: number; accuracy: number | null; t: number };

export const RECORDER_DEFAULTS = {
  /** Readings worse than this are not recorded (a phone indoors can report 100 m or more). */
  maxAccuracyM: 30,
  /** Readings closer than this to the last kept one are noise from standing still. */
  minStepM: 2,
  /** Faster than this between two kept readings is a GPS jump, not movement (250 km/h). */
  maxSpeedMps: 70,
  /**
   * Server actions accept 1 MB per request and the raw track is sent next to the simplified shape, so the raw
   * path is capped. About 2.8 hours at one reading per second.
   */
  maxPoints: 10_000,
  simplifyToleranceM: 1.5,
} as const;
export type RecorderOptions = { [K in keyof typeof RECORDER_DEFAULTS]?: number };

const EARTH_RADIUS_M = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance on a sphere: a live estimate only. Saved tracks are measured by PostGIS on the WGS 84 spheroid. */
export function distanceM(a: { lng: number; lat: number }, b: { lng: number; lat: number }): number {
  const dLat = rad(b.lat - a.lat); const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type AccuracyClass = "good" | "fair" | "poor" | "unknown";
export function accuracyClass(m: number | null | undefined): AccuracyClass {
  if (m == null || !Number.isFinite(m)) return "unknown";
  return m <= 10 ? "good" : m <= 30 ? "fair" : "poor";
}
export const ACCURACY_LABELS: Record<AccuracyClass, string> = { good: "Good", fair: "Fair", poor: "Poor", unknown: "Unknown" };

export type Rejection = "accuracy" | "too_close" | "jump" | "out_of_order" | "limit" | "invalid";
export type Recorder = {
  opts: Required<RecorderOptions>; points: GpsFix[]; rejected: Record<Rejection, number>; distanceM: number; capped: boolean;
};

export function createRecorder(options: RecorderOptions = {}): Recorder {
  return {
    opts: { ...RECORDER_DEFAULTS, ...options } as Required<RecorderOptions>, points: [], distanceM: 0, capped: false,
    rejected: { accuracy: 0, too_close: 0, jump: 0, out_of_order: 0, limit: 0, invalid: 0 },
  };
}

/** Adds a reading if it is usable. Mutates and returns the recorder, plus whether the reading was kept. */
export function pushFix(r: Recorder, fix: GpsFix): { recorder: Recorder; kept: boolean; reason?: Rejection } {
  const reject = (reason: Rejection) => { r.rejected[reason]++; return { recorder: r, kept: false, reason }; };
  if (![fix.lng, fix.lat, fix.t].every(Number.isFinite) || Math.abs(fix.lng) > 180 || Math.abs(fix.lat) > 90) return reject("invalid");
  if (r.points.length >= r.opts.maxPoints) { r.capped = true; return reject("limit"); }
  if (fix.accuracy != null && fix.accuracy > r.opts.maxAccuracyM) return reject("accuracy");
  const last = r.points[r.points.length - 1];
  if (last) {
    if (fix.t <= last.t) return reject("out_of_order");
    const d = distanceM(last, fix);
    if (d < r.opts.minStepM) return reject("too_close");
    if (d / ((fix.t - last.t) / 1000) > r.opts.maxSpeedMps) return reject("jump");
    r.distanceM += d;
  }
  r.points.push(fix);
  return { recorder: r, kept: true };
}

export type RecorderStats = {
  points: number; distanceM: number; durationS: number; meanAccuracyM: number | null; worstAccuracyM: number | null; rejected: number;
};
export function recorderStats(r: Recorder): RecorderStats {
  const acc = r.points.map((p) => p.accuracy).filter((a): a is number => a != null);
  const first = r.points[0]; const last = r.points[r.points.length - 1];
  return {
    points: r.points.length, distanceM: r.distanceM, durationS: first && last ? Math.round((last.t - first.t) / 1000) : 0,
    meanAccuracyM: acc.length ? acc.reduce((s, a) => s + a, 0) / acc.length : null, worstAccuracyM: acc.length ? Math.max(...acc) : null,
    rejected: Object.values(r.rejected).reduce((s, n) => s + n, 0),
  };
}

// --------------------------------------------------------------------------- simplification

type Pos = [number, number];

/**
 * Douglas–Peucker in a local metric projection (equirectangular around the path's mean latitude).
 * Typical walks split evenly (about n log n). A regular zig-zag is the worst case (n squared): about 1.5 s for the
 * 10,000-point recording limit on a desktop, which is one reason that limit exists.
 */
export function simplify(coords: Pos[], toleranceM: number): Pos[] {
  if (coords.length <= 2 || toleranceM <= 0) return coords.slice();
  const lat0 = rad(coords.reduce((s, c) => s + c[1], 0) / coords.length);
  const kx = EARTH_RADIUS_M * Math.cos(lat0) * (Math.PI / 180); const ky = EARTH_RADIUS_M * (Math.PI / 180);
  const xy = coords.map((c) => [c[0] * kx, c[1] * ky] as const);
  const keep = new Uint8Array(coords.length); keep[0] = 1; keep[coords.length - 1] = 1;
  const stack: [number, number][] = [[0, coords.length - 1]];   // iterative: a long walk must not overflow the call stack
  while (stack.length) {
    const [lo, hi] = stack.pop()!;
    let worst = -1; let at = -1;
    const [ax, ay] = xy[lo]; const [bx, by] = xy[hi];
    const dx = bx - ax; const dy = by - ay; const len2 = dx * dx + dy * dy;
    for (let i = lo + 1; i < hi; i++) {
      const [px, py] = xy[i];
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > toleranceM && at > 0) { keep[at] = 1; stack.push([lo, at], [at, hi]); }
  }
  return coords.filter((_, i) => keep[i] === 1);
}

// --------------------------------------------------------------------------- saving a recording

export type TrackInput = {
  mode: "line" | "polygon";
  track: { type: "LineString"; coordinates: Pos[] };
  geometry: DrawnGeometry;
  startedAt: string; endedAt: string;
  accuracy: Record<string, number | string | boolean | null>;
};
export type BuildResult = { ok: true; input: TrackInput } | { ok: false; error: string };

const round7 = (n: number) => Math.round(n * 1e7) / 1e7;   // about 1 cm
export const MAX_PAYLOAD_BYTES = 900_000;                  // under the 1 MB server action limit

/** Takes every n-th point (always keeping the ends) until the JSON fits. Only the raw track is thinned. */
function fitRaw(coords: Pos[], otherBytes: number): Pos[] {
  let out = coords;
  while (out.length > 2 && JSON.stringify(out).length + otherBytes > MAX_PAYLOAD_BYTES) {
    const step = 2; const next = out.filter((_, i) => i % step === 0 || i === out.length - 1);
    if (next.length === out.length) break;
    out = next;
  }
  return out;
}

export function buildTrackInput(r: Recorder, mode: "line" | "polygon"): BuildResult {
  const pts = r.points;
  if (pts.length < 2) return { ok: false, error: "Not enough GPS points yet. Keep recording while you move." };
  const raw: Pos[] = pts.map((p) => [round7(p.lng), round7(p.lat)]);
  const shape = simplify(raw, r.opts.simplifyToleranceM);
  let geometry: DrawnGeometry;
  if (mode === "line") {
    if (shape.length < 2) return { ok: false, error: "The recording is a single spot. Walk along the line you want to capture." };
    geometry = { type: "LineString", coordinates: shape };
  } else {
    const ring = shape.slice();
    const [a, b] = [ring[0], ring[ring.length - 1]];
    if (a[0] === b[0] && a[1] === b[1]) ring.pop();
    if (ring.length < 3) return { ok: false, error: "A polygon needs at least 3 corners. Walk around the area you want to capture." };
    geometry = { type: "Polygon", coordinates: [[...ring, ring[0]]] };
    if (polygonSelfIntersects(geometry)) return { ok: false, error: "Your path crosses itself, so it can't be a polygon. Re-record without crossing your own path." };
  }
  const s = recorderStats(r);
  const geometryBytes = JSON.stringify(geometry).length;
  // The simplified shape cannot be thinned further without changing what the user captured, so say so instead of failing at the server.
  if (geometryBytes + 600 > MAX_PAYLOAD_BYTES) return { ok: false, error: "This recording is too detailed to save in one go. Record a shorter section." };
  const track = { type: "LineString" as const, coordinates: fitRaw(raw, geometryBytes + 600) };
  return {
    ok: true,
    input: {
      mode, track, geometry,
      startedAt: new Date(pts[0].t).toISOString(), endedAt: new Date(pts[pts.length - 1].t).toISOString(),
      accuracy: {
        fixes: s.points, rejected_fixes: s.rejected, simplified_points: shape.length, stored_points: track.coordinates.length,
        mean_accuracy_m: s.meanAccuracyM == null ? null : Math.round(s.meanAccuracyM * 10) / 10,
        worst_accuracy_m: s.worstAccuracyM == null ? null : Math.round(s.worstAccuracyM * 10) / 10,
        max_accuracy_setting_m: r.opts.maxAccuracyM,
      },
    },
  };
}
