"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Camera, ImagePlus, Trash2, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { listPhotos, deletePhoto, signedUrls, uploadPhoto, type PhotoItem } from "../client-api";
import { PHOTO_LIMITS } from "../constants";
import { canDeletePhoto } from "../permissions";
import type { ProjectRole } from "@/features/projects/roles";

type Props = { sb: SupabaseClient; projectId: string; featureId: string; userId: string; role: ProjectRole; canAdd: boolean };
type Job = { id: number; name: string; state: "working" | "failed"; error?: string };

export function PhotoGallery({ sb, projectId, featureId, userId, role, canAdd }: Props) {
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [open, setOpen] = useState<PhotoItem | null>(null);
  const jobSeq = useRef(0);
  const cameraRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const list = await listPhotos(sb, featureId);
      setPhotos(list);
      setThumbs(await signedUrls(sb, list.map((p) => p.thumbnailPath)));
      setLoadError(false);
    } catch { setLoadError(true); } finally { setLoading(false); }
  }, [sb, featureId]);

  useEffect(() => { void load(); }, [load]);

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const file of Array.from(files)) {
      if (photos.length + jobs.filter((j) => j.state === "working").length >= PHOTO_LIMITS.perFeature) {
        setJobs((j) => [...j, { id: ++jobSeq.current, name: file.name, state: "failed", error: `A feature can have at most ${PHOTO_LIMITS.perFeature} photos.` }]);
        break;
      }
      const id = ++jobSeq.current;
      setJobs((j) => [...j, { id, name: file.name, state: "working" }]);
      try {
        const item = await uploadPhoto(sb, { projectId, featureId, file });
        const urls = await signedUrls(sb, [item.thumbnailPath]).catch(() => ({}));
        setPhotos((p) => [...p, item]); setThumbs((t) => ({ ...t, ...urls }));
        setJobs((j) => j.filter((x) => x.id !== id));
      } catch (e) {
        setJobs((j) => j.map((x) => (x.id === id ? { ...x, state: "failed", error: e instanceof Error ? e.message : "Couldn't add the photo." } : x)));
      }
    }
    if (cameraRef.current) cameraRef.current.value = "";
    if (pickRef.current) pickRef.current.value = "";
  };

  const remove = async (p: PhotoItem) => {
    const ok = await deletePhoto(sb, p).catch(() => null);
    if (ok === null) return setLoadError(true);
    setOpen(null);
    setPhotos((list) => list.filter((x) => x.id !== p.id));
  };

  const working = jobs.some((j) => j.state === "working");
  return (
    <section aria-label="Photos" className="space-y-2" data-testid="photos">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">Photos{photos.length ? ` (${photos.length})` : ""}</h4>
        {canAdd ? (
          <div className="flex gap-1">
            <Button type="button" variant="outline" size="sm" disabled={working} onClick={() => cameraRef.current?.click()}><Camera aria-hidden="true" />Take</Button>
            <Button type="button" variant="outline" size="sm" disabled={working} onClick={() => pickRef.current?.click()}><ImagePlus aria-hidden="true" />Add</Button>
            {/* The two file inputs are only ever opened by the buttons next to them: keep them out of the accessibility tree so screen readers do not find a second, duplicate control. */}
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="photo-camera" onChange={(e) => void add(e.target.files)} />
            <input ref={pickRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="photo-input" onChange={(e) => void add(e.target.files)} />
          </div>
        ) : null}
      </div>

      {loading ? <p role="status" className="text-xs text-muted-foreground">Loading photos…</p> : null}
      {loadError ? <Alert variant="error">Couldn&rsquo;t load or change photos. Check your connection.</Alert> : null}
      {jobs.map((j) => (
        <p key={j.id} role={j.state === "failed" ? "alert" : "status"} className={j.state === "failed" ? "flex items-start justify-between gap-2 text-xs text-destructive" : "text-xs text-muted-foreground"}>
          <span>{j.state === "working" ? `Preparing and uploading ${j.name || "photo"}…` : `${j.name || "Photo"}: ${j.error}`}</span>
          {j.state === "failed" ? <button type="button" className="underline" onClick={() => setJobs((x) => x.filter((y) => y.id !== j.id))}>Dismiss</button> : null}
        </p>
      ))}
      {!loading && !loadError && photos.length === 0 && jobs.length === 0 ? <p className="text-xs text-muted-foreground">No photos yet.</p> : null}

      {photos.length ? (
        <ul className="grid grid-cols-3 gap-1.5">
          {photos.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setOpen(p)} aria-label={`Open photo ${p.filename ?? ""}`.trim()} className="block aspect-square w-full overflow-hidden rounded-md border bg-muted">
                {thumbs[p.thumbnailPath]
                  // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived Storage URLs; next/image would proxy them
                  ? <img src={thumbs[p.thumbnailPath]} alt={p.filename ?? "Feature photo"} width={p.width} height={p.height} loading="lazy" className="size-full object-cover" />
                  : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {open ? <Lightbox sb={sb} photo={open} mayDelete={canDeletePhoto(role, open.createdBy, userId)} onClose={() => setOpen(null)} onDelete={() => remove(open)} /> : null}
    </section>
  );
}

function Lightbox({ sb, photo, mayDelete, onClose, onDelete }: { sb: SupabaseClient; photo: PhotoItem; mayDelete: boolean; onClose: () => void; onDelete: () => Promise<void> }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { signedUrls(sb, [photo.storagePath]).then((u) => setUrl(u[photo.storagePath] ?? null)).catch(() => setFailed(true)); }, [sb, photo.storagePath]);
  useEffect(() => {
    closeRef.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Photo" className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3 text-white">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm">{photo.filename ?? "Photo"} · {formatDate(photo.createdAt)} · {Math.round(photo.size / 1024)} KB</p>
        <Button ref={closeRef} type="button" variant="ghost" size="icon" aria-label="Close photo" className="text-white hover:bg-white/10" onClick={onClose}><X aria-hidden="true" /></Button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        {url
          // eslint-disable-next-line @next/next/no-img-element -- signed Storage URL
          ? <img src={url} alt={photo.filename ?? "Feature photo"} className="max-h-full max-w-full object-contain" />
          : <p role="status" className="text-sm">{failed ? "Couldn't load the photo." : "Loading…"}</p>}
      </div>
      {mayDelete ? (
        <div className="flex items-center justify-center gap-2 pt-2">
          {confirm ? (
            <>
              <span className="text-sm">Delete this photo permanently?</span>
              <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={async () => { setBusy(true); await onDelete(); setBusy(false); }}>Delete photo</Button>
              <Button type="button" size="sm" variant="ghost" className="text-white hover:bg-white/10" onClick={() => setConfirm(false)}>Keep</Button>
            </>
          ) : <Button type="button" size="sm" variant="ghost" className="text-white hover:bg-white/10" onClick={() => setConfirm(true)}><Trash2 aria-hidden="true" />Delete…</Button>}
        </div>
      ) : null}
    </div>
  );
}
