/** Short lists for project settings. The database accepts any EPSG:#### code. */
const UTM_SOUTH = Array.from({ length: 9 }, (_, i) => 46 + i).map((zone) => ({
  id: `EPSG:327${zone}`,
  label: `WGS 84 / UTM zone ${zone}S (EPSG:327${zone})`,
}));

export const CRS_OPTIONS = [
  { id: "EPSG:4326", label: "WGS 84 (EPSG:4326)" },
  { id: "EPSG:3857", label: "WGS 84 / Pseudo-Mercator (EPSG:3857)" },
  ...UTM_SOUTH,
] as const;

export const CRS_IDS = CRS_OPTIONS.map((o) => o.id) as [string, ...string[]];

/** Basemap IDs only; providers, keys and licensing are configured in Phase 3. */
export const BASEMAP_OPTIONS = [
  { id: "streets", label: "Streets" },
  { id: "satellite", label: "Satellite" },
  { id: "terrain", label: "Terrain" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
] as const;

export const BASEMAP_IDS = BASEMAP_OPTIONS.map((o) => o.id) as [string, ...string[]];
