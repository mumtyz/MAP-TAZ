import type { DrawnGeometry, DrawTool } from "./geometry";

/** What the user is doing on the map right now. */
export type Mode =
  | { kind: "browse" }
  | { kind: "draw"; tool: DrawTool }
  | { kind: "draft"; tool: DrawTool; geometry: DrawnGeometry; drawId: string }
  | { kind: "edit"; featureId: string; drawId: string; tool: DrawTool };

export type Attrs = { title: string; category: string; description: string; surveyDate: string };
export const TOOL_LABELS: Record<DrawTool, string> = { point: "point", linestring: "line", polygon: "polygon" };
