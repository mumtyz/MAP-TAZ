"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { TextField } from "@/components/ui/text-field";
import { initialFormState } from "@/features/auth/types";
import { createProject } from "@/features/projects/actions";

export function NewProjectForm() {
  const [state, action] = useActionState(createProject, initialFormState);
  const descError = state.fieldErrors?.description?.[0];
  return (
    <form action={action} className="space-y-5">
      {state.status === "error" && state.message ? <Alert variant="error">{state.message}</Alert> : null}
      <TextField
        id="name" name="name" label="Project name" required maxLength={120}
        defaultValue={state.values?.name} error={state.fieldErrors?.name?.[0]}
        hint="For example: RDTR Kecamatan Banyuurip road inventory"
      />
      <Field id="description" label="Description (optional)" error={descError}>
        <Textarea
          id="description" name="description" maxLength={2000}
          defaultValue={state.values?.description}
          aria-invalid={descError ? true : undefined}
          aria-describedby={descError ? "description-error" : undefined}
        />
      </Field>
      <div className="flex flex-wrap gap-3">
        <SubmitButton pendingLabel="Creating…">Create project</SubmitButton>
        <Button asChild variant="outline"><Link href="/dashboard">Cancel</Link></Button>
      </div>
    </form>
  );
}
