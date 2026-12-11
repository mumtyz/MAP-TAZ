import { formatDate } from "@/lib/format";
import { FIELD_TYPES, LIMITS, type CustomField, type FieldType, type FormValue, type FormValues, type Properties } from "./types";

type Raw = Record<string, unknown>;

export const FIELD_COLUMNS = "id, project_id, layer_id, name, field_key, field_type, options, required, display_order, created_at";
export const FIELD_KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Text", number: "Number", integer: "Whole number", decimal: "Decimal", date: "Date", datetime: "Date and time",
  boolean: "Yes / No", select: "Choice (one)", multiselect: "Choice (several)", url: "Link (URL)",
};
export const hasOptions = (t: FieldType) => t === "select" || t === "multiselect";

export function mapFieldRow(r: Raw): CustomField | null {
  const type = r.field_type;
  if (typeof r.id !== "string" || typeof r.name !== "string" || typeof r.field_key !== "string") return null;
  if (!(FIELD_TYPES as readonly string[]).includes(type as string)) return null;
  const options = Array.isArray(r.options) ? r.options.filter((o): o is string => typeof o === "string") : [];
  return {
    id: r.id, projectId: String(r.project_id), layerId: typeof r.layer_id === "string" ? r.layer_id : null, name: r.name,
    key: r.field_key, type: type as FieldType, options, required: r.required === true, order: Number(r.display_order ?? 0),
  };
}

export const compareFields = (a: CustomField, b: CustomField) => a.order - b.order || a.name.localeCompare(b.name);

/** Project-wide fields plus the ones scoped to this layer, in display order. */
export const fieldsForLayer = (fields: CustomField[], layerId: string | null | undefined): CustomField[] =>
  fields.filter((f) => f.layerId == null || f.layerId === layerId).sort(compareFields);

/** "Tree height (m)" -> "tree_height_m": a valid, stable key for a new field. */
export function slugifyKey(name: string): string {
  let s = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!s) return "";
  if (!/^[a-z]/.test(s)) s = `f_${s}`;
  return s.slice(0, LIMITS.keyLength).replace(/_+$/, "");
}

/** Same notion of "no value" as the database: null, "" and []. */
export const isEmptyValue = (v: unknown): boolean => v == null || v === "" || (Array.isArray(v) && v.length === 0);

const isRealDate = (s: string): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};

/** Mirror of `private.validate_properties` for one JSON value. Returns a message, or null when the value is fine. */
export function validateValue(field: CustomField, v: unknown): string | null {
  if (isEmptyValue(v)) return field.required ? "This field is required." : null;
  const bad = (m: string) => m;
  switch (field.type) {
    case "text":
      return typeof v === "string" && v.length <= LIMITS.text ? null : bad(`Use ${LIMITS.text} characters or fewer.`);
    case "number": case "decimal":
      return typeof v === "number" && Number.isFinite(v) ? null : bad("Enter a number.");
    case "integer":
      return typeof v === "number" && Number.isInteger(v) ? null : bad("Enter a whole number.");
    case "boolean":
      return typeof v === "boolean" ? null : bad("Choose yes or no.");
    case "date":
      return typeof v === "string" && isRealDate(v) ? null : bad("Enter a valid date.");
    case "datetime":
      return typeof v === "string" && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v) && !Number.isNaN(Date.parse(v)) ? null : bad("Enter a valid date and time.");
    case "url":
      return typeof v === "string" && v.length <= LIMITS.text && /^https?:\/\/\S+$/i.test(v) ? null : bad("Enter a link starting with http:// or https://.");
    case "select":
      return typeof v === "string" && field.options.includes(v) ? null : bad("Choose one of the listed options.");
    case "multiselect":
      return Array.isArray(v) && v.every((x) => typeof x === "string" && field.options.includes(x)) && new Set(v).size === v.length
        ? null : bad("Choose from the listed options only.");
  }
}

/** `datetime-local` inputs hold local wall time; store an unambiguous instant. */
export function localToIso(local: string): string | null {
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
export function isoToLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Form state for a feature: existing values rendered as input strings. */
export function propertiesToForm(fields: CustomField[], props: Properties | null | undefined): FormValues {
  const out: FormValues = {};
  for (const f of fields) {
    const v = props?.[f.key];
    if (f.type === "multiselect") out[f.key] = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    else if (v == null) out[f.key] = "";
    else if (f.type === "datetime" && typeof v === "string") out[f.key] = isoToLocal(v);
    else out[f.key] = String(v);
  }
  return out;
}

function parseFormValue(field: CustomField, raw: FormValue | undefined): unknown {
  if (field.type === "multiselect") return Array.isArray(raw) && raw.length ? raw : null;
  const s = typeof raw === "string" ? raw.trim() : "";
  if (s === "") return null;
  switch (field.type) {
    case "number": case "decimal": case "integer": return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s) ? Number(s) : s;   // a non-number stays a string so validation reports it
    case "boolean": return s === "true" ? true : s === "false" ? false : s;
    case "datetime": return localToIso(s) ?? s;
    default: return raw as string;
  }
}

export type FormResult = { values: Properties; errors: Record<string, string> };

/** Turns form input into JSON values (empty -> omitted) and validates them the way the database will. */
export function formToProperties(fields: CustomField[], form: FormValues): FormResult {
  const values: Properties = {}; const errors: Record<string, string> = {};
  for (const f of fields) {
    const v = parseFormValue(f, form[f.key]);
    const err = validateValue(f, v);
    if (err) errors[f.key] = err;
    else if (!isEmptyValue(v)) values[f.key] = v;
  }
  return { values, errors };
}

/**
 * The properties to save after an edit: everything the feature already had (including keys no field defines,
 * e.g. imported attributes) except the known fields, which are replaced by the form's values.
 */
export function mergeProperties(existing: Properties | null | undefined, fields: CustomField[], values: Properties): Properties {
  const merged: Properties = { ...(existing ?? {}) };
  for (const f of fields) delete merged[f.key];
  return { ...merged, ...values };
}

export function formatValue(field: CustomField, v: unknown): string {
  if (isEmptyValue(v)) return "–";
  switch (field.type) {
    case "boolean": return v === true ? "Yes" : v === false ? "No" : String(v);
    case "multiselect": return Array.isArray(v) ? v.join(", ") : String(v);
    case "date": return typeof v === "string" && isRealDate(v) ? formatDate(v) : String(v);
    case "datetime": return typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : String(v);
    default: return String(v);
  }
}
