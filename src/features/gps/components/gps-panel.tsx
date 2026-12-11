"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Footprints, Hexagon, LocateFixed, Route } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatLength } from "@/features/map/measure";
import type { MapNotice } from "@/features/map/types";
import {
  ACCURACY_LABELS, accuracyClass, buildTrackInput, createRecorder, pushFix, recorderStats,
  type GpsFix, type Recorder, type RecorderStats, type TrackInput,
} from "../fixes";
import { captureBestFix, geoSupport, watchFixes, type WatchHandle } from "../geolocation";
import { EMPTY_LIVE, type LiveState } from "../live";

type Props = {
  disabled: boolean;
  onLive: (live: LiveState) => void;
  onPoint: (fix: GpsFix, reachedTarget: boolean) => void;
  onTrack: (input: TrackInput) => void;
  onNotice: (n: MapNotice) => void;
  onActive: (active: boolean) => void;
};

type Phase = { kind: "idle" } | { kind: "locating" } | { kind: "recording"; mode: "line" | "polygon" };

export const POINT_TARGET_M = 10;
const POINT_TIMEOUT_MS = 25_000;

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const badgeVariant = { good: "secondary", fair: "outline", poor: "warning", unknown: "outline" } as const;

export function GpsPanel({ disabled, onLive, onPoint, onTrack, onNotice, onActive }: Props) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [best, setBest] = useState<GpsFix | null>(null);
  const [stats, setStats] = useState<RecorderStats | null>(null);
  const [current, setCurrent] = useState<GpsFix | null>(null);
  const [limit, setLimit] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);

  const recorder = useRef<Recorder | null>(null);
  const watch = useRef<WatchHandle | null>(null);
  const capture = useRef<{ cancel: () => void } | null>(null);
  const bestRef = useRef<GpsFix | null>(null);
  const usingBest = useRef(false);
  const wake = useRef<WakeLockSentinel | null>(null);
  const callbacks = useRef({ onLive, onNotice, onPoint, onTrack, onActive });
  useEffect(() => { callbacks.current = { onLive, onNotice, onPoint, onTrack, onActive }; });

  const releaseWake = () => { void wake.current?.release().catch(() => {}); wake.current = null; };
  const acquireWake = async () => {
    try { wake.current = (await navigator.wakeLock?.request("screen")) ?? null; } catch { /* best effort: some browsers refuse */ }
  };

  const stopAll = useCallback(() => {
    watch.current?.stop(); watch.current = null;
    capture.current?.cancel(); capture.current = null;
    releaseWake();
    recorder.current = null; bestRef.current = null;
    setBest(null); setStats(null); setCurrent(null); setLimit(false); setWarning(null);
    setPhase({ kind: "idle" });
    callbacks.current.onLive(EMPTY_LIVE);
    callbacks.current.onActive(false);
  }, []);

  useEffect(() => stopAll, [stopAll]);   // leaving the page ends any capture
  useEffect(() => {                      // the screen lock is released when the tab is hidden: take it again on return
    const onVisible = () => { if (document.visibilityState === "visible" && watch.current) void acquireWake(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const unsupported = () => {
    const problem = geoSupport();
    if (problem) callbacks.current.onNotice({ kind: "error", text: problem });
    return problem != null;
  };

  const startPoint = () => {
    if (unsupported()) return;
    usingBest.current = false; bestRef.current = null;
    setPhase({ kind: "locating" }); callbacks.current.onActive(true);
    const c = captureBestFix(navigator.geolocation, {
      targetM: POINT_TARGET_M, timeoutMs: POINT_TIMEOUT_MS,
      onProgress: (f) => { bestRef.current = f; setBest(f); callbacks.current.onLive({ position: f, track: [] }); },
    });
    capture.current = c;
    c.promise.then(
      (r) => { capture.current = null; stopAll(); callbacks.current.onPoint(r.fix, r.reachedTarget); },
      (e: Error) => {
        capture.current = null;
        if (usingBest.current && bestRef.current) { const f = bestRef.current; stopAll(); callbacks.current.onPoint(f, false); return; }
        stopAll();
        if (e.message !== "Cancelled.") callbacks.current.onNotice({ kind: "error", text: e.message });
      },
    );
  };

  /** "Use this position": stop waiting and take the best reading so far. */
  const useBest = () => { usingBest.current = true; capture.current?.cancel(); };

  const startRecording = (mode: "line" | "polygon") => {
    if (unsupported()) return;
    const rec = createRecorder();
    recorder.current = rec;
    setPhase({ kind: "recording", mode }); setStats(recorderStats(rec)); setLimit(false); setWarning(null);
    callbacks.current.onActive(true);
    void acquireWake();
    watch.current = watchFixes(
      navigator.geolocation,
      (fix) => {
        const r = recorder.current;
        if (!r) return;
        pushFix(r, fix);
        setCurrent(fix); setStats(recorderStats(r)); setLimit(r.capped); setWarning(null);   // a reading arrived: any earlier hiccup is over
        callbacks.current.onLive({ position: fix, track: r.points.map((p) => [p.lng, p.lat]) });
        if (r.capped) { watch.current?.stop(); watch.current = null; }   // nothing more can be kept: stop using the battery
      },
      (message, fatal) => {
        if (fatal) { stopAll(); callbacks.current.onNotice({ kind: "error", text: message }); } else setWarning(message);
      },
    );
  };

  const finish = () => {
    const r = recorder.current;
    if (!r || phase.kind !== "recording") return;
    const built = buildTrackInput(r, phase.mode);
    if (!built.ok) return callbacks.current.onNotice({ kind: "error", text: built.error });
    stopAll();
    callbacks.current.onTrack(built.input);
  };

  if (phase.kind === "idle") {
    return (
      <div role="group" aria-label="GPS" className="flex items-center gap-1 rounded-xl border bg-card p-1 shadow-lg">
        <GpsButton icon={LocateFixed} label="Capture my position as a point" short="Point here" disabled={disabled} onClick={startPoint} />
        <GpsButton icon={Route} label="Record a line by walking or driving" short="Record line" disabled={disabled} onClick={() => startRecording("line")} />
        <GpsButton icon={Hexagon} label="Record an area by walking its edge" short="Record area" disabled={disabled} onClick={() => startRecording("polygon")} />
      </div>
    );
  }

  if (phase.kind === "locating") {
    const cls = accuracyClass(best?.accuracy);
    return (
      <div className="w-72 max-w-[calc(100vw-1.5rem)] space-y-2 rounded-xl border bg-card p-3 text-sm shadow-lg" data-testid="gps-locating">
        <p role="status" className="flex items-center gap-2 font-medium"><LocateFixed aria-hidden="true" className="size-4 animate-pulse text-primary" />Finding your position…</p>
        <p className="text-xs text-muted-foreground">
          {best?.accuracy != null ? <>Accuracy ±{Math.round(best.accuracy)} m <Badge variant={badgeVariant[cls]}>{ACCURACY_LABELS[cls]}</Badge>. Waiting for ±{POINT_TARGET_M} m or better.</> : "Waiting for the first reading. Stay in the open if you can."}
        </p>
        <div className="flex gap-2">
          <Button type="button" size="sm" disabled={!best} onClick={useBest}>Use this position</Button>
          <Button type="button" size="sm" variant="outline" onClick={stopAll}>Cancel</Button>
        </div>
      </div>
    );
  }

  const cls = accuracyClass(current?.accuracy);
  const canFinish = (stats?.points ?? 0) >= 2;
  return (
    <div className="w-72 max-w-[calc(100vw-1.5rem)] space-y-2 rounded-xl border bg-card p-3 text-sm shadow-lg" data-testid="gps-recording">
      <p role="status" className="flex items-center gap-2 font-medium">
        <span aria-hidden="true" className="size-2.5 animate-pulse rounded-full bg-destructive" />
        {limit ? "Recording limit reached" : `Recording ${phase.mode === "line" ? "a line" : "an area"}`}
      </p>
      <dl className="grid grid-cols-3 gap-2 text-xs">
        <div><dt className="text-muted-foreground">Points</dt><dd className="font-medium" data-testid="gps-points">{stats?.points ?? 0}</dd></div>
        <div><dt className="text-muted-foreground">Distance</dt><dd className="font-medium">{formatLength(stats?.distanceM ?? 0)}</dd></div>
        <div><dt className="text-muted-foreground">Time</dt><dd className="font-medium">{fmtTime(stats?.durationS ?? 0)}</dd></div>
      </dl>
      <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        {current?.accuracy != null ? <>Accuracy ±{Math.round(current.accuracy)} m <Badge variant={badgeVariant[cls]}>{ACCURACY_LABELS[cls]}</Badge></> : "Waiting for a reading…"}
        {stats && stats.rejected > 0 ? <span>· {stats.rejected} skipped</span> : null}
      </p>
      {limit ? <p className="text-xs">That&rsquo;s the most points one recording can hold. Save it now, then record the next part separately.</p> : null}
      {warning ? <p role="alert" className="text-xs text-destructive">{warning}</p> : null}
      <p className="flex items-center gap-1 text-xs text-muted-foreground"><Footprints aria-hidden="true" className="size-3.5" />Keep this screen open while you move.</p>
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={!canFinish} onClick={finish}>Finish and save</Button>
        <Button type="button" size="sm" variant="outline" onClick={stopAll}>Cancel</Button>
      </div>
    </div>
  );
}

function GpsButton({ icon: Icon, label, short, disabled, onClick }: { icon: typeof Route; label: string; short: string; disabled: boolean; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" className="h-11 gap-1.5 px-2.5" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      <Icon aria-hidden="true" className="size-5" /><span className="text-xs">{short}</span>
    </Button>
  );
}
