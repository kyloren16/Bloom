import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Eye,
  Gauge,
  Loader2,
  Route,
  Ruler,
  TriangleAlert,
  Wind,
  X,
} from "lucide-react";
import { useMemo, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import type { DangerBreakdown, PipelineStage, RoadSource, Severity } from "@/types";
import { CarLoader3D } from "@/components/hud/CarLoader3D";
import { CountUp } from "@/components/hud/CountUp";
import { useActiveTelemetry } from "@/hooks/useActiveTelemetry";
import { ROUTE_PRESETS } from "@/services/geocode";
import { selectIsLoading, useDrishtiStore } from "@/store/useDrishtiStore";
import { cn } from "@/utils/cn";
import { buildRouteSnapshot, formatHourClock } from "@/utils/forecastOptimizer";
import { dangerColor, severityBadge, sightDistanceM, VEHICLE_SPECS } from "@/utils/physics";
import { formatDuration, titleCase } from "@/utils/telemetry";

const STAGES: Array<{ id: PipelineStage; label: string }> = [
  { id: "routing", label: "Route · Google Routes / OSRM steps" },
  { id: "sampling", label: "Polyline decode · 5 km sampling" },
  { id: "atmosphere", label: "Open-Meteo 24h weather · PM2.5 batch" },
  { id: "road", label: "Overpass OSM road geometry (120 m)" },
  { id: "physics", label: "Stopping-distance physics" },
];
const STAGE_ORDER: PipelineStage[] = ["routing", "sampling", "atmosphere", "road", "physics", "done"];

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("hud-card rounded-sm border border-line bg-surface-2 p-3.5", className)}>
      {children}
    </div>
  );
}

function DangerBadge({ score, severity }: { score: number; severity: Severity }) {
  const b = severityBadge(severity);
  return (
    <span
      className="shrink-0 whitespace-nowrap rounded-md border px-2 py-1 text-xs font-medium"
      style={{ color: b.fg, background: b.bg, borderColor: b.border }}
    >
      <span className="font-mono tnum">{Math.round(score)}</span> / 100 · {b.label}
    </span>
  );
}

function SourceTag({ source }: { source: RoadSource }) {
  if (source === "osm") {
    return (
      <span className="whitespace-nowrap rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-2">
        OSM live
      </span>
    );
  }
  if (source === "interpolated") {
    return (
      <span className="whitespace-nowrap rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-2">
        OSM neighbour
      </span>
    );
  }
  return (
    <span
      className="whitespace-nowrap rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] font-normal text-ink-2"
      title="Overpass returned no direct tag within 120 m — lanes, divider, and width inferred from route highway class."
    >
      Class est.
    </span>
  );
}

function PipelineSkeleton({ stage, message }: { stage: PipelineStage; message: string }) {
  const idx = STAGE_ORDER.indexOf(stage);
  return (
    <div className="space-y-3">
      <Card>
        <div className="overline">Live pipeline</div>
        <ul className="mt-2.5 space-y-2">
          {STAGES.map((s) => {
            const sIdx = STAGE_ORDER.indexOf(s.id);
            const state = sIdx < idx ? "done" : sIdx === idx ? "active" : "pending";
            return (
              <li key={s.id} className="flex items-center gap-2 text-xs">
                {state === "done" ? (
                  <Check size={13} className="text-ink-2" />
                ) : state === "active" ? (
                  <Loader2 size={13} className="animate-spin text-[#E6A259]" />
                ) : (
                  <span className="h-3 w-3 rounded-full border border-line" />
                )}
                <span
                  className={cn(
                    state === "pending" ? "text-ink-2" : state === "active" ? "text-ink" : "text-ink-2",
                  )}
                >
                  {s.label}
                </span>
              </li>
            );
          })}
        </ul>
        <div className="mt-2.5 truncate text-[11px] text-ink-2">{message}</div>
      </Card>
      <CarLoader3D />
    </div>
  );
}

