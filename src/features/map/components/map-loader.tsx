"use client";

import dynamic from "next/dynamic";

/** MapLibre needs the browser (WebGL, window), so the workspace is never rendered on the server. */
const MapWorkspace = dynamic(() => import("./map-workspace"), {
  ssr: false,
  loading: () => (
    <div role="status" className="grid h-dvh place-items-center bg-muted text-sm text-muted-foreground">Loading map…</div>
  ),
});

export const MapLoader = MapWorkspace;
