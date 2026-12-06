"use client";

import { useState } from "react";
import { Crosshair, Pencil, Shapes, Trash2, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format";
import { formatLngLat } from "@/features/map/coords";
import { layerAccepts, isEditableGeometryType } from "@/features/map/geometry";
import { draftMetrics, formatArea, formatLength } from "@/features/map/measure";
import { canDeleteFeature, canEditFeature } from "@/features/map/permissions";
import { TOOL_LABELS, type Attrs, type Mode } from "@/features/map/state";
import type { FeatureDetail, LayerRow } from "@/features/map/types";
import type { ProjectRole } from "@/features/projects/roles";

type Props = {
  mode: Mode; detail: FeatureDetail | null; loading: boolean; userId: string; role: ProjectRole;
  layers: LayerRow[]; activeLayerId: string | null; busy: boolean;
  onClose: () => void; onZoom: () => void;
  onSaveAttributes: (a: Attrs) => Promise<void>; onStartEditGeometry: () => void;
  onSaveGeometry: () => Promise<void>; onCancelEdit: () => void; onDelete: () => Promise<void>;
  onSaveDraft: (layerId: string, a: Attrs) => Promise<void>; onDiscardDraft: () => void;
};

const today = () => new Date().toISOString().slice(0, 10);

export function FeaturePanel(p: Props) {
  return (
    <>
      <header className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold"><Shapes aria-hidden="true" className="size-4" />
          {p.mode.kind === "draft" ? `New ${TOOL_LABELS[p.mode.tool]}` : p.mode.kind === "edit" ? "Editing shape" : "Feature"}
        </h2>
        {p.mode.kind === "browse" ? <Button type="button" variant="ghost" size="icon" className="size-9" aria-label="Close details" onClick={p.onClose}><X aria-hidden="true" /></Button> : null}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {p.mode.kind === "draft" ? <DraftForm {...p} mode={p.mode} /> : p.mode.kind === "edit" ? <EditShape {...p} /> : p.loading ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : p.detail ? <DetailView key={p.detail.id} {...p} detail={p.detail} /> : <p className="text-sm text-muted-foreground">Nothing selected.</p>}
      </div>
    </>
  );
}

function AttrFields({ value, onChange, idPrefix }: { value: Attrs; onChange: (a: Attrs) => void; idPrefix: string }) {
  const set = (k: keyof Attrs) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="space-y-3">
      <Field id={`${idPrefix}-title`} label="Title"><Input id={`${idPrefix}-title`} value={value.title} onChange={set("title")} maxLength={200} className="h-10" /></Field>
      <Field id={`${idPrefix}-category`} label="Category"><Input id={`${idPrefix}-category`} value={value.category} onChange={set("category")} maxLength={100} className="h-10" /></Field>
      <Field id={`${idPrefix}-description`} label="Description"><Textarea id={`${idPrefix}-description`} value={value.description} onChange={set("description")} maxLength={4000} className="min-h-20" /></Field>
      <Field id={`${idPrefix}-date`} label="Survey date"><Input id={`${idPrefix}-date`} type="date" value={value.surveyDate} onChange={set("surveyDate")} className="h-10" /></Field>
    </div>
  );
}

function DraftForm(p: Props & { mode: Extract<Mode, { kind: "draft" }> }) {
  const compatible = p.layers.filter((l) => layerAccepts(l.geometryType, p.mode.tool));
  const initial = compatible.find((l) => l.id === p.activeLayerId)?.id ?? compatible[0]?.id ?? "";
  const [layerId, setLayerId] = useState(initial);
  const [attrs, setAttrs] = useState<Attrs>({ title: "", category: "", description: "", surveyDate: today() });
  const m = draftMetrics(p.mode.geometry);
  const g = p.mode.geometry;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void p.onSaveDraft(layerId, attrs); }}>
      <dl className="grid grid-cols-2 gap-2 rounded-md bg-muted p-2.5 text-xs">
        <div><dt className="text-muted-foreground">Vertices</dt><dd className="font-medium">{m.vertices}</dd></div>
        {g.type === "Point" ? <div className="col-span-2"><dt className="text-muted-foreground">Position</dt><dd className="font-mono font-medium">{formatLngLat({ lng: g.coordinates[0], lat: g.coordinates[1] })}</dd></div> : null}
        {m.lengthM != null ? <div><dt className="text-muted-foreground">Length (approx.)</dt><dd className="font-medium">{formatLength(m.lengthM)}</dd></div> : null}
        {m.areaM2 != null ? <div><dt className="text-muted-foreground">Area (approx.)</dt><dd className="font-medium">{formatArea(m.areaM2)}</dd></div> : null}
        {m.perimeterM != null ? <div><dt className="text-muted-foreground">Perimeter (approx.)</dt><dd className="font-medium">{formatLength(m.perimeterM)}</dd></div> : null}
      </dl>
      {compatible.length === 0 ? <Alert variant="error">No layer accepts this kind of shape. Create a matching or Mixed layer first.</Alert> : (
        <Field id="draft-layer" label="Layer">
          <Select id="draft-layer" value={layerId} onChange={(e) => setLayerId(e.target.value)} className="h-10">
            {compatible.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
        </Field>
      )}
      <AttrFields value={attrs} onChange={setAttrs} idPrefix="draft" />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={p.busy || !layerId}>{p.busy ? "Saving…" : "Save feature"}</Button>
        <Button type="button" variant="outline" disabled={p.busy} onClick={p.onDiscardDraft}>Discard</Button>
      </div>
    </form>
  );
}

