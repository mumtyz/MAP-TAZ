"use client";

import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { LIMITS, type CustomField, type FormValue, type FormValues } from "../types";

type Props = {
  fields: CustomField[]; values: FormValues; errors?: Record<string, string>;
  onChange: (key: string, value: FormValue) => void; idPrefix: string; disabled?: boolean;
};

/** One input per survey field. Values are strings (a list for multiselect); `formToProperties` turns them into JSON. */
export function FieldInputs({ fields, values, errors = {}, onChange, idPrefix, disabled }: Props) {
  if (fields.length === 0) return null;
  return (
    <div className="space-y-3" data-testid="survey-fields">
      {fields.map((f) => {
        const id = `${idPrefix}-f-${f.key}`;
        const label = f.required ? `${f.name} *` : f.name;
        const err = errors[f.key];
        const str = typeof values[f.key] === "string" ? (values[f.key] as string) : "";
        const common = { id, disabled, "aria-invalid": err ? true : undefined, "aria-describedby": err ? `${id}-error` : undefined, "data-field": f.key } as const;

        if (f.type === "multiselect") {
          const chosen = Array.isArray(values[f.key]) ? (values[f.key] as string[]) : [];
          return (
            <fieldset key={f.id} className="space-y-1.5" aria-describedby={err ? `${id}-error` : undefined} data-field={f.key}>
              <legend className="text-sm font-medium leading-none">{label}</legend>
              <div className="flex flex-col gap-1">
                {f.options.map((o, i) => (
                  <label key={o} htmlFor={`${id}-${i}`} className="flex min-h-9 items-center gap-2 text-sm">
                    <input
                      id={`${id}-${i}`} type="checkbox" className="size-4 accent-primary" disabled={disabled} checked={chosen.includes(o)}
                      onChange={(e) => onChange(f.key, e.target.checked ? [...chosen, o] : chosen.filter((x) => x !== o))}
                    />
                    {o}
                  </label>
                ))}
              </div>
              {err ? <p id={`${id}-error`} className="text-sm text-destructive">{err}</p> : null}
            </fieldset>
          );
        }

        let control: React.ReactNode;
        switch (f.type) {
          case "boolean":
            control = (
              <Select {...common} value={str} onChange={(e) => onChange(f.key, e.target.value)} className="h-10">
                <option value="">–</option><option value="true">Yes</option><option value="false">No</option>
              </Select>
            );
            break;
          case "select":
            control = (
              <Select {...common} value={str} onChange={(e) => onChange(f.key, e.target.value)} className="h-10">
                <option value="">–</option>{f.options.map((o) => <option key={o} value={o}>{o}</option>)}
              </Select>
            );
            break;
          case "date": control = <Input {...common} type="date" value={str} onChange={(e) => onChange(f.key, e.target.value)} className="h-10" />; break;
          case "datetime": control = <Input {...common} type="datetime-local" value={str} onChange={(e) => onChange(f.key, e.target.value)} className="h-10" />; break;
          case "number": case "decimal": control = <Input {...common} type="text" inputMode="decimal" value={str} onChange={(e) => onChange(f.key, e.target.value)} className="h-10" />; break;
          case "integer": control = <Input {...common} type="text" inputMode="numeric" value={str} onChange={(e) => onChange(f.key, e.target.value)} className="h-10" />; break;
          case "url": control = <Input {...common} type="text" inputMode="url" autoCapitalize="off" placeholder="https://" value={str} onChange={(e) => onChange(f.key, e.target.value)} maxLength={LIMITS.text} className="h-10" />; break;
          default: control = <Input {...common} type="text" value={str} onChange={(e) => onChange(f.key, e.target.value)} maxLength={LIMITS.text} className="h-10" />;
        }
        return <Field key={f.id} id={id} label={label} error={err}>{control}</Field>;
      })}
    </div>
  );
}

