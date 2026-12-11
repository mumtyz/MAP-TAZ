import { z } from "zod";
import { uuidSchema } from "@/features/projects/schemas";
import { FIELD_KEY_RE, hasOptions } from "./fields";
import { FIELD_TYPES, LIMITS } from "./types";

/** Values of a feature's survey fields (JSON). The database re-validates every value against the field definitions. */
export const propertiesSchema = z
  .record(z.string().min(1).max(60), z.unknown())
  .refine((p) => Object.keys(p).length <= 200, "Too many attributes.")
  .refine((p) => { try { return JSON.stringify(p).length <= 60_000; } catch { return false; } }, "The attributes are too large.");

const name = z.string().trim().min(1, "Enter a field name.").max(LIMITS.name, `Use ${LIMITS.name} characters or fewer.`);
const options = z
  .array(z.string().trim().min(1, "Choices can't be empty.").max(LIMITS.optionLength, `Use ${LIMITS.optionLength} characters or fewer per choice.`))
  .max(LIMITS.options, `Use at most ${LIMITS.options} choices.`)
  .refine((o) => new Set(o).size === o.length, "Each choice must be different.");

const optionsRule = (v: { type?: (typeof FIELD_TYPES)[number]; options: string[] }, ctx: z.RefinementCtx) => {
  if (v.type && hasOptions(v.type) && v.options.length === 0) ctx.addIssue({ code: "custom", path: ["options"], message: "Add at least one choice." });
};

export const createFieldSchema = z
  .object({
    projectId: uuidSchema, layerId: uuidSchema.nullable(), name,
    key: z.string().regex(FIELD_KEY_RE, "Use a lowercase key: letters, digits and underscores, starting with a letter (40 characters at most)."),
    type: z.enum(FIELD_TYPES), options, required: z.boolean(),
  })
  .superRefine(optionsRule);

export const updateFieldSchema = z.object({ fieldId: uuidSchema, name, options, required: z.boolean(), type: z.enum(FIELD_TYPES) }).superRefine(optionsRule);
