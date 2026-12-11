"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import bbox from "@turf/bbox";
import { FullscreenControl, GeolocateControl, Map as MapLibreMap, NavigationControl, ScaleControl, setWorkerUrl, type MapMouseEvent } from "maplibre-gl";
import type { TerraDraw } from "terra-draw";
import { ArrowLeft, Layers, Shapes, TriangleAlert } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { basemapToStyle, pickDefaultBasemap, type Basemap } from "@/config/basemaps";
import { createFeature, createFeatureFromTrack, createLayer, deleteFeature, deleteLayer, renameLayer, updateFeatureAttributes, updateFeatureGeometry } from "@/features/map/actions";
import { fetchFeatureDetail, fetchFeatures, fetchLayerExtent } from "@/features/map/client-api";
import { clampBounds } from "@/features/map/coords";
import { createDraw, finishDrawingViaKeyboard } from "@/features/map/draw-engine";
import { drawnGeometrySchema, layerAccepts, toolForGeometryType, type DrawTool } from "@/features/map/geometry";
import { compareLayers } from "@/features/map/layers";
import { HIT_LAYERS, applyOverlayState, installOverlays, setLiveData, setOverlayData } from "@/features/map/overlays";
import { canCreateFeature, canDeleteLayer, canManageLayers } from "@/features/map/permissions";
import type { Attrs, Mode } from "@/features/map/state";
import type { Bounds, FeatureDetail, LayerRow, MapNotice, SearchHit } from "@/features/map/types";
import type { ProjectRole } from "@/features/projects/roles";
import type { GpsFix, TrackInput } from "@/features/gps/fixes";
import { EMPTY_LIVE, liveCollection, type LiveState } from "@/features/gps/live";
import { GpsPanel } from "@/features/gps/components/gps-panel";
import type { CustomField, Properties } from "@/features/survey/types";
import { CoordReadout } from "./coord-readout";
import { DrawToolbar } from "./draw-toolbar";
import { FeaturePanel } from "./feature-panel";
import { LayerPanel } from "./layer-panel";
import { MapSearch } from "./map-search";

type Props = {
  project: { id: string; name: string; defaultBasemap: string | null; role: ProjectRole };
  userId: string; initialLayers: LayerRow[]; initialFields: CustomField[]; initialExtent: Bounds | null; basemaps: Basemap[]; basemapError?: string;
};

const DEFAULT_CENTER: [number, number] = [118, -2.5]; // neutral overview; the project's own extent is used when it has data
const noop = () => {};
type Handlers = { refresh: () => void; onClick: (e: MapMouseEvent) => void; onFinish: (id: string, ctx: { action: string; mode: string }) => void; onDeselect: () => void };

