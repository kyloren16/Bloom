import { AlertTriangle, CheckCircle2, ClipboardCheck, Info, ShieldAlert } from "lucide-react";
import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import type { ChecklistItem } from "@/types";
import { DangerZoneCards } from "@/components/brief/DangerZoneCards";
import { DepartureOptimizer } from "@/components/brief/DepartureOptimizer";
import { selectIsLoading, useDrishtiStore } from "@/store/useDrishtiStore";
import {
  buildDriverChecklist,
  buildRouteSnapshot,
  computeDepartureCurve,
  extractTopDangerZones,
} from "@/utils/forecastOptimizer";
import { VEHICLE_SPECS } from "@/utils/physics";

function checklistIcon(level: ChecklistItem["level"]) {
  switch (level) {
    case "danger":
      return <ShieldAlert size={16} className="mt-0.5 shrink-0 text-danger" />;
    case "warn":
      return <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" />;
    case "safe":
      return <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-safe" />;
    default:
      return <Info size={16} className="mt-0.5 shrink-0 text-ink-2" />;
  }
}

/** Stage 3 — Pre-Drive Safety Brief & 24-Hour Departure Optimizer tab. */
export function TripBriefView() {
  const {
    analysis,
    departureHourOffset,
    vehicleClass,
    setDepartureHourOffset,
    previewWaypointIn3D,
    setHeadlightMode,
    setDefoggerOn,
    setActiveTab,
  } = useDrishtiStore(
    useShallow((s) => ({
      analysis: s.analysis,
      departureHourOffset: s.departureHourOffset,
      vehicleClass: s.vehicleClass,
      setDepartureHourOffset: s.setDepartureHourOffset,
      previewWaypointIn3D: s.previewWaypointIn3D,
      setHeadlightMode: s.setHeadlightMode,
      setDefoggerOn: s.setDefoggerOn,
      setActiveTab: s.setActiveTab,
    })),
  );
  const loading = useDrishtiStore(selectIsLoading);

  const curve = useMemo(
    () => (analysis ? computeDepartureCurve(analysis, vehicleClass) : null),
    [analysis, vehicleClass],
  );
  const snapshot = useMemo(
    () => (analysis ? buildRouteSnapshot(analysis, departureHourOffset, vehicleClass) : null),
    [analysis, departureHourOffset, vehicleClass],
  );
  const zones = useMemo(
    () => (snapshot ? extractTopDangerZones(snapshot, 3, 15) : []),
    [snapshot],
  );
  const checklist = useMemo(
    () => (snapshot ? buildDriverChecklist(snapshot, vehicleClass) : []),
    [snapshot, vehicleClass],
  );

  if (loading) {
    return (
      <div className="architectural-grid hud-scroll relative h-full w-full overflow-y-auto bg-canvas px-6 pb-8 pt-[76px]">
        <div className="mx-auto max-w-[1040px] space-y-5">
          <div className="skeleton h-[290px] !rounded-md" />
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <div className="skeleton h-[230px] !rounded-md" />
            <div className="skeleton h-[230px] !rounded-md" />
            <div className="skeleton h-[230px] !rounded-md" />
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="skeleton h-[108px] !rounded-md" />
            <div className="skeleton h-[108px] !rounded-md" />
          </div>
        </div>
      </div>
    );
  }

  if (!analysis || !curve || !snapshot) {
    return (
      <div className="architectural-grid relative flex h-full w-full flex-col items-center justify-center gap-2 bg-canvas px-6 pt-16 text-center">
        <ClipboardCheck size={28} className="text-ink-2" />
        <div className="text-sm font-medium text-ink">No trip brief yet</div>
        <p className="max-w-sm text-xs leading-relaxed text-ink-2">
          Analyze a North India corridor to generate a 24-hour Open-Meteo departure optimizer, top 3 danger zones, and
          tailored driver setup checklist.
        </p>
      </div>
    );
  }

  return (
    <div className="architectural-grid relative h-full w-full bg-canvas">
      {/* Solid top band so scrolled cards tuck cleanly behind the floating ViewSwitcher pill */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[68px] border-b border-line/60 bg-canvas" />
      <div className="hud-scroll h-full w-full overflow-y-auto px-6 pb-16 pt-[82px]">
        <div className="mx-auto max-w-[1060px] space-y-6">
        {/* Route brief intro bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <div>
            <div className="overline">Pre-drive safety brief</div>
            <h1 className="mt-1 text-lg font-semibold text-ink">
              {analysis.originLabel} <span className="text-ink-2">→</span> {analysis.destinationLabel}
            </h1>
          </div>
          <div className="flex items-center gap-2 text-xs text-ink-2">
            <span className="rounded-full border border-line bg-surface px-3 py-1 font-mono tnum">
              {analysis.distanceKm.toFixed(1)} km
            </span>
            <span className="rounded-full border border-line bg-surface px-3 py-1">
              {VEHICLE_SPECS[vehicleClass].label}
            </span>
          </div>
        </div>

        {/* 1. 24-Hour Departure Time Optimizer */}
        <DepartureOptimizer
          curve={curve}
          selectedOffset={departureHourOffset}
          onSelectOffset={setDepartureHourOffset}
          baselineDurationSec={analysis.baselineDurationSec}
        />

        {/* 2. Top 3 Danger Zones Along Route */}
        <DangerZoneCards zones={zones} onPreview3D={previewWaypointIn3D} />

        {/* 3. Dynamic Driver Setup Checklist */}
        <section>
          <div className="mb-3">
            <div className="overline">Dynamic driver setup checklist</div>
            <h2 className="mt-1 text-base font-semibold text-ink">
              Auto-generated advisories for worst segment (km{" "}
              <span className="font-mono tnum">
                {analysis.waypoints[snapshot.worstIndex]?.distanceKm.toFixed(0) ?? "0"}
              </span>
              )
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {checklist.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-md border border-line bg-surface p-4"
              >
                <div className="flex items-start gap-3">
                  {checklistIcon(item.level)}
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-medium text-ink-2">{item.title}</div>
                    <div className="mt-0.5 text-sm font-semibold text-ink">{item.recommendation}</div>
                    <p className="mt-1 text-xs leading-relaxed text-ink-2">{item.detail}</p>
                  </div>
                </div>
                {item.actionLabel && (
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        if (item.applyHeadlight) setHeadlightMode(item.applyHeadlight);
                        if (item.applyDefogger) setDefoggerOn(true);
                        previewWaypointIn3D(snapshot.worstIndex);
                        setActiveTab("cockpit");
                      }}
                      className="rounded-sm border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium text-accent transition-colors hover:bg-surface-3"
                    >
                      {item.actionLabel}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
        </div>
      </div>
    </div>
  );
}