function EditShape(p: Props) {
  return (
    <div className="space-y-4 text-sm">
      <ul className="list-disc space-y-1 pl-4">
        <li>Drag a vertex to move it.</li>
        <li>Drag the small dot between two vertices to add a new vertex.</li>
        <li>Right-click a vertex to remove it. (Not available on touch screens yet.)</li>
        <li>Drag the shape itself to move all of it. Click the shape if the handles disappear.</li>
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={p.busy} onClick={() => void p.onSaveGeometry()}>{p.busy ? "Saving…" : "Save shape"}</Button>
        <Button type="button" variant="outline" disabled={p.busy} onClick={p.onCancelEdit}>Cancel</Button>
      </div>
    </div>
  );
}

function DetailView(p: Props & { detail: FeatureDetail }) {
  const d = p.detail;
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [attrs, setAttrs] = useState<Attrs>({ title: d.title ?? "", category: d.category ?? "", description: d.description ?? "", surveyDate: d.surveyDate });
  const mayEdit = canEditFeature(p.role, d.createdBy, p.userId);
  const mayDelete = canDeleteFeature(p.role);
  const point = d.geometryType === "Point" ? (d.geometry as { coordinates: [number, number] }).coordinates : null;

  if (editing) {
    return (
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); await p.onSaveAttributes(attrs); setEditing(false); }}>
        <AttrFields value={attrs} onChange={setAttrs} idPrefix="edit" />
        <div className="flex gap-2">
          <Button type="submit" disabled={p.busy}>{p.busy ? "Saving…" : "Save"}</Button>
          <Button type="button" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
        </div>
      </form>
    );
  }
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold leading-snug" data-testid="feature-title">{d.title ?? "Untitled"}</h3>
        <p className="text-xs text-muted-foreground">{d.layerName} · {d.geometryType}{d.category ? ` · ${d.category}` : ""}</p>
      </div>
      {d.description ? <p className="whitespace-pre-line text-sm">{d.description}</p> : null}
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
        {point ? <div className="col-span-2"><dt className="text-muted-foreground">Position (lat, lng)</dt><dd className="font-mono font-medium" data-testid="feature-position">{formatLngLat({ lng: point[0], lat: point[1] })}</dd></div> : null}
        {d.lengthM != null ? <div><dt className="text-muted-foreground">Length</dt><dd className="font-medium" data-testid="feature-length">{formatLength(d.lengthM)}</dd></div> : null}
        {d.areaM2 != null ? <div><dt className="text-muted-foreground">Area</dt><dd className="font-medium" data-testid="feature-area">{formatArea(d.areaM2)}</dd></div> : null}
        {d.perimeterM != null ? <div><dt className="text-muted-foreground">Perimeter</dt><dd className="font-medium">{formatLength(d.perimeterM)}</dd></div> : null}
        <div><dt className="text-muted-foreground">Survey date</dt><dd className="font-medium">{d.surveyDate ? formatDate(d.surveyDate) : "–"}</dd></div>
        <div><dt className="text-muted-foreground">Added by</dt><dd className="font-medium">{d.createdByName ?? "Unknown"}</dd></div>
        <div><dt className="text-muted-foreground">Created</dt><dd className="font-medium">{formatDate(d.createdAt)}</dd></div>
        <div><dt className="text-muted-foreground">Updated</dt><dd className="font-medium">{formatDate(d.updatedAt)}</dd></div>
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={p.onZoom}><Crosshair aria-hidden="true" />Zoom to</Button>
        {mayEdit ? <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil aria-hidden="true" />Edit details</Button> : null}
        {mayEdit && isEditableGeometryType(d.geometryType) ? <Button type="button" variant="outline" size="sm" onClick={p.onStartEditGeometry}><Shapes aria-hidden="true" />Edit shape</Button> : null}
      </div>
      {mayEdit && !isEditableGeometryType(d.geometryType) ? <p className="text-xs text-muted-foreground">Multi-part shapes can&rsquo;t be reshaped on the map yet; you can still edit their details.</p> : null}
      {!mayEdit && p.role !== "viewer" ? <p className="text-xs text-muted-foreground">You can edit only the features you added.</p> : null}
      {mayDelete ? (
        confirm ? (
          <div className="space-y-2 rounded-md border border-destructive/40 p-2.5">
            <p className="text-xs">Delete this feature permanently?</p>
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="destructive" disabled={p.busy} onClick={() => void p.onDelete()}>Delete feature</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(false)}>Keep</Button>
            </div>
          </div>
        ) : <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirm(true)}><Trash2 aria-hidden="true" />Delete…</Button>
      ) : null}
    </div>
  );
}
