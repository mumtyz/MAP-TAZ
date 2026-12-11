"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { atLeast, type ProjectRole } from "@/features/projects/roles";
import { createField, deleteField, updateField } from "../actions";
import { FIELD_TYPE_LABELS, hasOptions, slugifyKey } from "../fields";
import { FIELD_TYPES, LIMITS, type CustomField, type FieldType } from "../types";

type Props = { projectId: string; role: ProjectRole; layers: { id: string; name: string }[]; initialFields: CustomField[] };

const parseOptions = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
const compare = (a: CustomField, b: CustomField) => a.order - b.order || a.name.localeCompare(b.name);

export function FieldManager({ projectId, role, layers, initialFields }: Props) {
  const [fields, setFields] = useState(initialFields);
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const canDelete = atLeast(role, "admin");
  const layerName = (id: string | null) => (id ? layers.find((l) => l.id === id)?.name ?? "Unknown layer" : "All layers");

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Survey fields are extra attributes collected for each feature, such as a species, a condition or a measurement. A field&rsquo;s key and
        type are fixed once it exists, because values already saved depend on them.
      </p>
      {message ? <Alert variant={message.kind}>{message.text}</Alert> : null}

      <ul className="space-y-3" aria-label="Survey fields">
        {fields.length === 0 ? <li className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">No survey fields yet. Add the first one below.</li> : null}
        {fields.map((f) => (
          <FieldRow
            key={f.id} field={f} scope={layerName(f.layerId)} canDelete={canDelete}
            onSaved={(u) => { setFields((fs) => fs.map((x) => (x.id === u.id ? u : x)).sort(compare)); setMessage({ kind: "success", text: "Field saved." }); }}
            onDeleted={() => { setFields((fs) => fs.filter((x) => x.id !== f.id)); setMessage({ kind: "success", text: "Field deleted. Values already saved on features are kept." }); }}
            onError={(text) => setMessage({ kind: "error", text })}
          />
        ))}
      </ul>

      {fields.length >= LIMITS.fieldsPerProject ? (
        <Alert variant="info">A project can have at most {LIMITS.fieldsPerProject} survey fields.</Alert>
      ) : (
        <NewField
          projectId={projectId} layers={layers}
          onCreated={(f) => { setFields((fs) => [...fs, f].sort(compare)); setMessage({ kind: "success", text: `Field “${f.name}” added.` }); }}
          onError={(text) => setMessage({ kind: "error", text })}
        />
      )}
    </div>
  );
}

