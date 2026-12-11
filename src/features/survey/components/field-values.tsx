import { formatValue, isEmptyValue } from "../fields";
import type { CustomField, Properties } from "../types";

/** Read-only list of a feature's survey values. Links open in a new tab and only ever for http(s) values (the database enforces that). */
export function FieldValues({ fields, properties }: { fields: CustomField[]; properties: Properties }) {
  if (fields.length === 0) return null;
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs" data-testid="survey-values">
      {fields.map((f) => {
        const v = properties[f.key];
        const empty = isEmptyValue(v);
        const href = f.type === "url" && !empty && typeof v === "string" && /^https?:\/\//i.test(v) ? v : null;
        return (
          <div key={f.id} className={f.type === "multiselect" || f.type === "url" || f.type === "text" ? "col-span-2" : undefined}>
            <dt className="text-muted-foreground">{f.name}</dt>
            <dd className="break-words font-medium" data-field={f.key}>
              {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">{href}</a> : formatValue(f, v)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
