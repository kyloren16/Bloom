export const PREVIEW_WIDTH = 200;
export const PREVIEW_HEIGHT = 112;
export const PREVIEW_FPS = 24;

type PreviewSink = (source: HTMLCanvasElement) => void;
let sink: PreviewSink | null = null;

export function attachPreviewSink(next: PreviewSink) {
  sink = next;
  return () => { if (sink === next) sink = null; };
}

// Copy before the browser releases the non-preserved WebGL drawing buffer.
export function publishPreviewFrame(source: HTMLCanvasElement) {
  sink?.(source);
}