import { Maximize2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { dangerColor } from "@/utils/physics";
import { buildDangerSegments, routeBlackspots, routeTollPlazas } from "@/utils/segments";
import { telemetryAt } from "@/utils/telemetry";

const W = 180;
const H = 140;
const KM_PER_DEG_LAT = 111.32;
const VIEW_SPAN_KM = 6.5; // ~6.5 km vertical span inside minimap

/**
 * Compact 180×140 heading-up 2D minimap docked in the bottom-right corner of the 3D Cockpit view.
 * Drawn on a HiDPI 2D canvas synced to Zustand via subscription (zero extra WebGL context).
 */
export function PiPMinimap() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const kmRef = useRef<HTMLSpanElement>(null);
  const analysis = useDrishtiStore((s) => s.analysis);
  const departureHourOffset = useDrishtiStore((s) => s.departureHourOffset);
  const vehicleClass = useDrishtiStore((s) => s.vehicleClass);
  const setActiveTab = useDrishtiStore((s) => s.setActiveTab);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !analysis) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const segs = buildDangerSegments(analysis, departureHourOffset, vehicleClass);
    const spots = routeBlackspots(analysis, 4);
    const tolls = routeTollPlazas(analysis, 10);
    const pxPerKm = H / VIEW_SPAN_KM;

    const render = () => {
      const s = useDrishtiStore.getState();
      if (!s.analysis) return;
      const t = telemetryAt(s.analysis, s.progress, s.departureHourOffset, s.vehicleClass);
      if (kmRef.current) kmRef.current.textContent = `km ${t.distanceKm.toFixed(1)}`;

      const cosLat = Math.cos((t.lat * Math.PI) / 180);
      const hdgRad = (t.heading * Math.PI) / 180;
      const cosH = Math.cos(hdgRad);
      const sinH = Math.sin(hdgRad);
      const cx = W * 0.5;
      const cy = H * 0.64; // shifted slightly down so more road ahead is visible

      const project = (lat: number, lng: number): [number, number] => {
        const eastKm = (lng - t.lng) * cosLat * KM_PER_DEG_LAT;
        const northKm = (lat - t.lat) * KM_PER_DEG_LAT;
        // Rotate by -heading so vehicle heading points straight UP (-y on canvas)
        const rx = eastKm * cosH - northKm * sinH;
        const ry = -(eastKm * sinH + northKm * cosH);
        return [cx + rx * pxPerKm, cy + ry * pxPerKm];
      };

      ctx.save();
      ctx.scale(dpr, dpr);

      // Night basemap charcoal background
      ctx.fillStyle = "#191919";
      ctx.fillRect(0, 0, W, H);

      // Subtle rotated 2 km tactical grid
      ctx.strokeStyle = "#2A2A2A";
      ctx.lineWidth = 1;
      const gridStep = 2 * pxPerKm;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-hdgRad);
      for (let g = -180; g <= 180; g += gridStep) {
        ctx.beginPath();
        ctx.moveTo(g, -180);
        ctx.lineTo(g, 180);
        ctx.moveTo(-180, g);
        ctx.lineTo(180, g);
        ctx.stroke();
      }
      ctx.restore();

      // Route dark casing
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#0B0C0E";
      ctx.lineWidth = 8;
      ctx.beginPath();
      for (let i = 0; i < s.analysis.polyline.length; i += 2) {
        const p = s.analysis.polyline[i];
        const [x, y] = project(p.lat, p.lng);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Danger-coloured segments
      ctx.lineWidth = 4.5;
      for (const seg of segs) {
        ctx.strokeStyle = seg.color;
        ctx.beginPath();
        seg.path.forEach((p, idx) => {
          const [x, y] = project(p.lat, p.lng);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }

      // Toll plaza dots
      for (const tp of tolls) {
        const [x, y] = project(tp.lat, tp.lng);
        if (x < -10 || x > W + 10 || y < -10 || y > H + 10) continue;
        ctx.fillStyle = "#222222";
        ctx.strokeStyle = "#9E9E9E";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // MoRTH blackspot crimson diamonds
      for (const b of spots) {
        const [x, y] = project(b.lat, b.lng);
        if (x < -10 || x > W + 10 || y < -10 || y > H + 10) continue;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = "#2B1416";
        ctx.strokeStyle = "#E5484D";
        ctx.lineWidth = 1.6;
        ctx.fillRect(-3.5, -3.5, 7, 7);
        ctx.strokeRect(-3.5, -3.5, 7, 7);
        ctx.restore();
      }

      // North compass ring indicator (top-left inside canvas)
      const nx = 18;
      const ny = 18;
      ctx.fillStyle = "#191919";
      ctx.strokeStyle = "#2E2E2E";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(nx, ny, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const tipX = nx - Math.sin(hdgRad) * 6.5;
      const tipY = ny - Math.cos(hdgRad) * 6.5;
      ctx.fillStyle = "#E5484D";
      ctx.beginPath();
      ctx.arc(tipX, tipY, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#EEEEEE";
      ctx.font = "600 8px 'IBM Plex Sans', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("N", nx, ny + 0.5);

      // Subtle 1 km scale bar (bottom-left inside canvas)
      const barLen = pxPerKm;
      ctx.strokeStyle = "#9E9E9E";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(10, H - 10);
      ctx.lineTo(10 + barLen, H - 10);
      ctx.moveTo(10, H - 13);
      ctx.lineTo(10, H - 10);
      ctx.moveTo(10 + barLen, H - 13);
      ctx.lineTo(10 + barLen, H - 10);
      ctx.stroke();
      ctx.fillStyle = "#9E9E9E";
      ctx.font = "500 8px 'IBM Plex Mono', monospace";
      ctx.textAlign = "left";
      ctx.fillText("1 km", 10, H - 18);

      // Centered heading-up Google-blue vehicle puck
      ctx.fillStyle = "#191919";
      ctx.strokeStyle = dangerColor(t.dangerScore);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#EEEEEE";
      ctx.beginPath();
      ctx.moveTo(cx, cy - 6);
      ctx.lineTo(cx + 5, cy + 5);
      ctx.lineTo(cx, cy + 2.4);
      ctx.lineTo(cx - 5, cy + 5);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    };

    render();
    const unsub = useDrishtiStore.subscribe((s) => s.progress, render);
    return () => unsub();
  }, [analysis, departureHourOffset, vehicleClass]);

  if (!analysis) return null;

  return (
    <button
      type="button"
      onClick={() => setActiveTab("map")}
      title="Heading-up minimap — click to return to 2D Route Map"
      className="group pointer-events-auto absolute bottom-5 right-4 z-20 overflow-hidden rounded-xl border border-line bg-surface p-1 text-left shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition-colors hover:border-accent"
    >
      <div className="relative h-[140px] w-[180px] overflow-hidden rounded-lg border border-line bg-canvas">
        <canvas ref={canvasRef} className="block h-full w-full" />
        <div className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded border border-line bg-surface text-ink-2 transition-colors group-hover:text-accent">
          <Maximize2 size={10} />
        </div>
        <div className="absolute bottom-1.5 right-1.5 rounded border border-line bg-surface px-1.5 py-0.5 font-mono tnum text-[10px] text-ink">
          <span ref={kmRef}>km 0.0</span>
        </div>
      </div>
    </button>
  );
}
