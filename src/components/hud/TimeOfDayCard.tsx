import { ChevronDown, ChevronUp, Gauge, Moon, Ruler, Sun, Sunrise, Sunset } from "lucide-react";
import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useActiveTelemetry } from "@/hooks/useActiveTelemetry";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { describeAtmosphere, modelAtmosphere } from "@/utils/atmosphere";
import { sightDistanceM } from "@/utils/physics";
import { cn } from "@/utils/cn";
import { formatIST, PHASE_LABEL, sunPosition } from "@/utils/solar";

function sunIcon(elevation: number) {
  if (elevation > 8) return <Sun size={15} className="text-ink-2" />;
  if (elevation > 0) return <Sunrise size={15} className="text-ink-2" />;
  if (elevation > -6) return <Sunset size={15} className="text-ink-2" />;
  return <Moon size={15} className="text-accent" />;
}

/**
 * Live time-of-day + fog physics readout for the 3D cockpit.
 * Everything shown is derived from the simulated forecast hour, the waypoint coordinate and
 * the live Open-Meteo visibility / PM2.5 / humidity at that hour.
 */
export function TimeOfDayCard() {
  const t = useActiveTelemetry(10);
  const { analysis, departureHourOffset } = useDrishtiStore(
    useShallow((s) => ({
      analysis: s.analysis,
      departureHourOffset: s.departureHourOffset,
    })),
  );
  const [expanded, setExpanded] = useState(false);

  const info = useMemo(() => {
    if (!t || !analysis) return null;
    const timeMs = analysis.hourlyTimestamps[departureHourOffset] ?? Date.now();
    const sun = sunPosition(timeMs, { lat: t.lat, lng: t.lng }, t.heading);
    const model = modelAtmosphere({ visibilityM: t.visibility, weatherVisibilityM: t.rawModelVisibilityM, pm2_5: t.pm2_5, humidityPct: t.humidity, temperatureC: t.temperature });
    return { timeMs, sun, model };
  }, [t, analysis, departureHourOffset]);

  if (!info) return null;
  const { timeMs, sun, model } = info;
  const smogPct = Math.round(model.smogFraction * 100);

  return (
    <div className="pointer-events-auto rounded-md border border-line bg-surface shadow-none">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
        aria-expanded={expanded}
      >
        <span className="flex items-center gap-2">
          {sunIcon(sun.elevationDeg)}
          <span className="leading-tight">
            <span className="block font-mono tnum text-xs font-medium text-ink">
              {formatIST(timeMs)} <span className="text-ink-2">IST</span>
              {departureHourOffset > 0 && <span className="ml-1 text-accent">+{departureHourOffset}h</span>}
            </span>
            <span className="block font-mono tnum text-[10px] text-ink-2">
              {PHASE_LABEL[sun.phase]} · sun {sun.elevationDeg.toFixed(0)}° ·{" "}
              {sun.streetlightsOn ? "streetlights on" : "daylight"}
            </span>
          </span>
        </span>
        {expanded ? <ChevronUp size={14} className="text-ink-2" /> : <ChevronDown size={14} className="text-ink-2" />}
      </button>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line px-3 py-1.5 font-mono tnum text-[10px] text-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <i className="h-2 w-2 rounded-full bg-warn" /> smog {smogPct}%
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="h-2 w-2 rounded-full bg-[#9E9E9E]" /> fog {100 - smogPct}%
        </span>
        <span className="font-mono tnum text-ink">MOR {model.morM >= 1000 ? `${(model.morM / 1000).toFixed(1)} km` : `${Math.round(model.morM)} m`}</span>
        <span className="font-mono tnum font-semibold text-[#E6A259]" title="Practical obstacle-recognition distance: max(8 m, 0.35 × MOR − 10 m)">D_sight {Math.round(sightDistanceM(model.morM))} m</span>
      </div>

      {expanded && (
        <div className="border-t border-line px-3 py-2.5 font-mono tnum text-[10px] leading-relaxed text-ink-2">
          <div className="text-ink">{describeAtmosphere(model)}</div>
          <div className="mt-1 text-ink-2">
            β<sub>aerosol</sub> {model.betaAerosol.toFixed(4)} · β<sub>droplet</sub> {model.betaDroplet.toFixed(4)} m⁻¹ · f(RH) ×
            {model.hygroscopicGrowth.toFixed(2)}
          </div>
          <div className="mt-1 text-ink-2">
            Koschmieder β ≈ ln(20)/MOR · HG phase g · patchiness {(model.patchiness * 100).toFixed(0)}%
          </div>
        </div>
      )}
    </div>
  );
}

/** Compact key telemetry shown only in fullscreen (the sidebar is outside the fullscreen element). */
export function FullscreenTelemetryStrip() {
  const t = useActiveTelemetry(10);
  const isFullscreen = useDrishtiStore((s) => s.isFullscreen);
  if (!isFullscreen || !t) return null;
  return (
    <div className="pointer-events-none absolute left-4 top-16 z-20 flex items-center gap-3 rounded-md border border-line bg-surface px-3 py-2 text-xs shadow-none">
      <span className="inline-flex items-center gap-1.5 text-ink-2">
        <Gauge size={13} className="text-accent" />
        <span className="font-mono tnum font-semibold text-ink">{Math.floor(t.safeSpeed)}</span> km/h
      </span>
      <span className="h-4 w-px bg-line" />
      <span className="inline-flex items-center gap-1.5 text-ink-2">
        <Ruler size={13} className="text-accent" />
        <span className="font-mono tnum font-semibold text-ink">{Math.round(t.safeHeadway)}</span> m
      </span>
      <span className="h-4 w-px bg-line" />
      <span className="text-ink-2">
        MOR <span className="font-mono tnum font-semibold text-ink">{Math.round(t.visibility)}</span> m
      </span>
      <span className={cn("h-4 w-px bg-line")} />
      <span className="text-ink-2">
        D_sight <span className="font-mono tnum font-semibold text-ink">{Math.round(sightDistanceM(t.visibility))}</span> m
      </span>
      <span className={cn("h-4 w-px bg-line")} />
      <span className="text-ink-2">
        PM2.5 <span className="font-mono tnum font-semibold text-ink">{t.pm2_5.toFixed(0)}</span>
      </span>
    </div>
  );
}
