export const FIELD_TYPES = ["text", "number", "integer", "decimal", "date", "datetime", "boolean", "select", "multiselect", "url"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** A survey field definition. Values live in `features.properties[key]`; the database validates them on every write. */
export type CustomField = {
  id: string; projectId: string; layerId: string | null; name: string; key: string; type: FieldType;
  options: string[]; required: boolean; order: number;
};

/** What the form holds per field: strings for text-like inputs, a list for multiselect. */
export type FormValue = string | string[];
export type FormValues = Record<string, FormValue>;
export type Properties = Record<string, unknown>;

export const LIMITS = { text: 2000, options: 100, optionLength: 100, fieldsPerProject: 60, name: 80, keyLength: 40 } as const;
