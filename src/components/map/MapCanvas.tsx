import { Clock, Crosshair, Maximize2 } from "lucide-react";
import { lazy, Suspense } from "react";
import { useShallow } from "zustand/react/shallow";
import { PiP3DPreview } from "@/components/map/PiP3DPreview";
import { hasGoogleKey } from "@/services/routing";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { formatHourClock } from "@/utils/forecastOptimizer";
import { FIT_EVENT, RECENTER_EVENT } from "@/utils/layout";
import { COLOR_BLACKSPOT_BG, COLOR_MODERATE, COLOR_SAFE, COLOR_SEVERE } from "@/utils/physics";

const RouteMap = lazy(() => import("@/components/map/RouteMap").then((m) => ({ default: m.RouteMap })));
const TacticalMap = lazy(() => import("@/components/map/TacticalMap").then((m) => ({ default: m.TacticalMap })));

const mapActionClass =
  "flex min-h-10 items-center gap-1.5 rounded-sm border border-line-strong bg-surface/95 px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent hover:bg-surface-3 disabled:cursor-not-allowed disabled:text-ink-3 sm:min-h-8 sm:px-3.5";

/** Full-bleed route map inside the open stage with PiP 3D preview, legend, and action pills. */
export function MapCanvas() {
  const { analysis, departureHourOffset, setDepartureHourOffset } = useDrishtiStore(
    useShallow((s) => ({
      analysis: s.analysis,
      departureHourOffset: s.departureHourOffset,
      setDepartureHourOffset: s.setDepartureHourOffset,
    })),
  );

  const forecastTs = analysis?.hourlyTimestamps[departureHourOffset];

  return (
    <div data-route-map className="relative h-full w-full bg-canvas [container-type:size]">
      <Suspense
        fallback={
          <div className="flex h-full w-full items-center justify-center text-sm text-ink-2">Loading map…</div>
        }
      >
        {hasGoogleKey ? <RouteMap /> : <TacticalMap />}
      </Suspense>

      {/* Active forecast-offset reminder pill (when previewing a future departure hour from Trip Brief) */}
      {analysis && departureHourOffset > 0 && forecastTs && (
        <div className="pointer-events-auto absolute left-4 top-4 z-10 flex items-center gap-2 rounded-sm border border-line-strong bg-surface/95 px-3 py-1.5 text-xs text-ink shadow-none">
          <Clock size={12} className="text-accent" />
          <span>
            Forecast <strong className="font-mono tnum">+{departureHourOffset}h</strong> · {formatHourClock(forecastTs)}
          </span>
          <button
            type="button"
            onClick={() => setDepartureHourOffset(0)}
            className="ml-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-accent hover:bg-surface-3"
          >
            Reset to now
          </button>
        </div>
      )}

      {/* Leave the bottom strip clear for map attribution. */}
      <div data-map-controls className="pointer-events-none absolute inset-x-3 bottom-10 z-10 flex items-end gap-2 sm:inset-x-4">
        <PiP3DPreview />
        <div className="ml-auto flex flex-col items-end gap-2">
          <div className="pointer-events-auto hidden items-center gap-3 rounded-sm border border-line bg-surface/95 px-3.5 py-1.5 font-mono text-[11px] text-ink-2 @min-[680px]:flex [@container(height<300px)]:hidden">
            <span className="flex items-center gap-1.5">
              <i className="h-1 w-3.5 rounded-full" style={{ background: COLOR_SAFE }} />
              Low
            </span>
            <span className="flex items-center gap-1.5">
              <i className="h-1 w-3.5 rounded-full" style={{ background: COLOR_MODERATE }} />
              Moderate
            </span>
            <span className="flex items-center gap-1.5">
              <i className="h-1 w-3.5 rounded-full" style={{ background: COLOR_SEVERE }} />
              Severe
            </span>
            <span className="flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-full bg-[#9E9E9E]/45" />
              Fog &gt;60
            </span>
            <span className="flex items-center gap-1.5">
              <i
                className="h-2 w-2 rotate-45 border"
                style={{ background: COLOR_BLACKSPOT_BG, borderColor: COLOR_SEVERE }}
              />
              Blackspot
            </span>
          </div>

          <div className="pointer-events-auto flex flex-col gap-1.5 whitespace-nowrap @min-[420px]:flex-row sm:gap-2">
            <button
              type="button"
              disabled={!analysis}
              onClick={() => window.dispatchEvent(new Event(RECENTER_EVENT))}
              className={mapActionClass}
            >
              <Crosshair size={13} /> Recenter
            </button>
            <button
              type="button"
              disabled={!analysis}
              onClick={() => window.dispatchEvent(new Event(FIT_EVENT))}
              className={mapActionClass}
            >
              <Maximize2 size={13} /> Fit route
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
