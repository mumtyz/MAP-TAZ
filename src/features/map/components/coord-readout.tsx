"use client";

import { useEffect, useState } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { formatLngLat, type LngLat } from "@/features/map/coords";

/** Cursor position on desktop; the map centre after each move (touch has no hover). Subscribes on its own so panning doesn't re-render the workspace. */
export function CoordReadout({ map }: { map: MapLibreMap | null }) {
  const [pos, setPos] = useState<LngLat | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  useEffect(() => {
    if (!map) return;
    const centre = () => { const c = map.getCenter(); setPos({ lng: c.lng, lat: c.lat }); setZoom(map.getZoom()); };
    const move = (e: { lngLat: { lng: number; lat: number } }) => setPos({ lng: e.lngLat.lng, lat: e.lngLat.lat });
    centre();
    map.on("mousemove", move); map.on("moveend", centre);
    return () => { map.off("mousemove", move); map.off("moveend", centre); };
  }, [map]);
  if (!pos) return null;
  return (
    <p className="rounded-md bg-card/90 px-2.5 py-1 font-mono text-xs shadow" aria-label="Coordinates, latitude and longitude, WGS 84" data-testid="coords">
      {formatLngLat(pos)}{zoom != null ? ` · z${zoom.toFixed(1)}` : ""}
    </p>
  );
}
