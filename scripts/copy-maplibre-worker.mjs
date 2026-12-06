// MapLibre GL 6 runs tile/GeoJSON processing in a web worker. Bundlers (Next/Turbopack) don't resolve the worker
// from the package, so it is served as a plain static file and registered with setWorkerUrl() in the map component.
import { copyFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "maplibre-gl", "dist", "maplibre-gl-worker.mjs");
const dest = join(root, "public", "maplibre", "maplibre-gl-worker.mjs");

if (!existsSync(src)) {
  console.error(`maplibre-gl worker not found at ${src}. Run \`npm install\` first.`);
  process.exit(1);
}
mkdirSync(dirname(dest), { recursive: true });
copyFileSync(src, dest);
console.log("copied maplibre-gl-worker.mjs -> public/maplibre/");
