import { createCockpit } from "./CockpitWorld";
import type { CockpitInput } from "./cockpitFrames";

let canvas: OffscreenCanvas;
let direct = false;
let renderer: Awaited<ReturnType<typeof createCockpit>>;

self.onmessage = async ({ data }: MessageEvent<CockpitInput & { canvas?: OffscreenCanvas }>) => {
  try {
    if (!renderer) {
      direct = !!data.canvas;
      canvas = data.canvas ?? new OffscreenCanvas(data.width, data.height);
      renderer = await createCockpit(canvas, data);
    }
    const labels = await renderer.draw(data);
    const bitmap = data.preview || !direct ? canvas.transferToImageBitmap() : null;
    self.postMessage({ labels, bitmap }, { transfer: bitmap ? [bitmap] : [] });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
