export const PREVIEW_WIDTH = 200;
export const PREVIEW_HEIGHT = 112;
export const PREVIEW_FPS = 20;

type PreviewSink = (source: HTMLCanvasElement | ImageBitmap) => void;
let sink: PreviewSink | null = null;
let moving = false;

export function setMapMoving(value: boolean) { moving = value; }
export function previewVisible() { return sink !== null && !moving; }

export function attachPreviewSink(next: PreviewSink) {
  sink = next;
  return () => { if (sink === next) sink = null; };
}

// Copy before the browser releases the non-preserved WebGL drawing buffer.
export function publishPreviewFrame(source: HTMLCanvasElement | ImageBitmap) {
  sink?.(source);
}
