type Metadata = Record<string, unknown> | null | undefined;

const ROLE_WORD: Record<string, string> = {
  viewer: "a viewer", contributor: "a contributor", editor: "an editor", admin: "an admin", owner: "the owner",
};
const roleWord = (value: unknown) => (typeof value === "string" && ROLE_WORD[value]) || "a member";

const NOUN: Record<string, string> = { Point: "a point", MultiPoint: "points", LineString: "a line", MultiLineString: "lines", Polygon: "a polygon", MultiPolygon: "polygons" };
const featureNoun = (type: unknown) => (typeof type === "string" && NOUN[type]) || "a feature";

/** Sentence fragment that follows the actor's name, e.g. "Siti" + " created the project". */
export function describeActivity(action: string, metadata: Metadata): string {
  const m = metadata ?? {};
  switch (action) {
    case "project.created": return "created the project";
    case "project.updated": {
      const fields = Array.isArray(m.fields) ? (m.fields as unknown[]).map(String) : [];
      return fields.length ? `updated the project (${fields.map((f) => f.replace("default_", "default ").replace("_", " ")).join(", ")})` : "updated the project";
    }
    case "project.archived": return "archived the project";
    case "project.unarchived": return "restored the project from the archive";
    case "project.ownership_transferred": return "transferred ownership of the project";
    case "layer.created": return `created the layer “${String(m.name ?? "")}”`;
    case "layer.renamed": return `renamed the layer “${String(m.from ?? "")}” to “${String(m.to ?? "")}”`;
    case "layer.deleted": return `deleted the layer “${String(m.name ?? "")}”`;
    case "feature.created": return `added ${featureNoun(m.geometry_type)}${m.layer ? ` to “${String(m.layer)}”` : ""}`;
    case "feature.deleted": return `deleted ${featureNoun(m.geometry_type)}${m.layer ? ` from “${String(m.layer)}”` : ""}`;
    case "member.joined": return `joined as ${roleWord(m.role)}`;
    case "member.role_changed": return `changed a member's role to ${String(m.to ?? "another role")}`;
    case "member.removed": return "removed a member";
    case "member.left": return "left the project";
    case "invitation.created": return `invited someone as ${roleWord(m.role)}`;
    case "invitation.revoked": return "revoked an invitation";
    default: return "made a change";
  }
}
