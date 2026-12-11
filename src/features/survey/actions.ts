"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/user";
import { dbErrorCode, friendlyError, GENERIC_ERROR } from "@/features/projects/errors";
import { uuidSchema } from "@/features/projects/schemas";
import type { ActionResult } from "@/features/map/actions";
import { FIELD_COLUMNS, mapFieldRow } from "./fields";
import { createFieldSchema, updateFieldSchema } from "./schemas";
import type { CustomField } from "./types";

const failCode = (code: string): ActionResult<never> => ({ ok: false, code, error: friendlyError(code, GENERIC_ERROR) });
const failDb = (e: { message?: string | null; code?: string | null } | null): ActionResult<never> => failCode(dbErrorCode(e));
const failInput = (issue?: string): ActionResult<never> => ({ ok: false, code: "invalid_value", error: issue ?? friendlyError("invalid_value") });

/** Editors and above (enforced by RLS). The field's key and type are fixed once created: stored values depend on them. */
export async function createField(input: unknown): Promise<ActionResult<CustomField>> {
  await requireUser();
  const p = createFieldSchema.safeParse(input);
  if (!p.success) return failInput(p.error.issues[0]?.message);
  const supabase = await createClient();
  const { data: last } = await supabase.from("custom_fields").select("display_order").eq("project_id", p.data.projectId).order("display_order", { ascending: false }).limit(1);
  const { data, error } = await supabase.from("custom_fields").insert({
    project_id: p.data.projectId, layer_id: p.data.layerId, name: p.data.name, field_key: p.data.key, field_type: p.data.type,
    options: p.data.options, required: p.data.required, display_order: Number(last?.[0]?.display_order ?? -1) + 1,
  }).select(FIELD_COLUMNS).single();
  const field = data ? mapFieldRow(data) : null;
  if (!field) return error?.code === "23505" ? failCode("field_key_taken") : failDb(error);
  revalidatePath(`/projects/${p.data.projectId}/fields`);
  return { ok: true, data: field };
}

export async function updateField(input: unknown): Promise<ActionResult<CustomField>> {
  await requireUser();
  const p = updateFieldSchema.safeParse(input);
  if (!p.success) return failInput(p.error.issues[0]?.message);
  const supabase = await createClient();
  const { data, error } = await supabase.from("custom_fields")
    .update({ name: p.data.name, options: p.data.options, required: p.data.required }).eq("id", p.data.fieldId).select(FIELD_COLUMNS);
  const field = data?.[0] ? mapFieldRow(data[0]) : null;
  if (!field) return error ? failDb(error) : failCode("forbidden");
  revalidatePath(`/projects/${field.projectId}/fields`);
  return { ok: true, data: field };
}

/** Admins only (enforced by RLS). Values already stored on features stay in their properties. */
export async function deleteField(fieldId: unknown): Promise<ActionResult> {
  await requireUser();
  const id = uuidSchema.safeParse(fieldId);
  if (!id.success) return failInput();
  const supabase = await createClient();
  const { data, error } = await supabase.from("custom_fields").delete().eq("id", id.data).select("id, project_id");
  if (!data?.length) return error ? failDb(error) : failCode("forbidden");
  revalidatePath(`/projects/${data[0].project_id}/fields`);
  return { ok: true, data: null };
}
