import "server-only";
import { createClient } from "@/lib/supabase/server";
import { FIELD_COLUMNS, compareFields, mapFieldRow } from "./fields";
import type { CustomField } from "./types";

export async function listFields(projectId: string): Promise<CustomField[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("custom_fields").select(FIELD_COLUMNS).eq("project_id", projectId);
  if (error) throw new Error(`fields query failed: ${error.code ?? ""}`);
  return (data ?? []).flatMap((r) => mapFieldRow(r) ?? []).sort(compareFields);
}
