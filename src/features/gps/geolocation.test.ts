import { describe, expect, it, vi } from "vitest";
import { captureBestFix, describeGeoError, geoSupport, watchFixes, type GeoApi } from "./geolocation";

type Ok = (p: GeolocationPosition) => void; type Err = (e: GeolocationPositionError) => void;
const pos = (lat: number, lng: number, accuracy: number, t = 1000): GeolocationPosition => ({ coords: { latitude: lat, longitude: lng, accuracy } as GeolocationCoordinates, timestamp: t } as GeolocationPosition);

function fakeGeo() {
  let ok: Ok = () => {}; let err: Err = () => {}; const cleared: number[] = [];
  const geo: GeoApi = { watchPosition: (s, e) => { ok = s; err = e ?? (() => {}); return 7; }, clearWatch: (id) => { cleared.push(id); } };
  return { geo, emit: (p: GeolocationPosition) => ok(p), fail: (code: number) => err({ code } as GeolocationPositionError), cleared };
}

describe("geoSupport / describeGeoError", () => {
  it("explains why location is unavailable", () => {
    expect(geoSupport({})).toMatch(/can't provide a location/);
    expect(geoSupport({ geolocation: {}, isSecureContext: false })).toMatch(/https/);
    expect(geoSupport({ geolocation: {}, isSecureContext: true })).toBeNull();
  });
  it("has a distinct message per error code", () => {
    const m = [1, 2, 3, 9].map(describeGeoError);
    expect(new Set(m).size).toBe(4);
    expect(m[0]).toMatch(/permission/i);
  });
});

describe("watchFixes", () => {
  it("maps positions and stops the watch", () => {
    const f = fakeGeo(); const got: unknown[] = [];
    const h = watchFixes(f.geo, (x) => got.push(x), () => {});
    f.emit(pos(-7.5, 110.8, 4.2, 123));
    expect(got).toEqual([{ lat: -7.5, lng: 110.8, accuracy: 4.2, t: 123 }]);
    h.stop(); expect(f.cleared).toEqual([7]);
  });
  it("flags permission errors as fatal", () => {
    const f = fakeGeo(); const errs: [string, boolean][] = [];
    watchFixes(f.geo, () => {}, (m, fatal) => errs.push([m, fatal]));
    f.fail(1); f.fail(3);
    expect(errs.map((e) => e[1])).toEqual([true, false]);
  });
});

describe("captureBestFix", () => {
  const timers = () => { let fn: () => void = () => {}; return { set: ((f: () => void) => { fn = f; return 1; }), clear: (() => {}), fire: () => fn() }; };

  it("resolves as soon as the target accuracy is reached, and stops watching", async () => {
    const f = fakeGeo(); const t = timers(); const progress: number[] = [];
    const c = captureBestFix(f.geo, { targetM: 10, timeoutMs: 20_000, onProgress: (b) => progress.push(b.accuracy!) }, t);
    f.emit(pos(1, 1, 40)); f.emit(pos(1, 1, 25)); f.emit(pos(1, 1, 30)); f.emit(pos(1, 1, 8));
    await expect(c.promise).resolves.toMatchObject({ reachedTarget: true, fix: { accuracy: 8 } });
    expect(progress).toEqual([40, 25, 8]);   // only improvements are reported
    expect(f.cleared).toEqual([7]);
  });
  it("settles for the best reading when time runs out", async () => {
    const f = fakeGeo(); const t = timers();
    const c = captureBestFix(f.geo, { targetM: 5, timeoutMs: 1000 }, t);
    f.emit(pos(1, 1, 40)); f.emit(pos(1, 1, 22));
    t.fire();
    await expect(c.promise).resolves.toMatchObject({ reachedTarget: false, fix: { accuracy: 22 } });
  });
  it("fails with a message when nothing arrived or permission is denied", async () => {
    const a = fakeGeo(); const ta = timers();
    const ca = captureBestFix(a.geo, { targetM: 5, timeoutMs: 1000 }, ta); ta.fire();
    await expect(ca.promise).rejects.toThrow(/too long/);
    const b = fakeGeo();
    const cb = captureBestFix(b.geo, { targetM: 5, timeoutMs: 1000 }, timers()); b.fail(1);
    await expect(cb.promise).rejects.toThrow(/permission/i);
  });
  it("keeps going after a transient error when a reading exists, and can be cancelled", async () => {
    const f = fakeGeo(); const t = timers();
    const c = captureBestFix(f.geo, { targetM: 5, timeoutMs: 1000 }, t);
    f.emit(pos(1, 1, 30)); f.fail(2); f.emit(pos(1, 1, 3));
    await expect(c.promise).resolves.toMatchObject({ fix: { accuracy: 3 } });
    const g = fakeGeo(); const c2 = captureBestFix(g.geo, { targetM: 5, timeoutMs: 1000 }, timers()); c2.cancel();
    await expect(c2.promise).rejects.toThrow(/Cancelled/); expect(g.cleared).toEqual([7]);
    vi.restoreAllMocks();
  });

  it("uses the real timers the way a browser allows: as plain functions, never as methods of another object", async () => {
    // Browsers throw "Illegal invocation" for setTimeout/clearTimeout called with a foreign `this`; Node does not, so enforce it here.
    const realSet = globalThis.setTimeout; const realClear = globalThis.clearTimeout;
    const strict = <F extends (...a: never[]) => unknown>(f: F) => function (this: unknown, ...a: Parameters<F>) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
      return f(...a);
    };
    globalThis.setTimeout = strict(realSet as (...a: never[]) => unknown) as unknown as typeof setTimeout;
    globalThis.clearTimeout = strict(realClear as (...a: never[]) => unknown) as unknown as typeof clearTimeout;
    try {
      const f = fakeGeo();
      const c = captureBestFix(f.geo, { targetM: 10, timeoutMs: 20_000 });   // default timers
      f.emit(pos(1, 1, 5));
      await expect(c.promise).resolves.toMatchObject({ reachedTarget: true });
    } finally { globalThis.setTimeout = realSet; globalThis.clearTimeout = realClear; }
  });
});
