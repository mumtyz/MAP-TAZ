import { describe, expect, it } from "vitest";
import { BLANK_BASEMAP, basemapToStyle, parseBasemaps, pickDefaultBasemap } from "./basemaps";

const good = JSON.stringify([
  { id: "streets", label: "Streets", category: "streets", kind: "style", url: "https://tiles.example.com/style.json", attribution: "© Example" },
  { id: "sat", label: "Satellite", category: "satellite", kind: "raster", url: "https://tiles.example.com/{z}/{x}/{y}.jpg", tileSize: 256 },
]);

describe("basemap configuration", () => {
  it("always offers the blank basemap and nothing else by default", () => {
    expect(parseBasemaps(undefined).basemaps).toEqual([BLANK_BASEMAP]);
    expect(parseBasemaps("  ").basemaps).toEqual([BLANK_BASEMAP]);
  });
  it("accepts valid providers and appends blank last", () => {
    const { basemaps, error } = parseBasemaps(good);
    expect(error).toBeUndefined();
    expect(basemaps.map((b) => b.id)).toEqual(["streets", "sat", "blank"]);
  });
  it("rejects bad JSON, insecure or malformed entries, falling back to blank with an error", () => {
    expect(parseBasemaps("{nope").error).toMatch(/valid JSON/);
    const http = JSON.stringify([{ id: "x", label: "X", category: "streets", kind: "style", url: "http://tiles.example.com/s.json" }]);
    expect(parseBasemaps(http)).toMatchObject({ basemaps: [BLANK_BASEMAP], error: expect.any(String) });
    const noTemplate = JSON.stringify([{ id: "x", label: "X", category: "satellite", kind: "raster", url: "https://t.example.com/tiles.png" }]);
    expect(parseBasemaps(noTemplate).basemaps).toEqual([BLANK_BASEMAP]);
    const js = JSON.stringify([{ id: "x", label: "X", category: "streets", kind: "style", url: "javascript:alert(1)" }]);
    expect(parseBasemaps(js).basemaps).toEqual([BLANK_BASEMAP]);
  });
  it("allows plain http only for localhost development servers", () => {
    const local = JSON.stringify([{ id: "dev", label: "Dev", category: "streets", kind: "style", url: "http://localhost:8080/style.json" }]);
    expect(parseBasemaps(local).error).toBeUndefined();
  });
  it("drops duplicate ids", () => {
    const dup = JSON.stringify([...JSON.parse(good), JSON.parse(good)[0]]);
    expect(parseBasemaps(dup).basemaps.filter((b) => b.id === "streets")).toHaveLength(1);
  });
  it("builds styles: URL for style basemaps, inline raster, and a tile-free blank", () => {
    const { basemaps } = parseBasemaps(good);
    expect(basemapToStyle(basemaps[0])).toBe("https://tiles.example.com/style.json");
    expect(basemapToStyle(basemaps[1])).toMatchObject({ version: 8, sources: { base: { type: "raster" } } });
    expect(basemapToStyle(BLANK_BASEMAP)).toMatchObject({ version: 8, sources: {}, layers: [{ type: "background" }] });
  });
  it("picks the project's default category, else the first basemap", () => {
    const { basemaps } = parseBasemaps(good);
    expect(pickDefaultBasemap(basemaps, "satellite").id).toBe("sat");
    expect(pickDefaultBasemap(basemaps, "terrain").id).toBe("streets");
    expect(pickDefaultBasemap(basemaps, null).id).toBe("streets");
  });
});
