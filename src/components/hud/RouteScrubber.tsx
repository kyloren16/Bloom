import gsap from "gsap";
import { FastForward, Flag, Pause, Play, SkipBack } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { cn } from "@/utils/cn";
import { buildRouteSnapshot } from "@/utils/forecastOptimizer";
import { dangerColor, SEVERITY_LABEL } from "@/utils/physics";
import { telemetryAt } from "@/utils/telemetry";

const CHART_H = 48;
const TOOLTIP_HALF = 84;

export function RouteScrubber({ docked = false }: { docked?: boolean }) {
  const {
    analysis,
    activeTab,
    departureHourOffset,
    vehicleClass,
    playing,
    togglePlaying,
    setProgress,
    setPlaying,
    playbackKmPerSec,
    setPlaybackSpeed,
    jumpToWorst,
  } = useDrishtiStore(
    useShallow((s) => ({
      analysis: s.analysis,
      activeTab: s.activeTab,
      departureHourOffset: s.departureHourOffset,
      vehicleClass: s.vehicleClass,
      playing: s.playing,
      togglePlaying: s.togglePlaying,
      setProgress: s.setProgress,
      setPlaying: s.setPlaying,
      playbackKmPerSec: s.playbackKmPerSec,
      setPlaybackSpeed: s.setPlaybackSpeed,
      jumpToWorst: s.jumpToWorst,
    })),
  );
  const trackRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const tipKmRef = useRef<HTMLDivElement>(null);
  const tipMetaRef = useRef<HTMLDivElement>(null);
  const tipDotRef = useRef<HTMLSpanElement>(null);
  const mobileRiskRef = useRef<HTMLSpanElement>(null);
  const worstFlagRef = useRef<HTMLButtonElement>(null);
  const kmRef = useRef<HTMLSpanElement>(null);
  const dragging = useRef(false);
  const [width, setWidth] = useState(0);

  // Measure the track so the bar chart renders cleanly in pixel space
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    setWidth(Math.round(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);

  const chart = useMemo(() => {
    if (!analysis) return null;
    const snap = buildRouteSnapshot(analysis, departureHourOffset, vehicleClass);
    const total = Math.max(0.01, analysis.distanceKm);
    const bars = snap.waypoints.slice(0, -1).map((ew, i) => {
      const next = snap.waypoints[i + 1];
      const d0 = ew.waypoint.distanceKm;
      const d1 = next.waypoint.distanceKm;
      const score = (ew.physics.dangerScore + next.physics.dangerScore) / 2;
      const x = (d0 / total) * width;
      const wPx = Math.max(2, ((d1 - d0) / total) * width - 2);
      const h = Math.max(2, (score / 100) * (CHART_H - 4));
      return { x, w: wPx, h, color: dangerColor(score), isWorst: i === snap.worstIndex || i + 1 === snap.worstIndex };
    });
    const baseStep = total > 300 ? 50 : total > 120 ? 25 : 10;
    const tickStep = baseStep * Math.max(1, Math.ceil((total * 32) / (Math.max(1, width) * baseStep)));
    const ticks: number[] = [];
    for (let k = 0; k <= total; k += tickStep) ticks.push(k);
    const worstWp = snap.waypoints[snap.worstIndex];
    const worstProgress = (worstWp?.waypoint.distanceKm ?? 0) / total;
    const worstX = worstProgress * width;
    const worstKm = worstWp?.waypoint.distanceKm ?? 0;
    const worstScore = worstWp?.physics.dangerScore ?? 0;
    return { bars, ticks, worstX, worstKm, worstScore };
  }, [analysis, departureHourOffset, vehicleClass, width]);

  // Handle, tooltip, worst-flag fade and readout follow Zustand at 60 fps without React re-renders
  useEffect(() => {
    const apply = (p: number) => {
      if (handleRef.current) handleRef.current.style.left = `${p * 100}%`;
      const tipX = Math.max(TOOLTIP_HALF, Math.min(width - TOOLTIP_HALF, p * width));
      if (tipRef.current) tipRef.current.style.left = `${tipX}px`;
      if (worstFlagRef.current && chart) {
        const overlaps = Math.abs(tipX - chart.worstX) < TOOLTIP_HALF + 36;
        worstFlagRef.current.classList.toggle("sm:invisible", overlaps);
      }
      const s = useDrishtiStore.getState();
      if (!s.analysis) return;
      const km = p * s.analysis.distanceKm;
      if (kmRef.current) kmRef.current.textContent = km.toFixed(1);
      if (tipKmRef.current) tipKmRef.current.textContent = `${km.toFixed(1)} km`;
      if (tipMetaRef.current || tipDotRef.current) {
        const t = telemetryAt(s.analysis, p, s.departureHourOffset, s.vehicleClass, s.demoFogOverride);
        if (tipMetaRef.current) {
          tipMetaRef.current.textContent = `${Math.round(t.dangerScore)} / 100 · ${SEVERITY_LABEL[t.severity]}`;
        }
        if (tipDotRef.current) tipDotRef.current.style.background = dangerColor(t.dangerScore);
        if (mobileRiskRef.current) {
          mobileRiskRef.current.textContent = `${Math.round(t.dangerScore)} · ${SEVERITY_LABEL[t.severity]}`;
          mobileRiskRef.current.style.color = dangerColor(t.dangerScore);
        }
      }
    };
    apply(useDrishtiStore.getState().progress);
    const unsubs = [
      useDrishtiStore.subscribe((s) => s.progress, apply),
      useDrishtiStore.subscribe((s) => s.departureHourOffset, () => apply(useDrishtiStore.getState().progress)),
      useDrishtiStore.subscribe((s) => s.vehicleClass, () => apply(useDrishtiStore.getState().progress)),
      useDrishtiStore.subscribe((s) => s.demoFogOverride, () => apply(useDrishtiStore.getState().progress)),
    ];
    return () => unsubs.forEach((u) => u());
  }, [analysis, chart, width]);

  // Auto-drive playback on the GSAP ticker
  useEffect(() => {
    if (!playing || !analysis) return;
    const tick = (_t: number, deltaMs: number) => {
      const s = useDrishtiStore.getState();
      const next = s.progress + ((deltaMs / 1000) * s.playbackKmPerSec) / analysis.distanceKm;
      if (next >= 1) {
        s.setProgress(1);
        s.setPlaying(false);
      } else {
        s.setProgress(next);
      }
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, [playing, analysis]);

  const scrubFromEvent = (e: React.PointerEvent) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setProgress((e.clientX - rect.left) / rect.width);
  };

  return (
    <footer
      className={cn(
        "cad-grid-bg pointer-events-auto absolute z-30 flex h-[70px] items-center gap-2 rounded-sm border border-line bg-surface px-2.5 sm:h-[84px] sm:gap-3 sm:px-3.5",
        docked
          ? "inset-0"
          : "bottom-2 left-2 right-2 lg:bottom-4 lg:left-[412px] lg:right-4",
      )}
    >
      {/* Playback controls */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            setProgress(0);
          }}
          disabled={!analysis}
          className="hidden h-9 w-9 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink disabled:cursor-not-allowed disabled:text-ink-3 sm:flex"
          title="Skip back"
          aria-label="Skip back"
        >
          <SkipBack size={16} />
        </button>
        <button
          type="button"
          onClick={togglePlaying}
          disabled={!analysis}
          className="cad-hatch flex h-9 w-9 items-center justify-center rounded-sm border border-[#9E8F76] bg-[#191612] text-ink transition-colors hover:border-accent hover:bg-surface-3 disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-3 disabled:text-ink-3 sm:h-10 sm:w-10"
          title={playing ? "Pause" : "Play"}
          aria-label={playing ? "Pause" : "Play"}
        >
          {playing ? <Pause size={17} /> : <Play size={17} className="ml-0.5" />}
        </button>
        <button
          type="button"
          onClick={() => setPlaybackSpeed(playbackKmPerSec >= 4.8 ? 1.6 : playbackKmPerSec * 2)}
          disabled={!analysis}
          className="hidden h-9 items-center gap-1 rounded-sm border border-line bg-surface-2 px-2.5 font-mono text-xs text-ink-2 transition-colors hover:border-line-strong hover:bg-surface-3 hover:text-ink disabled:cursor-not-allowed disabled:text-ink-3 sm:flex"
          title="Playback speed"
        >
          <FastForward size={12} />
          {Math.round(playbackKmPerSec / 1.6)}x
        </button>
      </div>

      {/* Hazard bar chart + worst-segment flag + playhead tooltip */}
      <div className="relative flex h-full min-w-0 flex-1 flex-col justify-center">
        <div
          ref={trackRef}
          role="slider"
          tabIndex={analysis ? 0 : -1}
          aria-label="Route position"
          aria-valuemin={0}
          aria-valuemax={100}
          className={cn(
            "group/track relative h-[48px] w-full select-none touch-none outline-none focus-visible:ring-1 focus-visible:ring-accent",
            analysis ? "cursor-pointer" : "cursor-not-allowed",
          )}
          onPointerDown={(e) => {
            if (!analysis) return;
            if ((e.target as HTMLElement).closest("[data-worst-flag]")) return;
            dragging.current = true;
            (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            setPlaying(false);
            scrubFromEvent(e);
          }}
          onPointerMove={(e) => dragging.current && scrubFromEvent(e)}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
          onKeyDown={(e) => {
            if (!analysis) return;
            if (e.key === "ArrowRight") setProgress(useDrishtiStore.getState().progress + 0.01);
            else if (e.key === "ArrowLeft") setProgress(useDrishtiStore.getState().progress - 0.01);
            else return;
            e.preventDefault();
          }}
        >
          <svg width={width} height={CHART_H} className="absolute inset-0 overflow-visible">
            {chart ? (
              <>
                <line x1={0} x2={width} y1={CHART_H - 0.5} y2={CHART_H - 0.5} stroke="#3A342B" strokeWidth={1} />
                {chart.bars.map((b, i) => (
                  <rect key={i} x={b.x + 1} y={CHART_H - 1 - b.h} width={b.w} height={b.h} rx={1.5} fill={b.color} />
                ))}
                {/* Crisp #E5484D vertical pin stem aligned to the highest-danger waypoint */}
                <line
                  x1={chart.worstX}
                  x2={chart.worstX}
                  y1={-6}
                  y2={CHART_H}
                  stroke="#E5484D"
                  strokeWidth={1.5}
                />
                <circle cx={chart.worstX} cy={-2} r={2.5} fill="#E5484D" />
              </>
            ) : (
              <text x={width / 2} y={CHART_H / 2 + 4} textAnchor="middle" fill="#9E9380" fontSize={12} fontFamily="IBM Plex Sans, sans-serif">
                Analyze a route to see the hazard chart
              </text>
            )}
          </svg>

          {/* Crisp #E5484D Worst-Segment Flag directly above the highest-danger bar */}
          {chart && analysis && (
            <button
              ref={worstFlagRef}
              type="button"
              data-worst-flag
              onClick={jumpToWorst}
              title={`Jump to worst segment · km ${chart.worstKm.toFixed(0)} · Danger ${chart.worstScore}/100`}
              className="absolute bottom-full z-10 mb-1.5 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded border border-danger bg-[#2B1416] px-1.5 py-0.5 text-[10px] font-semibold text-blackspot transition-colors duration-150 hover:bg-[#5A2327] sm:mb-3.5"
              style={{
                left: `${chart.worstX}px`,
              }}
            >
              <Flag size={9} className="shrink-0 fill-current" />
              <span className="font-mono tnum">km {chart.worstKm.toFixed(0)}</span>
            </button>
          )}

          {/* Scrubber handle */}
          <div ref={handleRef} className="pointer-events-none absolute inset-y-0 z-10 w-0" style={{ left: "0%" }}>
            <div className="absolute inset-y-0 -left-px w-[2px] bg-accent" />
            <div className="absolute -left-[7px] top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full border-2 border-surface bg-accent" />
          </div>

          {/* Exact km marker tooltip (auto-tucks on Trip Brief unless hovering the scrubber) */}
          <div
            ref={tipRef}
            className={cn(
              "pointer-events-none absolute bottom-full z-20 mb-3.5 w-[168px] rounded-md border border-line bg-surface-2 px-2 py-1.5 text-center shadow-none transition-opacity duration-150 max-sm:hidden",
              !analysis && "hidden",
              activeTab === "brief" && "opacity-0 group-hover/track:opacity-100",
            )}
            style={{ left: "0%", transform: "translateX(-50%)" }}
          >
            <div ref={tipKmRef} className="font-mono tnum text-xs font-medium text-ink">
              0.0 km
            </div>
            <div className="mt-0.5 flex items-center justify-center gap-1 text-[10px] text-ink-2">
              <span ref={tipDotRef} className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: "#34A853" }} />
              <span ref={tipMetaRef} className="truncate">
                0 / 100 · Low
              </span>
            </div>
          </div>
        </div>

        {/* Distance ticks */}
        <div className="relative mt-1 h-3">
          {chart &&
            analysis &&
            chart.ticks.map((k) => (
              <span
                key={k}
                className="absolute -translate-x-1/2 font-mono text-[10px] text-ink-2"
                style={{ left: `${(k / analysis.distanceKm) * 100}%` }}
              >
                {k}
              </span>
            ))}
        </div>
      </div>

      {/* Distance readout */}
      <div className="w-[116px] shrink-0 border-l border-line pl-2 text-right sm:w-[160px] sm:pl-3">
        <div className="overline">Position</div>
        <div className={cn("mt-0.5 whitespace-nowrap font-mono tnum text-ink sm:mt-1 sm:text-xs",
          analysis && analysis.distanceKm >= 1000 ? "text-[10px]" : "text-[11px]",
        )}>
          <span ref={kmRef}>0.0</span> <span className="text-ink-2">/</span>{" "}
          <span className="text-ink-2">{analysis ? analysis.distanceKm.toFixed(1) : "—"} km</span>
        </div>
        {analysis && <span ref={mobileRiskRef} className="block text-[10px] font-medium sm:hidden" />}
      </div>
    </footer>
  );
}