function FieldRow({ field, scope, canDelete, onSaved, onDeleted, onError }: {
  field: CustomField; scope: string; canDelete: boolean;
  onSaved: (f: CustomField) => void; onDeleted: () => void; onError: (m: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(field.name);
  const [required, setRequired] = useState(field.required);
  const [options, setOptions] = useState(field.options.join("\n"));

  const save = async () => {
    setBusy(true);
    const res = await updateField({ fieldId: field.id, name, required, options: parseOptions(options), type: field.type });
    setBusy(false);
    if (!res.ok) return onError(res.error);
    setEditing(false); onSaved(res.data);
  };
  const remove = async () => {
    setBusy(true);
    const res = await deleteField(field.id);
    setBusy(false);
    if (!res.ok) return onError(res.error);
    onDeleted();
  };

  return (
    <li className="rounded-lg border bg-card p-4" data-testid="field-row" data-field={field.key}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold">{field.name}</h3>
        <Badge variant="outline">{FIELD_TYPE_LABELS[field.type]}</Badge>
        {field.required ? <Badge variant="warning">Required</Badge> : null}
        <Badge variant="secondary">{scope}</Badge>
        <code className="ml-auto rounded bg-muted px-1.5 py-0.5 text-xs">{field.key}</code>
      </div>
      {!editing && field.options.length > 0 ? <p className="mt-2 text-sm text-muted-foreground">{field.options.join(" · ")}</p> : null}

      {editing ? (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <Field id={`n-${field.id}`} label="Name"><Input id={`n-${field.id}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={LIMITS.name} /></Field>
          {hasOptions(field.type) ? (
            <Field id={`o-${field.id}`} label="Choices" hint="One per line. Removing a choice doesn't change values already saved.">
              <Textarea id={`o-${field.id}`} value={options} onChange={(e) => setOptions(e.target.value)} rows={5} />
            </Field>
          ) : null}
          <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={required} onChange={(e) => setRequired(e.target.checked)} />Required when saving a feature</label>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => { setEditing(false); setName(field.name); setRequired(field.required); setOptions(field.options.join("\n")); }}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil aria-hidden="true" />Edit</Button>
          {canDelete ? (
            confirm ? (
              <span className="flex flex-wrap items-center gap-2 text-sm">
                Delete this field?
                <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void remove()}>Delete field</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(false)}>Keep</Button>
              </span>
            ) : <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirm(true)}><Trash2 aria-hidden="true" />Delete…</Button>
          ) : null}
        </div>
      )}
    </li>
  );
}

function NewField({ projectId, layers, onCreated, onError }: {
  projectId: string; layers: { id: string; name: string }[]; onCreated: (f: CustomField) => void; onError: (m: string) => void;
}) {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [type, setType] = useState<FieldType>("text");
  const [layerId, setLayerId] = useState("");
  const [required, setRequired] = useState(false);
  const [options, setOptions] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async () => {
    setBusy(true);
    const res = await createField({ projectId, layerId: layerId || null, name, key, type, options: hasOptions(type) ? parseOptions(options) : [], required });
    setBusy(false);
    if (!res.ok) {
      setErrors(res.code === "field_key_taken" ? { key: res.error } : {});
      return onError(res.error);
    }
    setErrors({});
    onCreated(res.data);
    setName(""); setKey(""); setKeyTouched(false); setType("text"); setLayerId(""); setRequired(false); setOptions("");
  };

  return (
    <form className="space-y-3 rounded-lg border bg-card p-4" onSubmit={(e) => { e.preventDefault(); void submit(); }} aria-label="Add a survey field">
      <h3 className="flex items-center gap-1.5 text-base font-semibold"><Plus aria-hidden="true" className="size-4" />Add a field</h3>
      <Field id="nf-name" label="Name" hint="Shown on the feature form, for example “Tree species”.">
        <Input id="nf-name" value={name} maxLength={LIMITS.name} onChange={(e) => { setName(e.target.value); if (!keyTouched) setKey(slugifyKey(e.target.value)); }} />
      </Field>
      <Field id="nf-key" label="Key" error={errors.key} hint="Lowercase letters, digits and underscores. Used in exports; can't be changed later.">
        <Input id="nf-key" value={key} maxLength={LIMITS.keyLength} autoCapitalize="off" onChange={(e) => { setKey(e.target.value); setKeyTouched(true); }} className="font-mono" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="nf-type" label="Type">
          <Select id="nf-type" value={type} onChange={(e) => setType(e.target.value as FieldType)}>
            {FIELD_TYPES.map((t) => <option key={t} value={t}>{FIELD_TYPE_LABELS[t]}</option>)}
          </Select>
        </Field>
        <Field id="nf-layer" label="Applies to">
          <Select id="nf-layer" value={layerId} onChange={(e) => setLayerId(e.target.value)}>
            <option value="">All layers</option>{layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
        </Field>
      </div>
      {hasOptions(type) ? (
        <Field id="nf-options" label="Choices" hint="One per line (up to 100, each different).">
          <Textarea id="nf-options" value={options} onChange={(e) => setOptions(e.target.value)} rows={4} />
        </Field>
      ) : null}
      <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={required} onChange={(e) => setRequired(e.target.checked)} />Required when saving a feature</label>
      <Button type="submit" disabled={busy || !name.trim() || !key}>{busy ? "Adding…" : "Add field"}</Button>
    </form>
  );
}