export default function MapWorkspace({ project, userId, initialLayers, initialFields, initialExtent, basemaps, basemapError }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const fetchSeq = useRef(0);
  const detailSeq = useRef(0);
  const moveTimer = useRef<number | undefined>(undefined);
  const restyling = useRef(false); // set while a basemap switch is in flight: setStyle() wipes our layers and Terra Draw
  const latest = useRef<Handlers>({ refresh: noop, onClick: noop, onFinish: noop, onDeselect: noop });

  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [styleVersion, setStyleVersion] = useState(0);
  const [layers, setLayers] = useState<LayerRow[]>(initialLayers);
  const [visible, setVisible] = useState<Record<string, boolean>>(() => Object.fromEntries(initialLayers.map((l) => [l.id, l.visible])));
  const [activeLayerId, setActiveLayerId] = useState<string | null>(initialLayers[0]?.id ?? null);
  const [basemapId, setBasemapId] = useState(() => pickDefaultBasemap(basemaps, project.defaultBasemap).id);
  const [mode, setMode] = useState<Mode>({ kind: "browse" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FeatureDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [notice, setNotice] = useState<MapNotice | null>(basemapError ? { kind: "error", text: basemapError } : null);
  const [truncated, setTruncated] = useState(false);
  const [undoable, setUndoable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<"layers" | "feature" | null>(null);
  const [live, setLive] = useState<LiveState>(EMPTY_LIVE);   // GPS position and path while capturing
  const [gpsActive, setGpsActive] = useState(false);

  const role = project.role;
  const canDraw = canCreateFeature(role);
  const showFeature = mode.kind === "draft" || mode.kind === "edit" || selectedId != null;

  // ----------------------------------------------------------------- data
  const refresh = useCallback(async () => {
    const m = mapRef.current;
    if (!m) return;
    const seq = ++fetchSeq.current;
    const b = m.getBounds();
    const c = clampBounds({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() });
    try {
      const { collection, truncated: t } = await fetchFeatures(supabase, project.id, [c.west, c.south, c.east, c.north]);
      if (seq !== fetchSeq.current) return;
      setOverlayData(m, collection);
      setTruncated(t);
    } catch {
      if (seq === fetchSeq.current) setNotice({ kind: "error", text: "Couldn't load features. Check your connection." });
    }
  }, [supabase, project.id]);

  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    setDetail(null);
    const seq = ++detailSeq.current;
    if (!id) { setSheet(null); setDetailLoading(false); return; }
    setSheet("feature");
    setDetailLoading(true);
    fetchFeatureDetail(supabase, id)
      .then((d) => {
        if (seq !== detailSeq.current) return;
        setDetail(d); setDetailLoading(false);
        if (!d) { setSelectedId(null); setNotice({ kind: "error", text: "That feature is no longer available." }); }
      })
      .catch(() => { if (seq === detailSeq.current) { setDetailLoading(false); setNotice({ kind: "error", text: "Couldn't load the feature." }); } });
  }, [supabase]);

  // ----------------------------------------------------------------- map lifecycle
  useEffect(() => {
    if (!containerRef.current) return;
    // The worker is copied to /public by scripts/copy-maplibre-worker.mjs (bundlers cannot resolve it themselves).
    setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
    const start = pickDefaultBasemap(basemaps, project.defaultBasemap);
    const m = new MapLibreMap({
      container: containerRef.current, style: basemapToStyle(start) as never, center: DEFAULT_CENTER, zoom: 3.8,
      attributionControl: { compact: true }, maxPitch: 0,
    });
    mapRef.current = m;
    m.addControl(new NavigationControl({ showCompass: true, visualizePitch: false }), "top-right");
    m.addControl(new GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false, showAccuracyCircle: true }), "top-right");
    m.addControl(new FullscreenControl({ container: containerRef.current.parentElement ?? undefined }), "top-right");
    m.addControl(new ScaleControl({ unit: "metric" }), "bottom-right");

    const attachDraw = () => {
      drawRef.current = createDraw(m);
      const draw = drawRef.current;
      draw.on("finish", (id, ctx) => latest.current.onFinish(String(id), ctx));
      draw.on("deselect", () => latest.current.onDeselect());
      draw.on("change", () => setUndoable(draw.canUndo()));
    };
    const build = () => { installOverlays(m); attachDraw(); setStyleVersion((v) => v + 1); latest.current.refresh(); };

    m.on("load", () => {
      build();
      if (initialExtent) m.fitBounds([[initialExtent[0], initialExtent[1]], [initialExtent[2], initialExtent[3]]], { padding: 80, maxZoom: 17, duration: 0 });
      setMap(m);
    });
    m.on("style.load", () => { if (restyling.current && mapRef.current === m) { restyling.current = false; build(); } });
    m.on("moveend", () => { window.clearTimeout(moveTimer.current); moveTimer.current = window.setTimeout(() => latest.current.refresh(), 250); });
    m.on("click", (e) => latest.current.onClick(e));

    return () => {
      window.clearTimeout(moveTimer.current);
      try { drawRef.current?.stop(); } catch { /* already stopped */ }
      drawRef.current = null; mapRef.current = null;
      m.remove();
      setMap(null);
    };
  }, [basemaps, initialExtent, project.defaultBasemap]);

  useEffect(() => {
    if (!map) return;
    applyOverlayState(map, {
      layerIds: layers.map((l) => l.id),
      visibleLayerIds: layers.filter((l) => visible[l.id] !== false).map((l) => l.id),
      selectedId: mode.kind === "edit" ? null : selectedId,
      hiddenFeatureId: mode.kind === "edit" ? mode.featureId : null,
    });
  }, [map, layers, visible, selectedId, mode, styleVersion]);

  // Your GPS position, the path so far and an unsaved GPS shape (hand-drawn drafts live in Terra Draw instead).
  useEffect(() => {
    if (map) setLiveData(map, liveCollection(live, mode.kind === "draft" && mode.gps ? mode.geometry : null));
  }, [map, live, mode, styleVersion]);

  // While GPS is in use the map follows you once you near the edge of the screen. Dragging the map yourself stops that until the next session.
  const following = useRef(true);
  useEffect(() => { if (gpsActive) following.current = true; }, [gpsActive]);
  useEffect(() => {
    if (!map) return;
    const stop = () => { following.current = false; };
    map.on("dragstart", stop);
    return () => { map.off("dragstart", stop); };
  }, [map]);
  useEffect(() => {
    if (!map || !gpsActive || !following.current || !live.position) return;
    const { lng, lat } = live.position;
    const at = map.project([lng, lat]); const box = map.getContainer();
    const mx = box.clientWidth * 0.2; const my = box.clientHeight * 0.2;
    if (at.x < mx || at.x > box.clientWidth - mx || at.y < my || at.y > box.clientHeight - my) map.easeTo({ center: [lng, lat], duration: 400 });
  }, [map, gpsActive, live.position]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 7000);
    return () => window.clearTimeout(t);
  }, [notice]);

  // ----------------------------------------------------------------- map events
  const onClick = (e: MapMouseEvent) => {
    const m = mapRef.current;
    if (!m || mode.kind !== "browse") return;
    const pad = 10;
    const hits = m.queryRenderedFeatures([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]], { layers: HIT_LAYERS.filter((id) => m.getLayer(id)) });
    const id = hits[0]?.properties?.id;
    select(typeof id === "string" ? id : null);
  };

  const onFinish = (id: string, ctx: { action: string; mode: string }) => {
    if (ctx.action !== "draw") return;
    const draw = drawRef.current;
    const feature = draw?.getSnapshotFeature(id);
    if (!draw || !feature) return;
    const parsed = drawnGeometrySchema.safeParse(feature.geometry);
    // Leave Terra Draw's own finish handling before switching mode.
    window.setTimeout(() => {
      draw.setMode("static");
      const tool = parsed.success ? toolForGeometryType(parsed.data.type) : null;
      if (!parsed.success || !tool) {
        draw.removeFeatures([id]); setMode({ kind: "browse" });
        setNotice({ kind: "error", text: "That shape isn't valid. Try drawing it again." });
        return;
      }
      setMode({ kind: "draft", tool, geometry: parsed.data, drawId: id });
      setSheet("feature");
    }, 0);
  };

  const onDeselect = () => {
    // While reshaping, keep the handles visible: selecting the shape again after an empty-map click.
    if (mode.kind !== "edit") return;
    const { drawId } = mode;
    window.setTimeout(() => { try { drawRef.current?.selectFeature(drawId); } catch { /* shape already removed */ } }, 0);
  };

  useEffect(() => { latest.current = { refresh: () => void refresh(), onClick, onFinish, onDeselect }; });

  // ----------------------------------------------------------------- drawing flow
  const toBrowse = () => { setMode({ kind: "browse" }); };

  const startDraw = (tool: DrawTool) => {
    const layer = layers.find((l) => l.id === activeLayerId);
    if (!layer) return setNotice({ kind: "info", text: "Choose or create a layer first: tap a layer's name to draw into it." });
    if (!layerAccepts(layer.geometryType, tool)) return setNotice({ kind: "error", text: `“${layer.name}” only holds ${layer.geometryType === "Point" ? "points" : layer.geometryType === "LineString" ? "lines" : "polygons"}. Pick another layer or a Mixed layer.` });
    select(null);
    drawRef.current?.setMode(tool);
    setMode({ kind: "draw", tool });
    setSheet(null);
  };

  const cancelEverything = () => {
    const draw = drawRef.current;
    if ((mode.kind === "draft" || mode.kind === "edit") && draw && mode.drawId) { try { draw.removeFeatures([mode.drawId]); } catch { /* gone */ } }
    draw?.setMode("static");
    if (mode.kind === "edit") select(mode.featureId);
    setMode({ kind: "browse" });
  };

  const saveDraft = async (layerId: string, a: Attrs, properties: Properties) => {
    if (mode.kind !== "draft") return;
    setBusy(true);
    const attrs = { title: a.title, category: a.category, description: a.description, surveyDate: a.surveyDate || undefined, properties };
    const res = mode.gps?.kind === "track"
      ? await createFeatureFromTrack({ layerId, mode: mode.gps.input.mode, track: mode.gps.input.track, geometry: mode.gps.input.geometry, startedAt: mode.gps.input.startedAt, endedAt: mode.gps.input.endedAt, accuracy: mode.gps.input.accuracy, ...attrs })
      : await createFeature({ layerId, geometry: mode.geometry, ...attrs, gps: mode.gps?.kind === "point" ? { accuracyM: mode.gps.accuracyM, capturedAt: mode.gps.capturedAt } : undefined });
    setBusy(false);
    if (!res.ok) return setNotice({ kind: "error", text: res.error });
    if (mode.drawId) { try { drawRef.current?.removeFeatures([mode.drawId]); } catch { /* gone */ } }
    setMode({ kind: "browse" }); setActiveLayerId(layerId);
    setVisible((v) => ({ ...v, [layerId]: true }));
    await refresh();
    select(res.data.id);
    setNotice({ kind: "success", text: "Feature saved. You can add photos to it now." });
  };

  // ----------------------------------------------------------------- GPS capture
  const flyToFix = (lng: number, lat: number) => { const m = mapRef.current; if (m) m.easeTo({ center: [lng, lat], zoom: Math.max(m.getZoom(), 17), duration: 600 }); };

  const onGpsPoint = (fix: GpsFix, reachedTarget: boolean) => {
    select(null);
    setMode({
      kind: "draft", tool: "point", drawId: "", geometry: { type: "Point", coordinates: [fix.lng, fix.lat] },
      gps: { kind: "point", accuracyM: fix.accuracy, capturedAt: new Date(fix.t).toISOString() },
    });
    setSheet("feature"); flyToFix(fix.lng, fix.lat);
    if (!reachedTarget) setNotice({ kind: "info", text: "Saved the best reading available; it didn't reach the accuracy target." });
  };

  const onGpsTrack = (input: TrackInput) => {
    select(null);
    setMode({ kind: "draft", tool: input.mode === "line" ? "linestring" : "polygon", drawId: "", geometry: input.geometry, gps: { kind: "track", input } });
    setSheet("feature");
    const b = bbox({ type: "Feature", properties: {}, geometry: input.geometry as never });
    mapRef.current?.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 80, maxZoom: 19, duration: 600 });
  };

  const startEditGeometry = () => {
    const draw = drawRef.current;
    const tool = detail ? toolForGeometryType(detail.geometryType) : null;
    const parsed = detail ? drawnGeometrySchema.safeParse(detail.geometry) : null;
    if (!draw || !detail || !tool || !parsed?.success) return setNotice({ kind: "error", text: "This shape can't be edited on the map." });
    const drawId = crypto.randomUUID();
    const [result] = draw.addFeatures([{ id: drawId, type: "Feature", geometry: parsed.data, properties: { mode: tool } }]);
    if (!result?.valid) return setNotice({ kind: "error", text: "This shape can't be edited on the map." });
    draw.setMode("select");
    draw.selectFeature(drawId);
    setMode({ kind: "edit", featureId: detail.id, drawId, tool });
  };

  const saveGeometry = async () => {
    if (mode.kind !== "edit") return;
    const draw = drawRef.current;
    const feature = draw?.getSnapshotFeature(mode.drawId);
    const parsed = drawnGeometrySchema.safeParse(feature?.geometry);
    if (!draw || !parsed.success) return setNotice({ kind: "error", text: "That shape isn't valid." });
    setBusy(true);
    const res = await updateFeatureGeometry({ featureId: mode.featureId, geometry: parsed.data });
    setBusy(false);
    if (!res.ok) return setNotice({ kind: "error", text: res.error });
    const { featureId, drawId } = mode;
    try { draw.removeFeatures([drawId]); } catch { /* gone */ }
    draw.setMode("static");
    setMode({ kind: "browse" });
    await refresh();
    select(featureId);
    setNotice({ kind: "success", text: "Shape saved." });
  };

  const saveAttributes = async (a: Attrs, properties?: Properties) => {
    if (!detail) return;
    setBusy(true);
    const res = await updateFeatureAttributes({ featureId: detail.id, title: a.title, category: a.category, description: a.description, surveyDate: a.surveyDate || undefined, properties, expectedUpdatedAt: detail.updatedAt });
    setBusy(false);
    if (!res.ok) {
      if (res.code === "edit_conflict") select(detail.id);   // show what is stored now; the form (and the stale copy it was built from) is dropped
      return setNotice({ kind: "error", text: res.error });
    }
    await refresh();
    select(detail.id);
    setNotice({ kind: "success", text: "Details saved." });
  };

  const removeFeature = async () => {
    if (!detail) return;
    setBusy(true);
    const res = await deleteFeature(detail.id);
    setBusy(false);
    if (!res.ok) return setNotice({ kind: "error", text: res.error });
    select(null);
    await refresh();
    setNotice({ kind: "success", text: "Feature deleted." });
  };

  // ----------------------------------------------------------------- layers
  const addLayer = async (name: string, type: LayerRow["geometryType"]) => {
    const res = await createLayer({ projectId: project.id, name, geometryType: type });
    if (!res.ok) return res.error;
    setLayers((ls) => [...ls, res.data].sort(compareLayers));
    setVisible((v) => ({ ...v, [res.data.id]: true }));
    setActiveLayerId(res.data.id);
    return null;
  };
  const renameLayerTo = async (id: string, name: string) => {
    const res = await renameLayer({ layerId: id, name });
    if (!res.ok) return res.error;
    setLayers((ls) => ls.map((l) => (l.id === id ? res.data : l)));
    return null;
  };
  const removeLayer = async (id: string) => {
    const res = await deleteLayer(id);
    if (!res.ok) return res.error;
    setLayers((ls) => ls.filter((l) => l.id !== id));
    setActiveLayerId((a) => (a === id ? layers.find((l) => l.id !== id)?.id ?? null : a));
    if (detail?.layerId === id) select(null);
    await refresh();
    setNotice({ kind: "success", text: "Layer deleted." });
    return null;
  };
  const zoomToLayer = async (id: string) => {
    const m = mapRef.current;
    if (!m) return;
    try {
      const b = await fetchLayerExtent(supabase, project.id, id);
      if (!b) return setNotice({ kind: "info", text: "This layer has no features yet." });
      if (b[0] === b[2] && b[1] === b[3]) m.flyTo({ center: [b[0], b[1]], zoom: 17 });
      else m.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 80, maxZoom: 18 });
    } catch { setNotice({ kind: "error", text: "Couldn't find the layer's extent." }); }
  };
  const zoomToFeature = () => {
    const m = mapRef.current;
    if (!m || !detail) return;
    const [w, s, e, n] = bbox(detail.geometry as never);
    if (w === e && s === n) m.flyTo({ center: [w, s], zoom: Math.max(m.getZoom(), 17) });
    else m.fitBounds([[w, s], [e, n]], { padding: 80, maxZoom: 18 });
  };

  const changeBasemap = (id: string) => {
    const m = mapRef.current;
    const b = basemaps.find((x) => x.id === id);
    if (!m || !b || mode.kind !== "browse") return;
    try { drawRef.current?.stop(); } catch { /* already stopped */ }
    drawRef.current = null;
    setBasemapId(id);
    restyling.current = true;
    m.setStyle(basemapToStyle(b) as never); // overlays and drawing are rebuilt on style.load
  };

  const pickHit = (h: SearchHit) => {
    mapRef.current?.flyTo({ center: [h.lng, h.lat], zoom: Math.max(mapRef.current.getZoom(), 17) });
    select(h.id);
  };

  // ----------------------------------------------------------------- render
  const panel = "z-30 flex-col overflow-hidden border bg-card shadow-lg fixed inset-x-0 bottom-14 max-h-[62dvh] rounded-t-xl lg:absolute lg:inset-x-auto lg:bottom-3 lg:top-3 lg:max-h-none lg:rounded-xl";
  return (
    <div className={cn(
      "relative h-dvh w-full overflow-hidden bg-muted",
      "[&_.maplibregl-ctrl-bottom-right]:mb-16 lg:[&_.maplibregl-ctrl-bottom-right]:mb-0",
      // Keep zoom/locate controls and, importantly, the attribution (a licensing requirement) clear of the details panel.
      showFeature && "lg:[&_.maplibregl-ctrl-top-right]:mr-[20.5rem] lg:[&_.maplibregl-ctrl-bottom-right]:mr-[20.5rem]",
    )}>
      {/* MapLibre's own stylesheet (unlayered) sets .maplibregl-map { position: relative }, which would beat a Tailwind
          "absolute inset-0" on the map element itself and collapse it. The wrapper positions; the map just fills it. */}
      <div className="absolute inset-0"><div ref={containerRef} className="h-full w-full" data-testid="map" /></div>

      <Link href={`/projects/${project.id}`} aria-label="Back to project" className="absolute left-3 top-3 z-20 grid size-11 place-items-center rounded-lg border bg-card shadow-lg lg:hidden">
        <ArrowLeft aria-hidden="true" className="size-5" />
      </Link>
      <div className="absolute left-16 right-16 top-3 z-20 lg:left-[19.5rem] lg:right-auto lg:w-80">
        <MapSearch map={map} supabase={supabase} projectId={project.id} onPick={pickHit} />
      </div>

      <div className="pointer-events-none absolute left-16 right-16 top-16 z-20 space-y-2 lg:left-[19.5rem] lg:right-auto lg:w-80">
        {notice ? <div className="pointer-events-auto"><Alert variant={notice.kind === "error" ? "error" : notice.kind === "success" ? "success" : "info"} className="bg-card shadow-lg">{notice.text}</Alert></div> : null}
        {truncated ? (
          <p role="status" className="pointer-events-auto flex items-start gap-2 rounded-md border bg-card px-3 py-2 text-xs shadow-lg">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />Showing the first 5,000 features here. Zoom in to see the rest.
          </p>
        ) : null}
      </div>

      <aside aria-label="Layers" className={cn(panel, "lg:left-3 lg:right-auto lg:w-72", sheet === "layers" ? "flex" : "hidden lg:flex")}>
        <LayerPanel
          projectId={project.id} projectName={project.name} layers={layers} visible={visible} activeId={activeLayerId}
          canManage={canManageLayers(role)} canDelete={canDeleteLayer(role)} canDraw={canDraw}
          basemaps={basemaps} basemapId={basemapId} basemapLocked={mode.kind !== "browse"}
          onToggle={(id) => setVisible((v) => ({ ...v, [id]: v[id] === false }))} onActive={setActiveLayerId} onZoom={(id) => void zoomToLayer(id)}
          onCreate={addLayer} onRename={renameLayerTo} onDelete={removeLayer} onBasemap={changeBasemap} onClose={() => setSheet(null)}
        />
      </aside>

      {showFeature ? (
        <aside aria-label="Feature" className={cn(panel, "lg:left-auto lg:right-3 lg:w-80", sheet === "feature" ? "flex" : "hidden lg:flex")}>
          <FeaturePanel
            mode={mode} detail={detail} loading={detailLoading} userId={userId} role={role} layers={layers} activeLayerId={activeLayerId} busy={busy}
            sb={supabase} projectId={project.id} fields={initialFields}
            onClose={() => select(null)} onZoom={zoomToFeature} onSaveAttributes={saveAttributes} onStartEditGeometry={startEditGeometry}
            onSaveGeometry={saveGeometry} onCancelEdit={cancelEverything} onDelete={removeFeature} onSaveDraft={saveDraft} onDiscardDraft={cancelEverything}
          />
        </aside>
      ) : null}

      <div className="absolute bottom-[7.25rem] left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-2 lg:bottom-6">
        {/* Only while browsing: while drawing, editing or filling a form the panel would sit on top of the map the user is working on. */}
        {canDraw && mode.kind === "browse" ? (
          <GpsPanel disabled={false} onLive={setLive} onPoint={onGpsPoint} onTrack={onGpsTrack} onNotice={setNotice} onActive={setGpsActive} />
        ) : null}
        <DrawToolbar
          mode={mode} canCreate={canDraw && !gpsActive} canUndo={undoable}
          onTool={startDraw} onBrowse={toBrowse} onFinish={() => { const m = mapRef.current; if (m) finishDrawingViaKeyboard(m); }}
          onUndo={() => { drawRef.current?.undo(); setUndoable(drawRef.current?.canUndo() ?? false); }} onCancel={() => { drawRef.current?.setMode("static"); setMode({ kind: "browse" }); }}
        />
      </div>

      <div className="absolute bottom-[4.25rem] left-3 z-20 lg:bottom-3 lg:left-[19.5rem]"><CoordReadout map={map} /></div>

      <nav aria-label="Workspace" className="fixed inset-x-0 bottom-0 z-40 grid h-14 grid-cols-3 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden">
        <button type="button" onClick={() => setSheet(sheet === "layers" ? null : "layers")} aria-pressed={sheet === "layers"} className={cn("flex flex-col items-center justify-center gap-0.5 text-xs font-medium", sheet === "layers" ? "text-primary" : "text-muted-foreground")}>
          <Layers aria-hidden="true" className="size-5" />Layers
        </button>
        <button type="button" disabled={!showFeature} onClick={() => setSheet(sheet === "feature" ? null : "feature")} aria-pressed={sheet === "feature"} className={cn("flex flex-col items-center justify-center gap-0.5 text-xs font-medium disabled:opacity-40", sheet === "feature" ? "text-primary" : "text-muted-foreground")}>
          <Shapes aria-hidden="true" className="size-5" />Details
        </button>
        <Link href={`/projects/${project.id}`} className="flex flex-col items-center justify-center gap-0.5 text-xs font-medium text-muted-foreground">
          <ArrowLeft aria-hidden="true" className="size-5" />Project
        </Link>
      </nav>
    </div>
  );
}
