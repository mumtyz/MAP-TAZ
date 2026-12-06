"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { initialFormState } from "@/features/auth/types";
import { setProjectArchived } from "@/features/projects/actions";

export function ArchiveForm({ projectId, archived }: { projectId: string; archived: boolean }) {
  const [state, action] = useActionState(setProjectArchived, initialFormState);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="archive" value={String(!archived)} />
      {state.message ? <Alert variant={state.status === "error" ? "error" : "success"}>{state.message}</Alert> : null}
      <SubmitButton variant="outline" pendingLabel={archived ? "Restoring…" : "Archiving…"}>
        {archived ? "Restore project" : "Archive project"}
      </SubmitButton>
    </form>
  );
}
