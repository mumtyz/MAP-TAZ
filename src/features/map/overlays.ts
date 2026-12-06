import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import { SELECTION_COLOR, colorExpression } from "./palette";

/** Our saved features: one GeoJSON source, a few style layers, filtered by visibility/selection. */
export const SOURCE_ID = "qtag-features";
export const LAYERS = {
  fill: "qtag-fill", line: "qtag-line", point: "qtag-point",
  selFill: "qtag-sel-fill", selLine: "qtag-sel-line", selPoint: "qtag-sel-point",
} as const;
export const HIT_LAYERS = [LAYERS.fill, LAYERS.line, LAYERS.point];

const POLY = ["Polygon", "MultiPolygon"];
const LINE = ["LineString", "MultiLineString"];
const POINT = ["Point", "MultiPoint"];
const NONE = "__none__";
const typeIs = (types: string[]) => ["in", ["geometry-type"], ["literal", types]];

export function featureFilter(types: string[], visibleLayerIds: string[], hiddenFeatureId: string | null): unknown[] {
  const visible = visibleLayerIds.length ? ["in", ["get", "layer_id"], ["literal", visibleLayerIds]] : ["==", ["get", "layer_id"], NONE];
  const filter: unknown[] = ["all", typeIs(types), visible];
  if (hiddenFeatureId) filter.push(["!=", ["get", "id"], hiddenFeatureId]);
  return filter;
}

export function selectedFilter(types: string[], selectedId: string | null): unknown[] {
  return ["all", typeIs(types), ["==", ["get", "id"], selectedId ?? NONE]];
}

export function installOverlays(map: MapLibreMap): void {
  if (map.getSource(SOURCE_ID)) return;
  map.addSource(SOURCE_ID, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  const add = (spec: Record<string, unknown>) => map.addLayer({ source: SOURCE_ID, ...spec } as never);
  add({ id: LAYERS.fill, type: "fill", paint: { "fill-opacity": 0.22 } });
  add({ id: LAYERS.line, type: "line", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-width": 2.5 } });
  add({ id: LAYERS.point, type: "circle", paint: { "circle-radius": 6, "circle-stroke-width": 2, "circle-stroke-color": "#ffffff" } });
  add({ id: LAYERS.selFill, type: "fill", paint: { "fill-color": SELECTION_COLOR, "fill-opacity": 0.2 } });
  add({ id: LAYERS.selLine, type: "line", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": SELECTION_COLOR, "line-width": 5, "line-opacity": 0.9 } });
  add({ id: LAYERS.selPoint, type: "circle", paint: { "circle-radius": 11, "circle-color": SELECTION_COLOR, "circle-opacity": 0.35, "circle-stroke-color": SELECTION_COLOR, "circle-stroke-width": 2 } });
}

export type OverlayState = { layerIds: string[]; visibleLayerIds: string[]; selectedId: string | null; hiddenFeatureId: string | null };

export function applyOverlayState(map: MapLibreMap, s: OverlayState): void {
  if (!map.getSource(SOURCE_ID)) return;
  const colors = colorExpression(s.layerIds) as never;
  const set = (id: string, filter: unknown[]) => map.getLayer(id) && map.setFilter(id, filter as never);
  set(LAYERS.fill, featureFilter(POLY, s.visibleLayerIds, s.hiddenFeatureId));
  set(LAYERS.line, featureFilter([...LINE, ...POLY], s.visibleLayerIds, s.hiddenFeatureId));
  set(LAYERS.point, featureFilter(POINT, s.visibleLayerIds, s.hiddenFeatureId));
  set(LAYERS.selFill, selectedFilter(POLY, s.selectedId));
  set(LAYERS.selLine, selectedFilter([...LINE, ...POLY], s.selectedId));
  set(LAYERS.selPoint, selectedFilter(POINT, s.selectedId));
  if (map.getLayer(LAYERS.fill)) map.setPaintProperty(LAYERS.fill, "fill-color", colors);
  if (map.getLayer(LAYERS.line)) map.setPaintProperty(LAYERS.line, "line-color", colors);
  if (map.getLayer(LAYERS.point)) map.setPaintProperty(LAYERS.point, "circle-color", colors);
}

export function setOverlayData(map: MapLibreMap, data: FeatureCollection): void {
  (map.getSource(SOURCE_ID) as GeoJSONSource | undefined)?.setData(data);
}
