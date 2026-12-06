/** Distinct, readable-on-light colours for layers. The selection highlight uses the accent orange instead. */
export const LAYER_COLORS = ["#0f766e", "#4338ca", "#be185d", "#b45309", "#15803d", "#0369a1", "#7e22ce", "#475569"] as const;
export const SELECTION_COLOR = "#f2631c";
export const FALLBACK_COLOR = "#475569";

export function layerColor(index: number): string {
  return LAYER_COLORS[((index % LAYER_COLORS.length) + LAYER_COLORS.length) % LAYER_COLORS.length];
}

/** A MapLibre `match` expression keyed by layer_id (needs at least one pair, else a plain colour). */
export function colorExpression(layerIds: string[]): unknown {
  if (layerIds.length === 0) return FALLBACK_COLOR;
  return ["match", ["get", "layer_id"], ...layerIds.flatMap((id, i) => [id, layerColor(i)]), FALLBACK_COLOR];
}
