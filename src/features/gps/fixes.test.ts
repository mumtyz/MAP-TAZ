import { describe, expect, it } from "vitest";
import { accuracyClass, buildTrackInput, createRecorder, distanceM, pushFix, recorderStats, simplify, type GpsFix } from "./fixes";

const T0 = Date.UTC(2026, 10, 9, 1, 0, 0);
// 0.00001 degree of latitude is about 1.11 m.
const fix = (i: number, over: Partial<GpsFix> = {}): GpsFix => ({ lng: 110, lat: -7 - i * 0.00002, accuracy: 4, t: T0 + i * 1000, ...over });
const record = (fixes: GpsFix[], opts = {}) => { const r = createRecorder(opts); for (const f of fixes) pushFix(r, f); return r; };

describe("distanceM", () => {
  it("is about 111 m per 0.001 degree of latitude and 0 for the same point", () => {
    expect(distanceM({ lng: 110, lat: -7 }, { lng: 110, lat: -7.001 })).toBeCloseTo(111.2, 0);
    expect(distanceM({ lng: 110, lat: -7 }, { lng: 110, lat: -7 })).toBe(0);
  });
  it("shrinks east-west distances with latitude", () => {
    const eq = distanceM({ lng: 0, lat: 0 }, { lng: 0.001, lat: 0 });
    const hi = distanceM({ lng: 0, lat: 60 }, { lng: 0.001, lat: 60 });
    expect(hi / eq).toBeCloseTo(0.5, 2);
  });
  it("is within 1 % of the spheroid figure PostGIS gives (110.57 m for 0.001 deg of latitude at 7 S)", () => {
    // The sphere is a little long in the north-south direction near the equator (about +0.6 %): fine for a live readout,
    // which is why saved lengths are measured again by the database.
    const d = distanceM({ lng: 110, lat: -7 }, { lng: 110, lat: -7.001 });
    expect(d / 110.57).toBeGreaterThan(1); expect(d / 110.57).toBeLessThan(1.01);
  });
});

describe("accuracyClass", () => {
  it.each([[3, "good"], [10, "good"], [10.1, "fair"], [30, "fair"], [30.1, "poor"], [null, "unknown"], [Number.NaN, "unknown"]] as const)("%s -> %s", (m, c) => {
    expect(accuracyClass(m as number | null)).toBe(c);
  });
});

describe("recorder", () => {
  it("keeps good, moving readings and measures the distance", () => {
    const r = record([fix(0), fix(1), fix(2), fix(3)]);
    expect(r.points).toHaveLength(4);
    expect(recorderStats(r).distanceM).toBeCloseTo(3 * 2.22, 0);
    expect(recorderStats(r)).toMatchObject({ points: 4, durationS: 3, meanAccuracyM: 4, worstAccuracyM: 4, rejected: 0 });
  });
  it("rejects poor accuracy, standing still, jumps, old timestamps and garbage", () => {
    const r = createRecorder();
    pushFix(r, fix(0));
    expect(pushFix(r, fix(1, { accuracy: 80 })).reason).toBe("accuracy");
    expect(pushFix(r, { ...fix(0), lat: -7.0000001, t: T0 + 1000 }).reason).toBe("too_close");
    expect(pushFix(r, { lng: 110, lat: -6.9, accuracy: 3, t: T0 + 2000 }).reason).toBe("jump");        // 11 km in a second
    expect(pushFix(r, fix(1, { t: T0 - 5 })).reason).toBe("out_of_order");
    expect(pushFix(r, { lng: 200, lat: 0, accuracy: 1, t: T0 + 5000 }).reason).toBe("invalid");
    expect(pushFix(r, { lng: Number.NaN, lat: 0, accuracy: 1, t: T0 + 5000 }).reason).toBe("invalid");
    expect(r.points).toHaveLength(1);
    expect(r.rejected).toMatchObject({ accuracy: 1, too_close: 1, jump: 1, out_of_order: 1, invalid: 2 });
  });
  it("accepts readings without an accuracy value", () => {
    expect(pushFix(createRecorder(), fix(0, { accuracy: null })).kept).toBe(true);
  });
  it("stops at the point limit and says so", () => {
    const r = createRecorder({ maxPoints: 3 });
    for (let i = 0; i < 6; i++) pushFix(r, fix(i));
    expect(r.points).toHaveLength(3); expect(r.capped).toBe(true); expect(r.rejected.limit).toBe(3);
  });
});

describe("simplify", () => {
  it("drops points on a straight line but keeps corners", () => {
    const line: [number, number][] = [[110, -7], [110, -7.0005], [110, -7.001], [110.001, -7.001]];
    expect(simplify(line, 1.5)).toEqual([[110, -7], [110, -7.001], [110.001, -7.001]]);
  });
  it("keeps a bump bigger than the tolerance and removes one smaller", () => {
    const bump = (m: number): [number, number][] => [[110, -7], [110 + m / 110_500, -7.0005], [110, -7.001]];
    expect(simplify(bump(5), 1.5)).toHaveLength(3);
    expect(simplify(bump(0.5), 1.5)).toHaveLength(2);
  });
  it("copes with tiny and degenerate input and long paths", () => {
    expect(simplify([], 1)).toEqual([]); expect(simplify([[1, 1]], 1)).toEqual([[1, 1]]);
    expect(simplify([[1, 1], [1, 1], [1, 1]], 1)).toEqual([[1, 1], [1, 1]]);
    const long: [number, number][] = Array.from({ length: 50_000 }, (_, i) => [110 + Math.sin(i / 50) * 1e-4, -7 - i * 1e-6]);
    expect(simplify(long, 1.5).length).toBeLessThan(long.length);   // no stack overflow
  });
});

