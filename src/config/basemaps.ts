import { z } from "zod";

/**
 * Basemaps are configuration, never hard-coded: tile providers have their own licensing, attribution,
 * key and usage-limit rules, and this app must not ship tiles it has no right to use.
 * Set NEXT_PUBLIC_BASEMAPS to a JSON array (see README). A blank, tile-free basemap is always available.
 */
export const BASEMAP_CATEGORIES = ["streets", "satellite", "terrain", "light", "dark"] as const;
export type BasemapCategory = (typeof BASEMAP_CATEGORIES)[number] | "blank";

export type Basemap = {
  id: string;
  label: string;
  category: BasemapCategory;
  kind: "style" | "raster";
  /** MapLibre style JSON URL, or an XYZ template containing {z}/{x}/{y} for raster basemaps. */
  url: string;
  attribution?: string;
  tileSize?: number;
  maxzoom?: number;
};

export const BLANK_BASEMAP: Basemap = { id: "blank", label: "Blank (no tiles)", category: "blank", kind: "style", url: "" };

// https only (plain http only for local development servers).
const safeUrl = z.string().url().refine((u) => /^https:\/\//i.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(u), "must be https");

const entry = z.discriminatedUnion("kind", [
  z.object({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/), label: z.string().min(1).max(60), category: z.enum(BASEMAP_CATEGORIES),
    kind: z.literal("style"), url: safeUrl, attribution: z.string().max(300).optional(),
  }),
  z.object({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/), label: z.string().min(1).max(60), category: z.enum(BASEMAP_CATEGORIES),
    kind: z.literal("raster"), url: safeUrl.refine((u) => u.includes("{z}") && u.includes("{x}") && u.includes("{y}"), "needs {z}/{x}/{y}"),
    attribution: z.string().max(300).optional(), tileSize: z.number().int().min(128).max(512).optional(), maxzoom: z.number().int().min(0).max(24).optional(),
  }),
]);

export function parseBasemaps(raw: string | undefined | null): { basemaps: Basemap[]; error?: string } {
  if (!raw || !raw.trim()) return { basemaps: [BLANK_BASEMAP] };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { basemaps: [BLANK_BASEMAP], error: "NEXT_PUBLIC_BASEMAPS is not valid JSON." };
  }
  const parsed = z.array(entry).max(12).safeParse(json);
  if (!parsed.success) return { basemaps: [BLANK_BASEMAP], error: "NEXT_PUBLIC_BASEMAPS has an invalid entry; using the blank basemap." };
  const ids = new Set<string>();
  const list = parsed.data.filter((b) => (ids.has(b.id) ? false : (ids.add(b.id), true)));
  return { basemaps: [...list, BLANK_BASEMAP] };
}

/** Read at the call site so the value is inlined for the browser bundle. */
export function getConfiguredBasemaps() {
  return parseBasemaps(process.env.NEXT_PUBLIC_BASEMAPS);
}

/** The project's default category picks the first matching basemap; otherwise the first configured one. */
export function pickDefaultBasemap(basemaps: Basemap[], projectDefault: string | null): Basemap {
  return basemaps.find((b) => b.category === projectDefault) ?? basemaps[0] ?? BLANK_BASEMAP;
}

type StyleSpec = { version: 8; sources: Record<string, unknown>; layers: unknown[] };

/** A MapLibre style URL, or an inline style object for raster and blank basemaps. */
export function basemapToStyle(b: Basemap): string | StyleSpec {
  if (b.kind === "style" && b.url) return b.url;
  if (b.kind === "raster") {
    return {
      version: 8,
      sources: { base: { type: "raster", tiles: [b.url], tileSize: b.tileSize ?? 256, maxzoom: b.maxzoom ?? 19, attribution: b.attribution ?? "" } },
      layers: [{ id: "base", type: "raster", source: "base" }],
    };
  }
  return { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#e6edeb" } }] };
}
