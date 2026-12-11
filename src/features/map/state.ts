import type { TrackInput } from "@/features/gps/fixes";
import type { DrawnGeometry, DrawTool } from "./geometry";

/** Where an unsaved draft came from, when it was not drawn by hand. */
export type GpsDraft =
  | { kind: "point"; accuracyM: number | null; capturedAt: string }
  | { kind: "track"; input: TrackInput };

/** What the user is doing on the map right now. A GPS draft has no Terra Draw feature, so its drawId is "". */
export type Mode =
  | { kind: "browse" }
  | { kind: "draw"; tool: DrawTool }
  | { kind: "draft"; tool: DrawTool; geometry: DrawnGeometry; drawId: string; gps?: GpsDraft }
  | { kind: "edit"; featureId: string; drawId: string; tool: DrawTool };

export type Attrs = { title: string; category: string; description: string; surveyDate: string };
export const TOOL_LABELS: Record<DrawTool, string> = { point: "point", linestring: "line", polygon: "polygon" };
