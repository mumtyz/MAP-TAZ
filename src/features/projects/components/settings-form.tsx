"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { TextField } from "@/components/ui/text-field";
import { initialFormState } from "@/features/auth/types";
import { updateProjectSettings } from "@/features/projects/actions";
import { BASEMAP_OPTIONS, CRS_OPTIONS } from "@/features/projects/options";
import type { ProjectDetail } from "@/features/projects/types";

type Props = { project: Pick<ProjectDetail, "id" | "name" | "description" | "defaultCrs" | "defaultBasemap"> };

export function SettingsForm({ project }: Props) {
  const [state, action] = useActionState(updateProjectSettings, initialFormState);
  const v = state.values;
  const e = state.fieldErrors;
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="projectId" value={project.id} />
      {state.status === "error" && state.message ? <Alert variant="error">{state.message}</Alert> : null}
      {state.status === "success" && state.message ? <Alert variant="success">{state.message}</Alert> : null}
      <TextField
        id="name" name="name" label="Project name" required maxLength={120}
        defaultValue={v?.name ?? project.name} error={e?.name?.[0]}
      />
      <Field id="description" label="Description" error={e?.description?.[0]}>
        <Textarea
          id="description" name="description" maxLength={2000}
          defaultValue={v?.description ?? project.description ?? ""}
          aria-invalid={e?.description ? true : undefined}
        />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="defaultCrs" label="Default coordinate system" error={e?.defaultCrs?.[0]}
               hint="Used as the default for imports and exports. Data is always stored in WGS 84.">
          <Select id="defaultCrs" name="defaultCrs" defaultValue={v?.defaultCrs ?? project.defaultCrs}>
            {CRS_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </Select>
        </Field>
        <Field id="defaultBasemap" label="Default basemap" error={e?.defaultBasemap?.[0]}
               hint="Applied when the map workspace opens.">
          <Select id="defaultBasemap" name="defaultBasemap" defaultValue={v?.defaultBasemap ?? project.defaultBasemap ?? ""}>
            <option value="">No default</option>
            {BASEMAP_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </Select>
        </Field>
      </div>
      <SubmitButton pendingLabel="Saving…">Save settings</SubmitButton>
    </form>
  );
}
