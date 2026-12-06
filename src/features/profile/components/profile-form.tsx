"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { TextField } from "@/components/ui/text-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { initialFormState } from "@/features/auth/types";
import { updateProfile } from "@/features/profile/actions";

export function ProfileForm({ fullName, email }: { fullName: string; email: string }) {
  const [state, action] = useActionState(updateProfile, initialFormState);
  return (
    <form action={action} className="space-y-4">
      {state.status === "error" && state.message ? <Alert variant="error">{state.message}</Alert> : null}
      {state.status === "success" && state.message ? <Alert variant="success">{state.message}</Alert> : null}
      <TextField
        id="fullName"
        name="fullName"
        label="Full name"
        autoComplete="name"
        required
        defaultValue={state.values?.fullName ?? fullName}
        error={state.fieldErrors?.fullName?.[0]}
      />
      <TextField
        id="email"
        label="Email"
        type="email"
        defaultValue={email}
        disabled
        hint="Your sign-in email can't be changed here."
      />
      <SubmitButton pendingLabel="Saving…">Save changes</SubmitButton>
    </form>
  );
}
