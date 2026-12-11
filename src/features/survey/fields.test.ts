import { describe, expect, it } from "vitest";
import cases from "./parity-cases.json";
import {
  fieldsForLayer, formatValue, formToProperties, isEmptyValue, isoToLocal, localToIso, mapFieldRow, mergeProperties,
  propertiesToForm, slugifyKey, validateValue,
} from "./fields";
import type { CustomField, FieldType } from "./types";

const field = (over: Partial<CustomField> = {}): CustomField => ({
  id: "f1", projectId: "p", layerId: null, name: "Field", key: "k", type: "text", options: [], required: false, order: 0, ...over,
});

type Case = { type: FieldType; value: unknown; valid: boolean; options?: string[]; required?: boolean; note?: string };

describe("validateValue (parity table, also run against the database by tests/integration/parity_fields.py)", () => {
  it.each((cases as Case[]).map((c, i) => [i, c] as const))("case %i", (_i, c) => {
    const f = field({ type: c.type, options: c.options ?? [], required: c.required === true });
    const message = validateValue(f, c.value);
    expect(message === null, `${c.type} ${JSON.stringify(c.value)}${c.required ? " (required)" : ""} -> ${message}`).toBe(c.valid);
  });
});

describe("slugifyKey", () => {
  it("makes valid keys", () => {
    expect(slugifyKey("Tree height (m)")).toBe("tree_height_m");
    expect(slugifyKey("  Kondisi Jalan  ")).toBe("kondisi_jalan");
    expect(slugifyKey("Épaisseur")).toBe("epaisseur");
    expect(slugifyKey("2nd survey")).toBe("f_2nd_survey");
    expect(slugifyKey("***")).toBe("");
    expect(slugifyKey("a".repeat(60))).toHaveLength(40);
    for (const n of ["Tree height (m)", "2nd survey", "x".repeat(80)]) expect(slugifyKey(n)).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
  });
});

describe("form conversion", () => {
  const fields = [
    field({ key: "species" }), field({ key: "trunks", type: "integer" }), field({ key: "height", type: "decimal" }),
    field({ key: "protected", type: "boolean" }), field({ key: "cond", type: "select", options: ["good", "poor"] }),
    field({ key: "issues", type: "multiselect", options: ["a", "b"] }), field({ key: "seen", type: "datetime" }),
  ];

  it("converts inputs to JSON types and drops empty ones", () => {
    const r = formToProperties(fields, { species: " Teak ", trunks: "2", height: "12.5", protected: "false", cond: "", issues: ["a"], seen: "" });
    expect(r.errors).toEqual({});
    expect(r.values).toEqual({ species: " Teak ", trunks: 2, height: 12.5, protected: false, issues: ["a"] });
  });
  it("reports errors per field, like the database would", () => {
    const r = formToProperties(fields, { trunks: "2.5", height: "tall", cond: "great", issues: ["z"], seen: "soon" });
    expect(Object.keys(r.errors).sort()).toEqual(["cond", "height", "issues", "seen", "trunks"]);
  });
  it("reports missing required fields", () => {
    const r = formToProperties([field({ key: "must", required: true })], { must: "  " });
    expect(r.errors.must).toMatch(/required/);
  });
  it("stores date-times as unambiguous instants and shows them back as local time", () => {
    const iso = localToIso("2026-11-09T08:30");
    expect(iso).toMatch(/^2026-11-0\dT\d{2}:30:00\.000Z$/);
    expect(isoToLocal(iso!)).toBe("2026-11-09T08:30");
    expect(localToIso("not a date")).toBeNull();
    expect(isoToLocal("nope")).toBe("");
  });
  it("round-trips values through the form", () => {
    const props = { species: "Teak", trunks: 2, protected: false, issues: ["b"], cond: "good" };
    const form = propertiesToForm(fields, props);
    expect(form).toMatchObject({ species: "Teak", trunks: "2", protected: "false", issues: ["b"], cond: "good", height: "", seen: "" });
    expect(formToProperties(fields, form).values).toEqual(props);
  });
});

describe("mergeProperties", () => {
  const fields = [field({ key: "species" }), field({ key: "trunks", type: "integer" })];
  it("keeps keys no field defines (imported attributes) and replaces known ones", () => {
    expect(mergeProperties({ species: "Teak", trunks: 3, legacy_id: "A-7", meta: { x: 1 } }, fields, { species: "Pine" }))
      .toEqual({ species: "Pine", legacy_id: "A-7", meta: { x: 1 } });   // trunks cleared
  });
  it("copes with no existing properties", () => {
    expect(mergeProperties(null, fields, { trunks: 1 })).toEqual({ trunks: 1 });
  });
});

describe("helpers", () => {
  it("fieldsForLayer includes project-wide and matching layer fields, in order", () => {
    const all = [field({ id: "a", layerId: "L1", order: 2 }), field({ id: "b", layerId: null, order: 1 }), field({ id: "c", layerId: "L2", order: 0 })];
    expect(fieldsForLayer(all, "L1").map((f) => f.id)).toEqual(["b", "a"]);
    expect(fieldsForLayer(all, null).map((f) => f.id)).toEqual(["b"]);
  });
  it("isEmptyValue matches the database's notion", () => {
    expect([null, undefined, "", []].every(isEmptyValue)).toBe(true);
    expect([0, false, "0", [""], {}].some(isEmptyValue)).toBe(false);
  });
  it("formats values for display", () => {
    expect(formatValue(field({ type: "boolean" }), true)).toBe("Yes");
    expect(formatValue(field({ type: "boolean" }), false)).toBe("No");
    expect(formatValue(field({ type: "multiselect" }), ["a", "b"])).toBe("a, b");
    expect(formatValue(field({ type: "date" }), "2026-11-09")).toBe("9 Nov 2026");
    expect(formatValue(field(), "")).toBe("–");
    expect(formatValue(field({ type: "number" }), 0)).toBe("0");
  });
  it("mapFieldRow rejects unknown types and tolerates missing options", () => {
    expect(mapFieldRow({ id: "1", name: "n", field_key: "k", field_type: "color" })).toBeNull();
    expect(mapFieldRow({ id: "1", project_id: "p", name: "n", field_key: "k", field_type: "text", options: null, required: true, display_order: 2 }))
      .toMatchObject({ key: "k", type: "text", options: [], required: true, order: 2, layerId: null });
  });
});
