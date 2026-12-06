"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, Crosshair, Eye, EyeOff, Layers, Pencil, Plus, Trash2, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { Basemap } from "@/config/basemaps";
import { layerColor } from "@/features/map/palette";
import type { LayerRow } from "@/features/map/types";

type Props = {
  projectId: string; projectName: string; layers: LayerRow[]; visible: Record<string, boolean>; activeId: string | null;
  canManage: boolean; canDelete: boolean; canDraw: boolean; basemaps: Basemap[]; basemapId: string; basemapLocked: boolean;
  onToggle: (id: string) => void; onActive: (id: string) => void; onZoom: (id: string) => void;
  onCreate: (name: string, type: LayerRow["geometryType"]) => Promise<string | null>;
  onRename: (id: string, name: string) => Promise<string | null>;
  onDelete: (id: string) => Promise<string | null>;
  onBasemap: (id: string) => void; onClose: () => void;
};

const TYPE_LABEL: Record<LayerRow["geometryType"], string> = { Point: "Points", LineString: "Lines", Polygon: "Polygons", Mixed: "Mixed" };

export function LayerPanel(p: Props) {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <header className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
        <div className="min-w-0">
          <Link href={`/projects/${p.projectId}`} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronLeft aria-hidden="true" className="size-3.5" />Project
          </Link>
          <h1 className="truncate text-sm font-semibold">{p.projectName}</h1>
        </div>
        <Button type="button" variant="ghost" size="icon" className="size-9 lg:hidden" aria-label="Close layers" onClick={p.onClose}><X aria-hidden="true" /></Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-center justify-between px-3 pb-1 pt-3">
          <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><Layers aria-hidden="true" className="size-3.5" />Layers</h2>
          {p.canManage ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => { setAdding((v) => !v); setError(null); }} aria-expanded={adding}>
              <Plus aria-hidden="true" />New layer
            </Button>
          ) : null}
        </div>

        {adding ? <NewLayerForm onCreate={async (n, t) => { const e = await p.onCreate(n, t); setError(e); if (!e) setAdding(false); return e; }} error={error} /> : null}

        {p.layers.length === 0 ? (
          <p className="px-3 py-4 text-sm text-muted-foreground">
            {p.canManage ? "No layers yet. Create a layer to start collecting features." : "This project has no layers yet."}
          </p>
        ) : (
          <ul className="px-1.5 pb-2">
            {p.layers.map((l, i) => (
              <LayerItem key={l.id} layer={l} color={layerColor(i)} visible={p.visible[l.id] !== false} active={p.activeId === l.id}
                canManage={p.canManage} canDelete={p.canDelete} canDraw={p.canDraw}
                onToggle={() => p.onToggle(l.id)} onActive={() => p.onActive(l.id)} onZoom={() => p.onZoom(l.id)}
                onRename={(n) => p.onRename(l.id, n)} onDelete={() => p.onDelete(l.id)} />
            ))}
          </ul>
        )}
      </div>

      <footer className="space-y-1.5 border-t px-3 py-3">
        <label htmlFor="basemap" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Basemap</label>
        <Select id="basemap" value={p.basemapId} disabled={p.basemapLocked} onChange={(e) => p.onBasemap(e.target.value)} className="h-10">
          {p.basemaps.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
        </Select>
        {p.basemapLocked ? <p className="text-xs text-muted-foreground">Finish or cancel what you are drawing to change the basemap.</p> : null}
      </footer>
    </>
  );
}

function NewLayerForm({ onCreate, error }: { onCreate: (name: string, type: LayerRow["geometryType"]) => Promise<string | null>; error: string | null }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<LayerRow["geometryType"]>("Point");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mx-3 mb-2 space-y-2 rounded-lg border bg-muted/50 p-3"
      onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onCreate(name, type); setBusy(false); }}
    >
      {error ? <Alert variant="error">{error}</Alert> : null}
      <label htmlFor="layer-name" className="sr-only">Layer name</label>
      <Input id="layer-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Layer name" maxLength={100} required className="h-10" />
      <label htmlFor="layer-type" className="sr-only">Geometry type</label>
      <Select id="layer-type" value={type} onChange={(e) => setType(e.target.value as LayerRow["geometryType"])} className="h-10">
        <option value="Point">Points</option><option value="LineString">Lines</option><option value="Polygon">Polygons</option><option value="Mixed">Mixed (any shape)</option>
      </Select>
      <Button type="submit" size="sm" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create layer"}</Button>
    </form>
  );
}

function LayerItem({ layer, color, visible, active, canManage, canDelete, canDraw, onToggle, onActive, onZoom, onRename, onDelete }: {
  layer: LayerRow; color: string; visible: boolean; active: boolean; canManage: boolean; canDelete: boolean; canDraw: boolean;
  onToggle: () => void; onActive: () => void; onZoom: () => void;
  onRename: (name: string) => Promise<string | null>; onDelete: () => Promise<string | null>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(layer.name);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <li className={cn("rounded-lg", active && "bg-muted")}>
      <div className="flex items-center gap-1 px-1.5 py-1">
        <button type="button" onClick={onToggle} aria-pressed={visible} aria-label={`${visible ? "Hide" : "Show"} layer ${layer.name}`} className="grid size-9 shrink-0 place-items-center rounded-md hover:bg-card">
          {visible ? <Eye aria-hidden="true" className="size-4" /> : <EyeOff aria-hidden="true" className="size-4 text-muted-foreground" />}
        </button>
        <span aria-hidden="true" className="size-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        <button type="button" onClick={onActive} disabled={!canDraw} aria-pressed={active} title={canDraw ? "Draw new features into this layer" : undefined}
          className="min-w-0 flex-1 px-1.5 py-1 text-left disabled:cursor-default">
          <span className="block truncate text-sm font-medium">{layer.name}</span>
          <span className="block text-xs text-muted-foreground">{TYPE_LABEL[layer.geometryType]}{active && canDraw ? " · drawing here" : ""}</span>
        </button>
        <Button type="button" variant="ghost" size="icon" className="size-9" aria-label={`Zoom to layer ${layer.name}`} onClick={onZoom}><Crosshair aria-hidden="true" /></Button>
        {canManage ? (
          <Button type="button" variant="ghost" size="icon" className="size-9" aria-label={`Edit layer ${layer.name}`} aria-expanded={open} onClick={() => { setOpen((v) => !v); setConfirm(false); setError(null); }}>
            <Pencil aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {open ? (
        <div className="space-y-2 px-3 pb-3">
          {error ? <Alert variant="error">{error}</Alert> : null}
          <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); const r = await onRename(name); setError(r); if (!r) setOpen(false); }}>
            <label htmlFor={`rename-${layer.id}`} className="sr-only">Layer name</label>
            <Input id={`rename-${layer.id}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required className="h-10" />
            <Button type="submit" size="sm" variant="outline" disabled={!name.trim() || name.trim() === layer.name}>Rename</Button>
          </form>
          {canDelete ? (
            confirm ? (
              <div className="space-y-2 rounded-md border border-destructive/40 p-2">
                <p className="text-xs">Delete this layer and every feature in it? This can&rsquo;t be undone.</p>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="destructive" onClick={async () => { const r = await onDelete(); if (r) setError(r); }}>Delete layer</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(false)}>Keep</Button>
                </div>
              </div>
            ) : (
              <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirm(true)}><Trash2 aria-hidden="true" />Delete layer…</Button>
            )
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
