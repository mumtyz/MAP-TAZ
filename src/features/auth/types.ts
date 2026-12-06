export type FormState = {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Partial<Record<string, string[]>>;
  /** Non-sensitive values echoed back so a failed submit doesn't clear the form. */
  values?: Partial<Record<string, string>>;
};

export const initialFormState: FormState = { status: "idle" };
