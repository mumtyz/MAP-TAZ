"use client";

import { useActionState, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import { initialFormState } from "@/features/auth/types";
import { inviteMember } from "@/features/projects/actions";
import { ROLE_LABELS, type ProjectRole } from "@/features/projects/roles";

export function InviteForm({ projectId, roles }: { projectId: string; roles: ProjectRole[] }) {
  const [state, action] = useActionState(inviteMember, initialFormState);
  const [copied, setCopied] = useState(false);
  const link = state.status === "success" ? state.values?.inviteLink : undefined;

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* Clipboard blocked: the link is selectable in the field above. */
    }
  }

  return (
    <div className="space-y-4">
      {link ? (
        <div className="space-y-3">
          <Alert variant="success" title="Invitation created">{state.message}</Alert>
          <div className="flex gap-2">
            <Input readOnly value={link} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} />
            <Button type="button" variant="outline" onClick={copy}>
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      ) : null}

      <form action={action} className="space-y-4">
        <input type="hidden" name="projectId" value={projectId} />
        {state.status === "error" && state.message ? <Alert variant="error">{state.message}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <TextField
            id="inviteEmail" name="email" type="email" label="Email address" required autoComplete="off"
            defaultValue={state.status === "error" ? state.values?.email : undefined} error={state.fieldErrors?.email?.[0]}
          />
          <Field id="inviteRole" label="Role" error={state.fieldErrors?.role?.[0]}>
            <Select id="inviteRole" name="role" defaultValue={state.values?.role ?? "viewer"}>
              {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </Select>
          </Field>
        </div>
        <SubmitButton pendingLabel="Creating…">Create invitation</SubmitButton>
      </form>
    </div>
  );
}