describe("buildTrackInput", () => {
  const walk = (n: number) => record(Array.from({ length: n }, (_, i) => fix(i)));
  it("builds a line with the raw track and the measured times", () => {
    const res = buildTrackInput(walk(20), "line");
    if (!res.ok) throw new Error(res.error);
    expect(res.input.track.coordinates).toHaveLength(20);
    expect(res.input.geometry).toMatchObject({ type: "LineString" });
    expect(res.input.geometry.type === "LineString" && res.input.geometry.coordinates).toHaveLength(2);   // a straight walk simplifies to its ends
    expect(res.input.startedAt).toBe(new Date(T0).toISOString());
    expect(res.input.endedAt).toBe(new Date(T0 + 19_000).toISOString());
    expect(res.input.accuracy).toMatchObject({ fixes: 20, mean_accuracy_m: 4, worst_accuracy_m: 4, simplified_points: 2 });
  });
  it("needs two points", () => {
    expect(buildTrackInput(walk(1), "line")).toMatchObject({ ok: false });
  });
  it("builds a closed polygon from a walk around a block", () => {
    const corners: [number, number][] = [[110, -7], [110.0005, -7], [110.0005, -7.0005], [110, -7.0005], [110.00001, -7.00002]];
    const fixes = corners.map(([lng, lat], i) => ({ lng, lat, accuracy: 5, t: T0 + i * 60_000 }));
    const res = buildTrackInput(record(fixes), "polygon");
    if (!res.ok) throw new Error(res.error);
    const g = res.input.geometry;
    if (g.type !== "Polygon") throw new Error("expected a polygon");
    const ring = g.coordinates[0];
    expect(ring[0]).toEqual(ring[ring.length - 1]); expect(ring.length).toBeGreaterThanOrEqual(4);
  });
  it("refuses a polygon with fewer than three corners", () => {
    expect(buildTrackInput(walk(10), "polygon")).toMatchObject({ ok: false, error: expect.stringMatching(/3 corners/) });
  });
  it("refuses a path that crosses itself as a polygon, with advice", () => {
    const bow: [number, number][] = [[110, -7], [110.001, -7.001], [110.001, -7], [110, -7.001]];
    const res = buildTrackInput(record(bow.map(([lng, lat], i) => ({ lng, lat, accuracy: 5, t: T0 + i * 120_000 }))), "polygon");
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/crosses itself/) });
  });
  it("rounds coordinates to about a centimetre", () => {
    const res = buildTrackInput(record([fix(0, { lng: 110.123456789 }), fix(5, { lng: 110.123456789 })]), "line");
    if (!res.ok) throw new Error(res.error);
    expect(res.input.track.coordinates[0][0]).toBe(110.1234568);
  });
  it("thins only the raw track when the payload would pass the server action limit, keeping the ends", () => {
    // A long straight walk: the simplified shape is 2 points, the raw track is far too big (limit raised to reach this branch).
    const n = 60_000;
    const walkFixes = Array.from({ length: n }, (_, i) => ({ lng: 110.1234567, lat: -7 - i * 0.00002, accuracy: 3, t: T0 + i * 1000 }));
    const r = record(walkFixes, { maxPoints: n });
    expect(r.points).toHaveLength(n);
    const res = buildTrackInput(r, "line");
    if (!res.ok) throw new Error(res.error);
    const raw = res.input.track.coordinates;
    expect(raw.length).toBeLessThan(n); expect(raw.length).toBeGreaterThan(1000);
    expect(JSON.stringify(res.input).length).toBeLessThanOrEqual(900_000);
    expect(raw[0]).toEqual([110.1234567, -7]);
    expect(raw.at(-1)).toEqual([110.1234567, Math.round((-7 - (n - 1) * 0.00002) * 1e7) / 1e7]);
    expect(res.input.accuracy).toMatchObject({ fixes: n, simplified_points: 2, stored_points: raw.length });   // honest about what was stored
  });
  it("refuses, with advice, when even the simplified shape is too large", () => {
    // Tolerance 0 keeps every point, so the shape alone passes the limit (and Douglas-Peucker's worst case is not triggered).
    const n = 40_000;
    const walkFixes = Array.from({ length: n }, (_, i) => ({ lng: 110.1234567, lat: -7 - i * 0.00002, accuracy: 3, t: T0 + i * 1000 }));
    const res = buildTrackInput(record(walkFixes, { maxPoints: n, simplifyToleranceM: 0 }), "line");
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/too detailed/) });
  });
  it("with the default limits the largest possible recording fits without thinning", () => {
    const zig = Array.from({ length: 10_000 }, (_, i) => ({ lng: 110 + (i % 2) * 0.0004, lat: -7 - i * 0.00004, accuracy: 3, t: T0 + i * 1000 }));
    const r = record(zig);
    const res = buildTrackInput(r, "line");
    if (!res.ok) throw new Error(res.error);
    expect(res.input.track.coordinates).toHaveLength(10_000);
    expect(JSON.stringify(res.input).length).toBeLessThan(700_000);
  });
});
