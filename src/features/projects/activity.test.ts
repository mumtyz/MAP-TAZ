import { describe, expect, it } from "vitest";
import { describeActivity } from "./activity";

describe("describeActivity", () => {
  it("describes known actions", () => {
    expect(describeActivity("project.created", {})).toBe("created the project");
    expect(describeActivity("member.joined", { role: "editor" })).toBe("joined as an editor");
    expect(describeActivity("member.role_changed", { to: "admin" })).toBe("changed a member's role to admin");
    expect(describeActivity("project.updated", { fields: ["name", "default_crs"] })).toContain("name, default crs");
  });
  it("describes layer and feature events", () => {
    expect(describeActivity("layer.created", { name: "Roads" })).toBe("created the layer “Roads”");
    expect(describeActivity("layer.renamed", { from: "A", to: "B" })).toBe("renamed the layer “A” to “B”");
    expect(describeActivity("feature.created", { geometry_type: "Polygon", layer: "Plots" })).toBe("added a polygon to “Plots”");
    expect(describeActivity("feature.deleted", { geometry_type: "LineString", layer: "Roads" })).toBe("deleted a line from “Roads”");
    expect(describeActivity("feature.created", {})).toBe("added a feature");
  });
  it("tolerates unknown actions and odd metadata", () => {
    expect(describeActivity("future.thing", null)).toBe("made a change");
    expect(describeActivity("member.joined", { role: 42 })).toBe("joined as a member");
  });
});
