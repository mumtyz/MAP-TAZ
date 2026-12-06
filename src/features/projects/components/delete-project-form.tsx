"use client";

import { useActionState, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import { initialFormState } from "@/features/auth/types";
import { deleteProject } from "@/features/projects/actions";

export function DeleteProjectForm({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [state, action] = useActionState(deleteProject, initialFormState);
  const [typed, setTyped] = useState("");
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="projectId" value={projectId} />
      {state.status === "error" && state.message ? <Alert variant="error">{state.message}</Alert> : null}
      <TextField
        id="confirmName" name="confirmName" label={`Type “${projectName}” to confirm`}
        autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)}
        error={state.fieldErrors?.confirmName?.[0]}
      />
      <SubmitButton variant="destructive" disabled={typed.trim() !== projectName} pendingLabel="Deleting…">
        Delete project permanently
      </SubmitButton>
    </form>
  );
}
