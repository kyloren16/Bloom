import workerSource from "maplibre-gl/dist/maplibre-gl-worker.mjs?raw";
import { setWorkerUrl } from "maplibre-gl";

let ready = false;

/**
 * The production build is a single HTML file, so MapLibre's default worker lookup
 * (`new URL('./maplibre-gl-worker.mjs', import.meta.url)`) points at a file that is never shipped.
 * Embed the worker source in the bundle and hand MapLibre a blob: URL instead.
 */
export function ensureMapLibreWorker() {
  if (ready) return;
  ready = true;
  const url = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
  setWorkerUrl(url);
}
