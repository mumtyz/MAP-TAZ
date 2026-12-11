import { describe, expect, it } from "vitest";
import { EMPTY_LIVE, liveCollection } from "./live";

describe("liveCollection", () => {
  it("is empty when there is nothing to show", () => {
    expect(liveCollection(EMPTY_LIVE, null).features).toEqual([]);
  });
  it("draws the path only once it has two points, then the unsaved shape, then your position on top", () => {
    const fc = liveCollection(
      { position: { lng: 110, lat: -7, accuracy: 4, t: 1 }, track: [[110, -7], [110, -7.0001]] },
      { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
    );
    expect(fc.features.map((f) => f.properties?.kind)).toEqual(["track", "draft", "position"]);
    expect(liveCollection({ position: null, track: [[110, -7]] }, null).features).toEqual([]);
  });
});
