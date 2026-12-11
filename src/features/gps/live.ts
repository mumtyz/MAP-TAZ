import type { Feature, FeatureCollection } from "geojson";
import type { DrawnGeometry } from "@/features/map/geometry";
import type { GpsFix } from "./fixes";

/** What the map shows while GPS is in use: your position, the path so far, and an unsaved GPS shape. */
export type LiveState = { position: GpsFix | null; track: [number, number][] };
export const EMPTY_LIVE: LiveState = { position: null, track: [] };

export function liveCollection(live: LiveState, draft: DrawnGeometry | null): FeatureCollection {
  const features: Feature[] = [];
  if (live.track.length >= 2) features.push({ type: "Feature", properties: { kind: "track" }, geometry: { type: "LineString", coordinates: live.track } });
  if (draft) features.push({ type: "Feature", properties: { kind: "draft" }, geometry: draft });
  if (live.position) {
    features.push({
      type: "Feature", properties: { kind: "position", accuracy: live.position.accuracy },
      geometry: { type: "Point", coordinates: [live.position.lng, live.position.lat] },
    });
  }
  return { type: "FeatureCollection", features };
}
