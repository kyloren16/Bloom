import { Box, Maximize2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { clamp } from "@/utils/geo";
import { dangerColor } from "@/utils/physics";
import { telemetryAt } from "@/utils/telemetry";

const W = 200;
const H = 112;

/**
 * Compact 200×112 live visibility preview card docked bottom-left of the 2D Route Map.
 * Uses a HiDPI 2D canvas projection (zero extra WebGL context!) synced directly to Zustand so
 * it mirrors the active waypoint's real fog density, PM2.5 smog tint, lane count, and lead vehicle.
 */
export function PiP3DPreview() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visRef = useRef<HTMLSpanElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const hasAnalysis = useDrishtiStore((s) => s.analysis !== null);
  const setActiveTab = useDrishtiStore((s) => s.setActiveTab);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let scroll = 0;
    let lastTs = performance.now();

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      const s = useDrishtiStore.getState();
      const t = s.analysis
        ? telemetryAt(s.analysis, s.progress, s.departureHourOffset, s.vehicleClass)
        : null;

      const vis = t ? t.visibility : 1800;
      const pm = t ? t.pm2_5 : 90;
      const headway = t ? t.safeHeadway : 55;
      const lanes = t ? clamp(Math.round(t.road.lanes), 1, 3) : 2;
      const divided = t ? t.road.divided : true;
      const danger = t ? t.dangerScore : 20;
      const isTruck = s.hazardMode === "parked_truck";

      if (visRef.current) {
        visRef.current.textContent = t
          ? vis >= 1000
            ? `${(vis / 1000).toFixed(1)} km`
            : `${Math.round(vis)} m`
          : "—";
      }
      if (dotRef.current) dotRef.current.style.background = dangerColor(danger);

      scroll = (scroll + dt * (s.playing ? 2.4 : 0.7)) % 1;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Compute fog colour from live PM2.5 + visibility (matches 3D sceneState)
      const smog = clamp((pm - 100) / 150, 0, 1);
      const clear = clamp((vis - 1500) / 3000, 0, 1);
      const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
      const fr = Math.round(lerp(lerp(138, 158, smog), 20, clear * 0.72));
      const fg = Math.round(lerp(lerp(149, 132, smog), 22, clear * 0.72));
      const fb = Math.round(lerp(lerp(165, 104, smog), 26, clear * 0.72));
      const fogRgb = `rgb(${fr},${fg},${fb})`;

      const horizonY = H * 0.48;

      // Sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, horizonY + 8);
      sky.addColorStop(0, `rgb(${Math.round(fr * 0.45)},${Math.round(fg * 0.47)},${Math.round(fb * 0.52)})`);
      sky.addColorStop(1, fogRgb);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, horizonY + 8);

      // Ground verge
      ctx.fillStyle = "#14171a";
      ctx.fillRect(0, horizonY, W, H - horizonY);

      // Perspective highway polygon
      const vpX = W * 0.5;
      const roadHalfBottom = W * (0.34 + lanes * 0.08);
      ctx.beginPath();
      ctx.moveTo(vpX - 3, horizonY);
      ctx.lineTo(vpX + 3, horizonY);
      ctx.lineTo(vpX + roadHalfBottom, H);
      ctx.lineTo(vpX - roadHalfBottom, H);
      ctx.closePath();
      ctx.fillStyle = "#1f2328";
      ctx.fill();

      // Headlight wash (tinted by active headlightMode!)
      const hlGrad = ctx.createRadialGradient(vpX, H + 6, 4, vpX, H - 14, 72);
      if (s.headlightMode === "fog") {
        hlGrad.addColorStop(0, "rgba(255, 191, 71, 0.34)");
        hlGrad.addColorStop(1, "rgba(255, 191, 71, 0)");
      } else if (s.headlightMode === "high") {
        hlGrad.addColorStop(0, "rgba(220, 236, 255, 0.38)");
        hlGrad.addColorStop(1, "rgba(220, 236, 255, 0)");
      } else {
        hlGrad.addColorStop(0, "rgba(255, 241, 210, 0.28)");
        hlGrad.addColorStop(1, "rgba(255, 241, 210, 0)");
      }
      ctx.fillStyle = hlGrad;
      ctx.fillRect(0, horizonY, W, H - horizonY);

      // Edge lines + dashed lane lines + median
      ctx.strokeStyle = "rgba(232,234,237,0.55)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(vpX - 3, horizonY);
      ctx.lineTo(vpX - roadHalfBottom + 6, H);
      ctx.moveTo(vpX + 3, horizonY);
      ctx.lineTo(vpX + roadHalfBottom - 6, H);
      ctx.stroke();

      // Median / Jersey barrier on right side of left-hand carriageway
      if (divided) {
        ctx.strokeStyle = "#5f6368";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(vpX + 1.5, horizonY);
        ctx.lineTo(vpX + roadHalfBottom * 0.32, H);
        ctx.stroke();
      } else {
        ctx.strokeStyle = "rgba(251, 188, 4, 0.7)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(vpX + 1.5, horizonY);
        ctx.lineTo(vpX + roadHalfBottom * 0.32, H);
        ctx.stroke();
      }

      // Scrolling dashed lane stripes
      ctx.strokeStyle = "rgba(232,234,237,0.65)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 6; i++) {
        const z0 = (i + scroll) / 6;
        const z1 = Math.min(1, z0 + 0.08);
        const p0 = z0 * z0;
        const p1 = z1 * z1;
        const y0 = horizonY + p0 * (H - horizonY);
        const y1 = horizonY + p1 * (H - horizonY);
        const x0 = vpX - p0 * roadHalfBottom * 0.32;
        const x1 = vpX - p1 * roadHalfBottom * 0.32;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }

      // Subtle AR headway ribbon
      const leadNorm = clamp(1 - (headway - 15) / 90, 0.16, 0.62);
      const carY = horizonY + leadNorm * (H - horizonY) * 0.56;
      const carScale = 0.28 + leadNorm * 0.72;
      const carX = vpX - leadNorm * 6;
      ctx.beginPath();
      ctx.moveTo(carX - 7 * carScale, carY + 3 * carScale);
      ctx.lineTo(carX + 7 * carScale, carY + 3 * carScale);
      ctx.lineTo(vpX + 20, H);
      ctx.lineTo(vpX - 24, H);
      ctx.closePath();
      ctx.fillStyle = "rgba(138, 180, 248, 0.22)";
      ctx.fill();

      // Lead vehicle silhouette (attenuated by exponential fog transmittance)
      const density = 2.996 / (clamp(vis, 30, 4000) * 1.4);
      const transmit = Math.exp(-Math.pow(density * headway * 0.9, 2));
      ctx.save();
      ctx.globalAlpha = clamp(transmit, 0.14, 0.96);
      const cw = (isTruck ? 28 : 22) * carScale;
      const ch = (isTruck ? 26 : 11) * carScale;
      ctx.fillStyle = "#17191c";
      ctx.fillRect(carX - cw / 2, carY - ch, cw, ch);
      if (!isTruck) {
        ctx.fillRect(carX - cw * 0.38, carY - ch - 5 * carScale, cw * 0.76, 5.5 * carScale);
        // Crimson LED taillights (stronger cut-through than body!)
        ctx.globalAlpha = clamp(transmit * 1.35 + 0.18, 0.2, 1);
        ctx.fillStyle = "#EA4335";
        ctx.fillRect(carX - cw * 0.44, carY - ch * 0.55, cw * 0.24, Math.max(1.8, 2.5 * carScale));
        ctx.fillRect(carX + cw * 0.2, carY - ch * 0.55, cw * 0.24, Math.max(1.8, 2.5 * carScale));
        // Pulsing amber hazard blinker
        if (Math.sin(now * 0.008) > 0) {
          ctx.fillStyle = "#FBBC04";
          ctx.fillRect(carX - cw * 0.49, carY - ch * 0.55, Math.max(1.4, cw * 0.08), Math.max(1.6, 2.2 * carScale));
          ctx.fillRect(carX + cw * 0.41, carY - ch * 0.55, Math.max(1.4, cw * 0.08), Math.max(1.6, 2.2 * carScale));
        }
      } else {
        // Faint reflective bar on unlit parked truck
        ctx.globalAlpha = clamp(transmit * 0.75, 0.08, 0.75);
        ctx.fillStyle = "#c94a42";
        ctx.fillRect(carX - cw * 0.45, carY - 3 * carScale, cw * 0.9, Math.max(1.2, 1.6 * carScale));
      }
      ctx.restore();

      // Atmospheric exponential fog curtain fading toward horizon
      const fogStrength = clamp(1 - Math.log(clamp(vis, 40, 4000) / 40) / Math.log(100), 0.12, 0.92);
      const fogGrad = ctx.createLinearGradient(0, horizonY - 12, 0, H);
      fogGrad.addColorStop(0, `rgba(${fr},${fg},${fb},${fogStrength.toFixed(2)})`);
      fogGrad.addColorStop(0.45, `rgba(${fr},${fg},${fb},${(fogStrength * 0.62).toFixed(2)})`);
      fogGrad.addColorStop(1, `rgba(${fr},${fg},${fb},${(fogStrength * 0.12).toFixed(2)})`);
      ctx.fillStyle = fogGrad;
      ctx.fillRect(0, horizonY - 12, W, H - horizonY + 12);

      // Subtle high-beam backscatter wash in preview too
      if (s.headlightMode === "high" && vis < 450) {
        const glare = clamp((450 - vis) / 450, 0, 1) * 0.32;
        ctx.fillStyle = `rgba(225,236,248,${glare.toFixed(2)})`;
        ctx.fillRect(0, 0, W, H);
      }

      ctx.restore();
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [hasAnalysis]);

  if (!hasAnalysis) return null;

  return (
    <button
      type="button"
      onClick={() => setActiveTab("cockpit")}
      className="group pointer-events-auto absolute bottom-14 left-4 z-10 overflow-hidden rounded-xl border border-line bg-surface p-1.5 text-left shadow-lg transition-colors hover:border-accent"
      title="Open interactive 3D Cockpit Simulator"
    >
      <div className="relative h-[112px] w-[200px] overflow-hidden rounded-lg border border-line bg-canvas">
        <canvas ref={canvasRef} className="block h-full w-full" />
        <div className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink border border-line">
          <span ref={dotRef} className="h-1.5 w-1.5 rounded-full bg-safe" />
          <span className="font-mono tnum" ref={visRef}>
            —
          </span>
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
