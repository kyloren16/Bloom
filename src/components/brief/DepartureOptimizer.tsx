import { CalendarClock, CheckCircle2, ChevronDown, Clock, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import type { DepartureAnalysis } from "@/utils/forecastOptimizer";
import type { HourlyForecastPoint } from "@/types";
import { cn } from "@/utils/cn";
import { dangerColor } from "@/utils/physics";
import { formatDuration } from "@/utils/telemetry";

interface Props {
  curve: DepartureAnalysis;
  selectedOffset: number;
  onSelectOffset: (offset: number) => void;
  baselineDurationSec: number;
}

/**
 * 24-Hour Departure Time Optimizer driven by live Open-Meteo Weather & CAMS hourly forecasts.
 * Dragging the slider or clicking any hourly bar updates the entire app's route danger, ETA, and 3D fog.
 */
export function DepartureOptimizer({ curve, selectedOffset, onSelectOffset, baselineDurationSec }: Props) {
  const [chartMetric, setChartMetric] = useState<"mean" | "peak">("mean");
  const active = curve.hours[selectedOffset] ?? curve.now;
  const maxOffset = Math.max(0, curve.hours.length - 1);
  const isNowOptimal = curve.optimal.offset === 0 || (curve.dangerDrop < 2 && curve.timeSavedMin < 2);
  const isSelectedOptimal = selectedOffset === curve.optimal.offset;

  const tickOffsets = useMemo(() => {
    const list: number[] = [];
    for (let i = 0; i <= maxOffset; i += 4) list.push(i);
    if (list[list.length - 1] !== maxOffset) list.push(maxOffset);
    return list;
  }, [maxOffset]);

  return (
    <section className="rounded-md border border-line bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="overline">24-hour departure optimizer · Open-Meteo hourly</div>
          <h2 className="mt-1 text-base font-semibold text-ink">Find the clearest window to drive</h2>
        </div>
        <div className="flex items-center gap-2 rounded-sm border border-line bg-surface-2 px-3 py-1.5 text-xs">
          <Clock size={13} className="text-accent" />
          <span className="text-ink-2">Selected:</span>
          <span className="font-mono tnum font-medium text-ink">
            {selectedOffset === 0 ? active.clockLabel : `+${selectedOffset}h · ${active.clockLabel}`}
          </span>
        </div>
      </div>

      {/* Optimal Departure Window banner */}
      <div
        className={cn(
          "mt-4 flex flex-wrap items-center justify-between gap-3 rounded-sm border px-4 py-3",
          isNowOptimal ? "border-safe/40 bg-[#12261A]" : "border-[#75532B] bg-[#1B140C]",
        )}
      >
        <div className="flex items-start gap-2.5">
          {isNowOptimal ? (
            <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-safe" />
          ) : (
            <Sparkles size={17} className="mt-0.5 shrink-0 text-accent" />
          )}
          <div className="text-xs leading-relaxed">
            <div className="font-semibold text-ink">Optimal departure window</div>
            {isNowOptimal ? (
              <div className="text-ink-2">
                Leaving <strong className="text-ink">now</strong> is already among the safest windows over the next 24
                hours (peak danger{" "}
                <strong className="font-mono tnum text-ink">{curve.now.worstDanger}</strong> / 100).
              </div>
            ) : (
              <div className="text-ink-2">
                Leaving at <strong className="font-mono tnum text-ink">{curve.optimal.clockLabel}</strong>{" "}
                <span className="font-mono tnum">(+{curve.optimal.offset}h)</span>
                reduces peak route Danger Score from{" "}
                <strong className="font-mono tnum text-ink">{curve.now.worstDanger}</strong> to{" "}
                <strong className="font-mono tnum" style={{ color: dangerColor(curve.optimal.worstDanger) }}>
                  {curve.optimal.worstDanger}
                </strong>
                {curve.timeSavedMin > 0 ? (
                  <>
                    {" "}
                    and saves{" "}
                    <strong className="font-mono tnum text-ink">
                      {curve.timeSavedMin} min{curve.timeSavedMin === 1 ? "" : "s"}
                    </strong>
                  </>
                ) : (
                  ""
                )}
                .
              </div>
            )}
          </div>
        </div>

        {!isSelectedOptimal && (
          <button
            type="button"
            onClick={() => onSelectOffset(curve.optimal.offset)}
            className="cad-hatch shrink-0 rounded-sm border border-[#9E8F76] bg-[#191612] px-3.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent hover:bg-surface-3"
          >
            Apply optimal time
          </button>
        )}
        {isSelectedOptimal && selectedOffset > 0 && (
          <button
            type="button"
            onClick={() => onSelectOffset(0)}
            className="shrink-0 rounded-sm border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-3"
          >
            Compare with now
          </button>
        )}
      </div>

      <DepartureComparison now={curve.now} optimal={curve.optimal} />

      {/* Clickable 24-hour risk bar chart */}
      <div className="mt-5 rounded-sm border border-line bg-surface-2 p-3.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-2">
          <span>
            {chartMetric === "mean"
              ? "Hourly mean route danger score (0–100)"
              : "Hourly peak segment danger score (0–100)"}
          </span>
          <div className="flex items-center gap-3">
            <div className="inline-flex rounded-sm border border-line bg-surface p-0.5 text-[10px] font-medium">
              <button
                type="button"
                onClick={() => setChartMetric("mean")}
                className={cn(
                  "rounded-[2px] px-2 py-0.5 transition-colors",
                  chartMetric === "mean" ? "bg-surface-3 text-ink" : "text-ink-2 hover:text-ink",
                )}
              >
                Mean
              </button>
              <button
                type="button"
                onClick={() => setChartMetric("peak")}
                className={cn(
                  "rounded-[2px] px-2 py-0.5 transition-colors",
                  chartMetric === "peak" ? "bg-surface-3 text-ink" : "text-ink-2 hover:text-ink",
                )}
              >
                Peak
              </button>
            </div>
            <span className="flex items-center gap-3 font-mono tnum text-[10px]">
              <span className="inline-flex items-center gap-1">
                <i className="h-2 w-2 rounded-full bg-safe" /> Optimal (+{curve.optimal.offset}h)
              </span>
              <span className="inline-flex items-center gap-1">
                <i className="h-2 w-2 rounded-full bg-accent" /> Selected (+{selectedOffset}h)
              </span>
            </span>
          </div>
        </div>

        <div className="relative flex h-[112px] items-end gap-1 pt-5">
          {/* horizontal guide lines */}
          {[25, 50, 75].map((pct) => (
            <div
              key={pct}
              className="pointer-events-none absolute inset-x-0 border-t border-line/60"
              style={{ bottom: `${pct}%` }}
            />
          ))}

          {curve.hours.map((h) => {
            const isSel = h.offset === selectedOffset;
            const isOpt = h.offset === curve.optimal.offset;
            const score = chartMetric === "mean" ? h.meanDanger : h.worstDanger;
            const barH = Math.max(6, Math.round((score / 100) * 86));
            const color = dangerColor(score);
            return (
              <button
                key={h.offset}
                type="button"
                onClick={() => onSelectOffset(h.offset)}
                title={`${h.clockLabel} · Peak danger ${h.worstDanger} · Mean ${h.meanDanger} · Min vis ${Math.round(h.minVisibility)} m · PM2.5 ${h.meanPm25.toFixed(0)} µg/m³`}
                className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end outline-none"
              >
                {isOpt && (
                  <span
                    className="mb-1 h-1.5 w-1.5 rounded-full bg-safe"
                    title="Optimal departure hour"
                  />
                )}
                <span
                  className={cn(
                    "w-full rounded-t-[3px] transition-all",
                    isSel ? "opacity-100 ring-2 ring-accent ring-offset-1 ring-offset-surface-2" : "opacity-75 group-hover:opacity-100",
                  )}
                  style={{ height: `${barH}px`, background: color }}
                />
              </button>
            );
          })}
        </div>

        {/* Hour tick labels */}
        <div className="relative mt-2 h-4">
          {tickOffsets.map((off) => {
            const pt = curve.hours[off];
            if (!pt) return null;
            const pct = maxOffset > 0 ? (off / maxOffset) * 100 : 0;
            return (
              <span
                key={off}
                className={cn(
                  "absolute font-mono tnum text-[10px] text-ink-2",
                  off === 0 ? "translate-x-0" : off === maxOffset ? "-translate-x-full" : "-translate-x-1/2",
                )}
                style={{ left: `${pct}%` }}
              >
                {pt.shortHour}
              </span>
            );
          })}
        </div>

        {/* Interactive departure time slider */}
        <div className="mt-3 flex items-center gap-3">
          <CalendarClock size={14} className="shrink-0 text-ink-2" />
          <input
            type="range"
            min={0}
            max={maxOffset}
            step={1}
            value={selectedOffset}
            onChange={(e) => onSelectOffset(Number(e.target.value))}
            aria-label="Departure time offset in hours"
            className="drishti-range flex-1"
          />
          <span className="w-[46px] shrink-0 text-right font-mono tnum text-xs text-ink-2">
            {selectedOffset === 0 ? "Now" : `+${selectedOffset}h`}
          </span>
        </div>
      </div>

      {/* Selected hour comparison strip */}
      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <StatCell
          label="Peak danger"
          value={`${active.worstDanger} / 100`}
          sub={`Avg ${active.meanDanger} across route`}
          color={dangerColor(active.worstDanger)}
        />
        <StatCell
          label="Min visibility"
          value={active.minVisibility >= 1000 ? `${(active.minVisibility / 1000).toFixed(1)} km` : `${Math.round(active.minVisibility)} m`}
          sub={`Humidity up to ${Math.round(active.maxHumidity)}%`}
        />
        <StatCell
          label="Mean PM2.5"
          value={`${active.meanPm25.toFixed(0)} µg/m³`}
          sub="CAMS hourly forecast"
        />
        <StatCell
          label="Fog-safe ETA"
          value={formatDuration(active.safeDurationSec)}
          sub={`+${active.bufferMin}m vs ${formatDuration(baselineDurationSec)}`}
          color={active.bufferMin > 15 ? "#F5A623" : undefined}
        />
      </div>
    </section>
  );
}

function DepartureComparison({ now, optimal }: { now: HourlyForecastPoint; optimal: HourlyForecastPoint }) {
  const visibility = (hour: HourlyForecastPoint) => hour.minVisibility >= 1000
    ? `${(hour.minVisibility / 1000).toFixed(1)} km`
    : `${Math.round(hour.minVisibility)} m`;
  const segment = (hour: HourlyForecastPoint) => hour.worstSegment
    ? `${hour.worstSegment.name || "Route"} · km ${Math.round(hour.worstSegment.distanceKm)}`
    : "—";
  const rows = [
    { label: "Peak danger", value: (hour: HourlyForecastPoint) => `${hour.worstDanger} / 100` },
    { label: "Minimum visibility", value: visibility },
    { label: "Estimated drive", value: (hour: HourlyForecastPoint) => formatDuration(hour.safeDurationSec) },
    { label: "Highest-risk segment", value: segment },
  ];
  return (
    <details className="group mt-3 rounded-sm border border-line bg-surface-2 px-3 py-2.5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-ink focus-visible:outline focus-visible:outline-accent">
        Compare now with the best forecast window <ChevronDown size={13} aria-hidden="true" className="shrink-0 text-ink-2 group-open:rotate-180" />
      </summary>
      <table className="mt-2 w-full table-fixed text-left text-[11px] leading-snug sm:text-xs">
        <thead>
          <tr className="border-b border-line text-ink-2">
            <th scope="col" className="w-1/3 py-2 font-normal">Forecast</th>
            <th scope="col" className="px-1 py-2 font-medium text-ink">Leave now</th>
            <th scope="col" className="px-1 py-2 font-medium text-ink">{optimal.offset ? `${optimal.clockLabel} IST (+${optimal.offset}h)` : "Now is the best window"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, value }) => (
            <tr key={label} className="border-b border-line/60 last:border-0">
              <th scope="row" className="py-2 pr-1 font-normal text-ink-2">{label}</th>
              <td className="break-words px-1 py-2 font-mono tnum text-ink">{value(now)}</td>
              <td className="break-words px-1 py-2 font-mono tnum text-ink">{value(optimal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function StatCell({
  label,
  value,
  sub,
  color,
}: {
  label: string;
  value: string;
  sub: string;
  color?: string;
}) {
  return (
    <div className="rounded-sm border border-line bg-surface-2 p-3">
      <div className="text-[11px] text-ink-2">{label}</div>
      <div className="mt-1 font-mono tnum text-sm font-semibold" style={{ color: color ?? "#F4EFE4" }}>
        {value}
      </div>
      <div className="mt-0.5 truncate font-mono tnum text-[10px] text-ink-2">{sub}</div>
    </div>
  );
}
