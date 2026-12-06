import { describe, expect, it } from "vitest";
import { clampBounds, formatLngLat, parseCoordinateQuery } from "./coords";

describe("coordinate search parsing", () => {
  it("reads 'lat, lng' in several separators", () => {
    expect(parseCoordinateQuery("-7.5561, 110.8243")).toEqual({ lat: -7.5561, lng: 110.8243 });
    expect(parseCoordinateQuery("-7.5561 110.8243")).toEqual({ lat: -7.5561, lng: 110.8243 });
    expect(parseCoordinateQuery("  -7.5561;110.8243 ")).toEqual({ lat: -7.5561, lng: 110.8243 });
  });
  it("reads 'lng, lat' when the first value cannot be a latitude", () => {
    expect(parseCoordinateQuery("110.8243, -7.5561")).toEqual({ lat: -7.5561, lng: 110.8243 });
  });
  it("rejects non-coordinates and out-of-range pairs", () => {
    expect(parseCoordinateQuery("Jalan Slamet Riyadi")).toBeNull();
    expect(parseCoordinateQuery("200, 300")).toBeNull();
    expect(parseCoordinateQuery("12")).toBeNull();
    expect(parseCoordinateQuery("")).toBeNull();
  });
  it("formats and clamps", () => {
    expect(formatLngLat({ lng: 110.8243, lat: -7.5561 })).toBe("-7.556100, 110.824300");
    expect(clampBounds({ west: -250, south: -95, east: 300, north: 95 })).toEqual({ west: -180, south: -90, east: 180, north: 90 });
  });
});
