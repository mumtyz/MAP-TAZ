import type { GpsFix } from "./fixes";

/** The subset of `navigator.geolocation` we use (so tests can fake it). */
export type GeoApi = Pick<Geolocation, "watchPosition" | "clearWatch">;

export function geoSupport(env: { isSecureContext?: boolean; geolocation?: unknown } = typeof window === "undefined" ? {} : { isSecureContext: window.isSecureContext, geolocation: navigator.geolocation }): string | null {
  if (!env.geolocation) return "This device or browser can't provide a location.";
  if (env.isSecureContext === false) return "Location needs a secure (https) connection.";
  return null;
}

export function describeGeoError(code: number): string {
  switch (code) {
    case 1: return "Location permission is off. Allow location for this site in your browser or phone settings, then try again.";
    case 2: return "Your position isn't available right now. Move to an open area and try again.";
    case 3: return "Finding your position took too long. Move to an open area and try again.";
    default: return "Couldn't get your position.";
  }
}

export const toFix = (p: GeolocationPosition): GpsFix => ({
  lng: p.coords.longitude, lat: p.coords.latitude, accuracy: Number.isFinite(p.coords.accuracy) ? p.coords.accuracy : null, t: p.timestamp,
});

export type WatchHandle = { stop: () => void };

/** Continuous readings (high accuracy). `onError` gets a user-facing message; permission errors end the watch. */
export function watchFixes(geo: GeoApi, onFix: (f: GpsFix) => void, onError: (message: string, fatal: boolean) => void): WatchHandle {
  const id = geo.watchPosition(
    (p) => onFix(toFix(p)),
    (e) => onError(describeGeoError(e.code), e.code === 1),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
  );
  return { stop: () => geo.clearWatch(id) };
}

export type CaptureResult = { fix: GpsFix; reachedTarget: boolean };

/**
 * Waits for a reading at least as good as `targetM`; after `timeoutMs` settles for the best one seen.
 * Rejects with a message when there was no reading at all.
 */
export function captureBestFix(
  geo: GeoApi, opts: { targetM: number; timeoutMs: number; onProgress?: (best: GpsFix) => void },
  // Wrappers, not the bare functions: a browser's setTimeout throws "Illegal invocation" when called as a method of another object.
  timers: { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void } = {
    set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  },
): { promise: Promise<CaptureResult>; cancel: () => void } {
  let best: GpsFix | null = null; let done = false;
  let finish: (r: CaptureResult) => void = () => {}; let fail: (m: string) => void = () => {};
  const promise = new Promise<CaptureResult>((resolve, reject) => { finish = resolve; fail = (m) => reject(new Error(m)); });
  const settle = (fn: () => void) => { if (done) return; done = true; timers.clear(timer); watch.stop(); fn(); };
  const watch = watchFixes(
    geo,
    (f) => {
      if (!best || (f.accuracy ?? Infinity) < (best.accuracy ?? Infinity)) { best = f; opts.onProgress?.(f); }
      if (f.accuracy != null && f.accuracy <= opts.targetM) settle(() => finish({ fix: f, reachedTarget: true }));
    },
    (message, fatal) => { if (fatal || !best) settle(() => fail(message)); },
  );
  const timer = timers.set(() => settle(() => (best ? finish({ fix: best, reachedTarget: false }) : fail(describeGeoError(3)))), opts.timeoutMs);
  return { promise, cancel: () => settle(() => fail("Cancelled.")) };
}
