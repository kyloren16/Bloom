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
    const detach = attachPreviewSink((frame) => ctx.drawImage(frame, 0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT));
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
    return () => { unsubscribe(); detach(); };
  }, [hasAnalysis]);

  if (!hasAnalysis) return null;
  return (
    <button
      type="button"
      onClick={() => setActiveTab("cockpit")}
      className="group pointer-events-auto absolute bottom-14 left-4 z-10 overflow-hidden rounded-md border border-line bg-surface p-1.5 text-left shadow-none transition-colors hover:border-accent"
      title="Open interactive 3D Cockpit Simulator"
    >
      <div className="relative h-[112px] w-[200px] overflow-hidden rounded-sm border border-line bg-canvas">
        <canvas ref={canvasRef} width={PREVIEW_WIDTH} height={PREVIEW_HEIGHT} className="block h-full w-full" aria-label="Live cockpit visibility preview" />
        <div className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink border border-line">
          <span ref={dotRef} className="h-1.5 w-1.5 rounded-full bg-safe" />
          <span className="font-mono tnum" ref={visRef} />
        </div>
        <div className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded bg-surface text-ink-2 border border-line transition-colors group-hover:text-accent">
          <Maximize2 size={10} />
        </div>
      </div>
      <div className="mt-1.5 flex items-center justify-between px-1 pb-0.5">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink group-hover:text-accent">
          <Box size={12} className="text-accent" />
          Click to enter 3D Cockpit
        </span>
      </div>
    </button>
  );
}