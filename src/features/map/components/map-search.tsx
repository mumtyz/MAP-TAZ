"use client";

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Marker, type Map as MapLibreMap } from "maplibre-gl";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { parseCoordinateQuery } from "@/features/map/coords";
import { searchFeatures } from "@/features/map/client-api";
import type { SearchHit } from "@/features/map/types";

type Props = { map: MapLibreMap | null; supabase: SupabaseClient; projectId: string; onPick: (hit: SearchHit) => void };

/** Jump to "lat, lng", or find features in this project by title, category or description. */
export function MapSearch({ map, supabase, projectId, onPick }: Props) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const marker = useRef<Marker | null>(null);
  const seq = useRef(0);

  useEffect(() => () => { marker.current?.remove(); }, []);

  useEffect(() => {
    const text = q.trim();
    if (text.length < 2 || parseCoordinateQuery(text)) return;
    const id = ++seq.current;
    const t = window.setTimeout(() => {
      searchFeatures(supabase, projectId, text)
        .then((r) => { if (id === seq.current) { setHits(r); setMsg(r.length ? null : "No matching features."); } })
        .catch(() => { if (id === seq.current) setMsg("Search failed. Try again."); });
    }, 300);
    return () => window.clearTimeout(t);
  }, [q, supabase, projectId]);

  function clear() {
    seq.current++; setQ(""); setHits([]); setMsg(null); marker.current?.remove(); marker.current = null;
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const c = parseCoordinateQuery(q);
    if (!c || !map) return;
    marker.current?.remove();
    marker.current = new Marker({ color: "#f2631c" }).setLngLat([c.lng, c.lat]).addTo(map);
    marker.current.getElement().style.pointerEvents = "none"; // never block drawing or selecting underneath
    map.flyTo({ center: [c.lng, c.lat], zoom: Math.max(map.getZoom(), 16) });
    setHits([]); setMsg(null);
  }

  return (
    <form onSubmit={submit} role="search" className="relative w-full">
      <label htmlFor="map-search" className="sr-only">Search features or enter coordinates</label>
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        id="map-search" type="search" value={q} autoComplete="off" placeholder="Search or lat, lng"
        onChange={(e) => { setQ(e.target.value); setHits([]); setMsg(null); }}
        className="bg-card pl-9 pr-10 shadow-lg"
      />
      {q ? (
        <button type="button" onClick={clear} aria-label="Clear search" className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:text-foreground">
          <X aria-hidden="true" className="size-4" />
        </button>
      ) : null}
      {hits.length || msg ? (
        <div className="absolute left-0 right-0 top-12 z-40 overflow-hidden rounded-lg border bg-card shadow-lg">
          {msg ? <p className="p-3 text-sm text-muted-foreground">{msg}</p> : null}
          <ul>
            {hits.map((h) => (
              <li key={h.id}>
                <button type="button" onClick={() => { onPick(h); setHits([]); }} className="flex w-full flex-col items-start gap-0.5 px-3 py-2.5 text-left hover:bg-muted">
                  <span className="text-sm font-medium">{h.title ?? "Untitled"}</span>
                  <span className="text-xs text-muted-foreground">{h.layerName} · {h.geometryType}{h.category ? ` · ${h.category}` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </form>
  );
}
