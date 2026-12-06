import { describe, expect, it } from "vitest";
import { draftMetrics, formatArea, formatLength, polygonSelfIntersects } from "./measure";

describe("measurement formatting", () => {
  it("scales units sensibly", () => {
    expect(formatLength(4.2)).toBe("4.20 m");
    expect(formatLength(250)).toBe("250.0 m");
    expect(formatLength(110574)).toBe("110.574 km");
    expect(formatArea(50)).toBe("50.00 m²");
    expect(formatArea(250_000)).toBe("25.00 ha");
    expect(formatArea(2_500_000)).toBe("2.500 km²");
    expect(formatLength(NaN)).toBe("–");
  });
});

describe("draft metrics (preview only)", () => {
  it("one degree of latitude is about 111 km", () => {
    const m = draftMetrics({ type: "LineString", coordinates: [[110, 0], [110, 1]] });
    expect(m.lengthM).toBeGreaterThan(110_000);
    expect(m.lengthM).toBeLessThan(112_000);
  });
  it("a 0.01 degree square at the equator is about 1.2 km2", () => {
    const m = draftMetrics({ type: "Polygon", coordinates: [[[110, 0], [110.01, 0], [110.01, 0.01], [110, 0.01], [110, 0]]] });
    expect(m.areaM2).toBeGreaterThan(1_200_000);
    expect(m.areaM2).toBeLessThan(1_260_000);
    expect(m.vertices).toBe(4);
  });
  it("detects a bow-tie polygon", () => {
    expect(polygonSelfIntersects({ type: "Polygon", coordinates: [[[0, 0], [1, 1], [1, 0], [0, 1], [0, 0]]] })).toBe(true);
    expect(polygonSelfIntersects({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] })).toBe(false);
  });
});