function PresetList({ align = "center" }: { align?: "center" | "start" }) {
  const setRoute = useDrishtiStore((s) => s.setRoute);
  return (
    <div className={cn("mt-3 flex flex-wrap gap-2", align === "center" ? "justify-center" : "justify-start")}>
      {ROUTE_PRESETS.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => {
            setRoute(p.origin, p.destination, p.via);
            void useDrishtiStore.getState().analyze();
          }}
          className="whitespace-nowrap rounded-full border border-line bg-surface-2 px-3 py-1.5 text-xs text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink"
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

export function TelemetrySidebar() {
  const t = useActiveTelemetry(20);
  const {
    analysis,
    stage,
    stageMessage,
    error,
    departureHourOffset,
    vehicleClass,
    jumpToWorst,
    dismissError,
    mobileSidebarOpen,
    setMobileSidebarOpen,
  } = useDrishtiStore(
    useShallow((s) => ({
      analysis: s.analysis,
      stage: s.stage,
      stageMessage: s.stageMessage,
      error: s.error,
      departureHourOffset: s.departureHourOffset,
      vehicleClass: s.vehicleClass,
      jumpToWorst: s.jumpToWorst,
      dismissError: s.dismissError,
      mobileSidebarOpen: s.mobileSidebarOpen,
      setMobileSidebarOpen: s.setMobileSidebarOpen,
    })),
  );
  const loading = useDrishtiStore(selectIsLoading);
  const scope = useRef<HTMLElement>(null);

  const snapshot = useMemo(
    () => (analysis ? buildRouteSnapshot(analysis, departureHourOffset, vehicleClass) : null),
    [analysis, departureHourOffset, vehicleClass],
  );

  useGSAP(
    () => {
      if (!analysis || loading) return;
      gsap.fromTo(
        ".hud-card",
        { x: -24, opacity: 0 },
        { x: 0, opacity: 1, duration: 0.52, stagger: 0.05, ease: "power3.out", overwrite: true },
      );
    },
    { scope, dependencies: [analysis?.id, loading] },
  );

  const safeDurationSec = snapshot?.safeDurationSec ?? analysis?.safeDurationSec ?? 0;
  const bufferMin = snapshot?.bufferMin ?? 0;
  const worstIdx = snapshot?.worstIndex ?? analysis?.worstIndex ?? 0;
  const worstKm = analysis?.waypoints[worstIdx]?.distanceKm ?? 0;
  const forecastTs = analysis?.hourlyTimestamps[departureHourOffset];

  const riskRows: Array<{ key: keyof DangerBreakdown; label: string; weight: string }> = [
    { key: "atmosphere", label: "Visibility / PM2.5", weight: "45%" },
    { key: "geometry", label: "Width / divider", weight: "22%" },
    { key: "surface", label: "Surface / smoothness", weight: "18%" },
    { key: "blackspot", label: "Blackspot proximity", weight: "15%" },
  ];

  return (
    <>
      {mobileSidebarOpen && (
        <div
          aria-hidden="true"
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[1px] lg:hidden"
        />
      )}
      <aside
        ref={scope}
        id="telemetry-panel"
        data-workspace-sidebar
        className={cn(
          "architectural-grid flex flex-col overflow-hidden rounded-sm border border-line bg-surface shadow-none transition-transform duration-200",
          "fixed inset-y-2 left-2 z-50 w-[min(92vw,380px)]",
          mobileSidebarOpen
            ? "pointer-events-auto translate-x-0"
            : "pointer-events-none -translate-x-[calc(100%+16px)]",
          "lg:pointer-events-auto lg:absolute lg:bottom-4 lg:left-4 lg:top-[80px] lg:z-20 lg:w-[380px] lg:translate-x-0",
        )}
      >
        {/* Route summary header */}
        <div className="border-b border-line px-4 py-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="overline">Active waypoint telemetry</div>
            <div className="flex items-center gap-1.5">
              {analysis && departureHourOffset > 0 && forecastTs && (
                <span className="inline-flex items-center gap-1 rounded-sm border border-[#75532B] bg-[#1B140C] px-1.5 py-0.5 font-mono tnum text-[10px] font-medium text-[#E6A259]">
                  <Clock size={10} />+{departureHourOffset}h · {formatHourClock(forecastTs)}
                </span>
              )}
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                aria-label="Close telemetry panel"
                className="flex h-8 w-8 items-center justify-center rounded-sm border border-line bg-surface-2 text-ink-2 hover:text-ink lg:hidden"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        {analysis ? (
          <>
            <div className="mt-1.5 line-clamp-2 text-sm font-medium leading-snug text-ink">
              {analysis.originLabel} <span className="text-ink-2">→</span> {analysis.destinationLabel}
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="min-w-0 truncate text-xs text-ink-2">
                <span className="font-mono tnum">{analysis.distanceKm.toFixed(1)}</span> km ·{" "}
                {analysis.waypoints.length} pts · {analysis.provider === "google" ? "Google" : "OSRM"}
              </div>
              {t && <DangerBadge score={t.dangerScore} severity={t.severity} />}
            </div>
          </>
        ) : (
          <div className="mt-1.5 text-sm text-ink-2">No route analyzed</div>
        )}
      </div>

      <div className="hud-scroll flex-1 space-y-3 overflow-y-auto p-3.5">
        {error && (
          <div className="rounded-sm border border-line-strong bg-surface-2 p-3 text-xs text-ink">
            <div className="flex items-start gap-2">
              <TriangleAlert size={15} className="mt-0.5 shrink-0 text-ink-2" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-ink">Pipeline error</div>
                <div className="mt-0.5 break-words text-ink-2">{error}</div>
                <div className="mt-1 text-[11px] text-ink-2">
                  No mock telemetry is substituted. Retry, pick a preset corridor, or check network / API quotas.
                </div>
                <PresetList align="start" />
              </div>
              <button type="button" onClick={dismissError} className="text-ink-2 hover:text-ink" aria-label="Dismiss">
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {loading && <PipelineSkeleton stage={stage} message={stageMessage} />}

        {!loading && !analysis && !error && (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <Route size={24} className="text-ink-2" />
            <div className="text-sm font-medium text-ink">Awaiting route</div>
            <p className="text-xs leading-relaxed text-ink-2">
              Enter an origin and destination, or pick a preset corridor. Every value is fetched live from Google
              Routes, Open-Meteo, CAMS air quality, and OpenStreetMap.
            </p>
            <PresetList />
          </div>
        )}

        {!loading && analysis && t && (
          <>
            {/* 2-Column Physics KPIs */}
            <div className="grid grid-cols-2 gap-3">
              <Card>
                <div className="flex items-center gap-1.5 text-ink-2">
                  <Gauge size={14} />
                  <span className="text-xs">Estimated speed ceiling</span>
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="text-[28px] font-semibold leading-none text-ink">{Math.floor(t.safeSpeed)}</span>
                  <span className="text-xs text-ink-2">km/h</span>
                </div>
                <div className="mt-2 text-[11px] text-ink-2">
                  Posted <span className="font-mono tnum">{t.postedSpeed.toFixed(0)}</span> · μ{" "}
                  <span className="font-mono tnum">{t.mu.toFixed(2)}</span>
                  {vehicleClass !== "hatchback" && ` · ${VEHICLE_SPECS[vehicleClass].shortLabel}`}
                </div>
              </Card>
              <Card>
                <div className="flex items-center gap-1.5 text-ink-2">
                  <Ruler size={14} />
                  <span className="text-xs">Following distance</span>
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <CountUp value={t.safeHeadway} className="text-[28px] font-semibold leading-none text-ink" />
                  <span className="text-xs text-ink-2">m</span>
                </div>
                <div className="mt-2 text-[11px] text-ink-2">
                  3 s rule · stops in <span className="font-mono tnum">{t.stop100.toFixed(0)}</span> m at 100
                </div>
              </Card>
            </div>

            {/* ETA Comparison */}
            <Card>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                <div>
                  <div className="text-xs text-ink-2">Normal ETA</div>
                  <div className="mt-0.5 font-mono tnum text-base text-ink">
                    {formatDuration(analysis.baselineDurationSec)}
                  </div>
                </div>
                <ArrowRight size={14} className="text-ink-2" />
                <div>
                  <div className="text-xs text-ink-2">Fog-safe ETA</div>
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className="font-mono tnum text-base text-ink">{formatDuration(safeDurationSec)}</span>
                    <span
                      className="rounded px-1.5 py-0.5 font-mono tnum text-[11px] font-medium"
                      style={{ color: "#F5A623", background: "#2A2112" }}
                    >
                      +{bufferMin}m
                    </span>
                  </div>
                </div>
              </div>
            </Card>

            {/* Environmental & Road Conditions (4-row list) */}
            <Card className="!p-0">
              <div className="px-3.5 pt-3.5">
                <div className="overline">Environmental &amp; road conditions</div>
              </div>
              <ul className="mt-1 divide-y divide-line">
                <ConditionRow
                  icon={<Eye size={16} />}
                  label="MOR visibility"
                  value={
                    <>
                      <span className="font-mono tnum">{Math.round(t.visibility).toLocaleString("en-IN")}</span> m
                    </>
                  }
                  sub={`D_sight ${Math.round(sightDistanceM(t.visibility))} m · Humidity ${t.humidity.toFixed(0)}% · ${t.temperature.toFixed(0)}°C · precipitation ${t.precipitation.toFixed(1)} mm`}
                  accent={dangerColor((1 - Math.min(1, t.visibility / 5000)) * 100)}
                />
                <ConditionRow
                  icon={<Wind size={16} />}
                  label="PM2.5 smog"
                  value={
                    <>
                      <span className="font-mono tnum">{t.pm2_5.toFixed(1)}</span> µg/m³
                    </>
                  }
                  sub={`PM10 ${t.pm10.toFixed(1)} µg/m³ · US AQI ${t.usAqi.toFixed(0)}${t.pm25Source?.includes("inferred") ? " · PM2.5 AQI-derived" : ""}`}
                  accent={dangerColor(Math.min(100, (t.pm2_5 / 400) * 100))}
                />
                <ConditionRow
                  icon={<Route size={16} />}
                  label="Road geometry"
                  value={
                    <>
                      <span className="font-mono tnum">{t.road.totalLanes}</span> lanes ·{" "}
                      <span className="font-mono tnum">{t.road.width.toFixed(1)}</span> m
                    </>
                  }
                  sub={
                    t.road.source === "inferred"
                      ? `Estimated from highway class (${titleCase(t.road.highwayType)} · ${t.road.divided ? "Divided" : "Undivided"})`
                      : `${titleCase(t.road.surface)} · ${titleCase(t.road.smoothness)} · ${t.road.divided ? "Divided" : "Undivided"}${t.road.ref ? ` · ${t.road.ref}` : ""}`
                  }
                  trailing={<SourceTag source={t.road.source} />}
                />
                <ConditionRow
                  icon={<TriangleAlert size={16} />}
                  label="MoRTH blackspot"
                  value={
                    t.blackspot ? (
                      <>
                        <span className="font-mono tnum">{t.blackspot.distanceKm.toFixed(1)}</span> km
                      </>
                    ) : (
                      "None nearby"
                    )
                  }
                  sub={
                    t.blackspot
                      ? `${t.blackspot.spot.name} · ${t.blackspot.spot.nh} · ${t.blackspot.spot.fatalities} fatalities`
                      : "No indexed blackspot within 10 km"
                  }
                  accent={t.blackspot ? (t.blackspot.distanceKm <= 2 ? "#E5484D" : "#F5A623") : undefined}
                  trailing={
                    t.blackspot && t.blackspot.distanceKm <= 2 ? (
                      <span
                        className="whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium"
                        style={{ color: "#F28B82", background: "#2B1416" }}
                      >
                        Blackspot
                      </span>
                    ) : undefined
                  }
                />
              </ul>
            </Card>

            {/* Risk factors */}
            <Card>
              <div className="overline mb-2.5">Risk factors</div>
              <div className="space-y-2">
                {riskRows.map((r) => {
                  const pct = Math.round(t.breakdown[r.key] * 100);
                  return (
                    <div key={r.key} title={`Model weight: ${r.weight}`}>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-ink-2">{r.label}</span>
                        <span className="font-mono tnum text-ink-2">{pct}%</span>
                      </div>
                      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-surface-3">
                        <div
                          className="h-full rounded-full transition-[width] duration-500 ease-out"
                          style={{ width: `${pct}%`, background: dangerColor(pct) }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </>
        )}
      </div>

      {analysis && !loading && (
        <div className="border-t border-line p-3.5">
          <button
            type="button"
            onClick={jumpToWorst}
            className="cad-hatch flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-line-strong bg-surface-2 text-xs font-medium text-ink transition-colors hover:border-accent hover:bg-surface-3"
          >
            <AlertTriangle size={14} className="text-[#E6A259]" />
            Jump to worst segment
            <span className="font-mono tnum text-xs text-ink-2">km {worstKm.toFixed(0)}</span>
          </button>
        </div>
      )}
      </aside>
    </>
  );
}

function ConditionRow({
  icon,
  label,
  value,
  sub,
  accent,
  trailing,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  sub: string;
  accent?: string;
  trailing?: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 px-3.5 py-2.5">
      <span className="mt-0.5 shrink-0" style={{ color: accent ?? "#B4B4B4" }}>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-ink-2">{label}</span>
          <span className="flex items-center gap-2">
            <span className="whitespace-nowrap text-sm text-ink">{value}</span>
            {trailing}
          </span>
        </div>
        <div className="mt-0.5 truncate font-mono tnum text-[11px] text-ink-2" title={sub}>
          {sub}
        </div>
      </div>
    </li>
  );
}
