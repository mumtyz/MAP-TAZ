import type { DrawnGeometry } from "./geometry";

export type LayerRow = {
  id: string; projectId: string; name: string; description: string | null;
  geometryType: "Point" | "LineString" | "Polygon" | "Mixed"; displayOrder: number; visible: boolean; createdAt: string;
};

export type FeatureDetail = {
  id: string; layerId: string; layerName: string; title: string | null; category: string | null; description: string | null;
  surveyDate: string; geometryType: string; geometry: DrawnGeometry | { type: string; coordinates: unknown };
  createdBy: string | null; createdByName: string | null; createdAt: string; updatedAt: string;
  lengthM: number | null; areaM2: number | null; perimeterM: number | null;
  /** Survey field values by key (plus any attributes no field defines, e.g. imported ones). */
  properties: Record<string, unknown>;
  source: "manual" | "gps" | "import"; gpsAccuracyM: number | null; capturedAt: string | null; track: TrackSummary | null;
};

export type TrackSummary = {
  mode: "line" | "polygon"; distanceM: number; durationS: number; points: number; startedAt: string; endedAt: string;
  accuracy: Record<string, unknown>;
};

export type SearchHit = { id: string; layerId: string; layerName: string; title: string | null; category: string | null; geometryType: string; lng: number; lat: number };

export type Bounds = [number, number, number, number]; // west, south, east, north

export type MapNotice = { kind: "info" | "error" | "success"; text: string };
