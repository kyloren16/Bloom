import CockpitWorker from "./cockpit.worker?worker&inline";
import { createCockpit } from "./CockpitWorld";
import { sceneState } from "./renderState";
import { lightState } from "./volumetrics/lightingState";
import type { LabelFrame } from "./ARBrakingOverlay";
import { PREVIEW_HEIGHT, PREVIEW_WIDTH, PREVIEW_FPS, publishPreviewFrame, previewVisible } from "./previewFrames";

export interface CockpitInput {
  scene: typeof sceneState;
  lighting: typeof lightState.t;
  elevation: number;
  phase: typeof lightState.phase;
  width: number;
  height: number;
  dpr: number;
  preview: boolean;
  now: number;
}

interface Result {
  labels: LabelFrame | null;
  bitmap?: ImageBitmap;
  error?: string;
}

// GSAP adds a circular cache with functions to each tween target.
function snapshot() {
  const { _gsap, ...state } = sceneState as typeof sceneState & { _gsap?: unknown };
  return { ...state, beamColor: state.beamColor.clone(), fogColor: state.fogColor.clone() };
}

export function startCockpit(
  host: HTMLDivElement,
  mode: () => "active" | "preview" | "warmup" | "paused",
  present: (labels: LabelFrame) => void,
  failed: () => void,
) {
  let worker: Worker | undefined;
  let local: Awaited<ReturnType<typeof createCockpit>> | undefined;
  let disposed = false;
  let pending = false;
  let frame = 0;
  let lastPreview = -Infinity;
  let transfer: OffscreenCanvas | undefined;
  let canvas = document.createElement("canvas");
  let warmed = false;
  let warming = false;

  function attachCanvas() {
    if (canvas.parentNode) canvas = document.createElement("canvas");
    canvas.className = "block h-full w-full";
    host.replaceChildren(canvas);
  }

  function fallback(error: unknown) {
    if (disposed) return;
    console.warn("Cockpit renderer", error);
    if (!worker) {
      cancelAnimationFrame(frame);
      failed();
      return;
    }
    worker.terminate();
    worker = undefined;
    transfer = undefined;
    attachCanvas();
    pending = false;
  }

  function complete({ labels, bitmap, error }: Result) {
    if (error) return fallback(error);
    pending = false;
    warmed = true;
    if (!disposed && !warming) {
      if (labels && mode() === "active") {
        // Some browsers support worker WebGL but cannot transfer an HTML canvas.
        if (bitmap) {
          if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
          if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
          const output = canvas.getContext("bitmaprenderer");
          if (output) output.transferFromImageBitmap(bitmap);
          else canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
        }
        present(labels);
      }
      if (!labels && mode() === "preview") publishPreviewFrame(bitmap ?? canvas);
    }
    bitmap?.close();
  }

  attachCanvas();
  if (typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined") {
    try {
      worker = new CockpitWorker();
      worker.onmessage = (event: MessageEvent<Result>) => complete(event.data);
      worker.onerror = fallback;
      transfer = canvas.transferControlToOffscreen?.();
    } catch (error) {
      worker?.terminate();
      worker = undefined;
      attachCanvas();
      console.warn("Using local cockpit renderer", error);
    }
  }

  async function drawLocal(input: CockpitInput) {
    local ??= await createCockpit(canvas, input);
    if (disposed) return local.dispose();
    complete({ labels: await local.draw(input) });
  }

  // Only one frame may be in flight, including during shader compilation.
  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    if (pending || document.hidden || disposed) return;
    const current = mode();
    if (current === "paused") return;
    // Without worker WebGL, only build the heavy scene after the driver opens it.
    if (!worker && !local && current !== "active") return;
    warming = current === "warmup";
    if (warming && (warmed || !worker)) return;
    const preview = current !== "active";
    if (preview && !warming && (!previewVisible() || now - lastPreview < 1000 / PREVIEW_FPS - 1)) return;
    if (preview) lastPreview = now;
    const input: CockpitInput = {
      scene: worker ? snapshot() : sceneState,
      lighting: lightState.t,
      elevation: lightState.elevationDeg,
      phase: lightState.phase,
      width: preview ? PREVIEW_WIDTH : host.clientWidth,
      height: preview ? PREVIEW_HEIGHT : host.clientHeight,
      dpr: preview ? 1 : Math.min(1.25, Math.max(1, window.devicePixelRatio)),
      preview, now,
    };
    if (!input.width || !input.height) return;
    pending = true;
    if (worker) {
      try {
        worker.postMessage({ ...input, canvas: transfer }, transfer ? [transfer] : []);
        transfer = undefined;
      } catch (error) {
        fallback(error);
      }
    } else {
      void drawLocal(input).catch(fallback);
    }
  }
  frame = requestAnimationFrame(tick);
  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    worker?.terminate();
    local?.dispose();
    host.replaceChildren();
  };
}
