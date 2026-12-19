import { Box, Maximize2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { effectiveVisibilityFor } from "@/components/three/sceneState";
import { attachPreviewSink, PREVIEW_HEIGHT, PREVIEW_WIDTH } from "@/components/three/previewFrames";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { dangerColor } from "@/utils/physics";
import { telemetryAt } from "@/utils/telemetry";

/** A reduced-resolution frame from the cockpit, including its smog blend and GPU motes. */
export function PiP3DPreview() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visRef = useRef<HTMLSpanElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const hasAnalysis = useDrishtiStore((s) => s.analysis !== null);
  const setActiveTab = useDrishtiStore((s) => s.setActiveTab);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d", { alpha: false });
    if (!ctx) return;
    const canvas = ctx.canvas;
    canvas.style.opacity = "0";
    const draw = (frame: HTMLCanvasElement | ImageBitmap) => {
      ctx.drawImage(frame, 0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
      if (canvas.style.opacity !== "1") canvas.style.opacity = "1";
    };
    let detach: (() => void) | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      detach?.();
      detach = entry.isIntersecting ? attachPreviewSink(draw) : undefined;
    });
    observer.observe(canvas);
    const updateLabel = () => {
      const s = useDrishtiStore.getState();
      if (!s.analysis) return;
      const t = telemetryAt(s.analysis, s.progress, s.departureHourOffset, s.vehicleClass, s.demoFogOverride);
      const range = effectiveVisibilityFor(t.visibility, t.pm2_5, t.pm10, t.humidity);
      if (visRef.current) {
        visRef.current.textContent = range >= 1000 ? `${(range / 1000).toFixed(1)} km` : `${Math.round(range)} m`;
        visRef.current.title = `Estimated optical range: ${Math.round(range)} m. Weather visibility: ${Math.round(t.visibility)} m.`;
      }
      if (dotRef.current) dotRef.current.style.background = dangerColor(t.dangerScore);
    };
    updateLabel();
    const unsubscribe = useDrishtiStore.subscribe((s, old) => {
      if (s.analysis !== old.analysis || s.progress !== old.progress ||
          s.departureHourOffset !== old.departureHourOffset || s.vehicleClass !== old.vehicleClass ||
          s.demoFogOverride !== old.demoFogOverride) updateLabel();
    });
    return () => { unsubscribe(); observer.disconnect(); detach?.(); };
  }, [hasAnalysis]);

  if (!hasAnalysis) return null;
  return (
    <button
      type="button"
      onClick={() => setActiveTab("cockpit")}
      className="group pointer-events-auto absolute bottom-3 left-3 z-10 overflow-hidden rounded-md border border-line bg-surface p-1 text-left shadow-none transition-colors hover:border-accent sm:bottom-14 sm:left-4 sm:p-1.5"
      title="Open interactive 3D Cockpit Simulator"
    >
      <div className="relative h-[82px] w-[146px] overflow-hidden rounded-sm border border-line bg-canvas sm:h-[112px] sm:w-[200px]">
        <div className="absolute inset-0 grid place-items-center bg-surface text-ink-2">
          <Box size={24} strokeWidth={1.25} aria-hidden="true" />
        </div>
        <canvas ref={canvasRef} width={PREVIEW_WIDTH} height={PREVIEW_HEIGHT} className="relative block h-full w-full opacity-0 transition-opacity" aria-label="Cockpit visibility preview" />
        <div className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink sm:left-2 sm:top-2 sm:gap-1.5">
          <span ref={dotRef} className="h-1.5 w-1.5 rounded-full bg-safe" />
          <span className="font-mono tnum" ref={visRef} />
        </div>
        <div className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded border border-line bg-surface text-ink-2 transition-colors group-hover:text-accent sm:right-2 sm:top-2">
          <Maximize2 size={10} />
        </div>
      </div>
      <div className="mt-1 flex items-center justify-between px-1 pb-0.5 sm:mt-1.5">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-ink group-hover:text-accent sm:text-[11px]">
          <Box size={12} className="text-accent" />
          <span className="hidden sm:inline">Click to enter 3D Cockpit</span>
          <span className="sm:hidden">3D Cockpit</span>
        </span>
      </div>
    </button>
  );
}
