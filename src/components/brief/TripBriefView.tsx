import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  Info,
  Languages,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { ChecklistItem } from "@/types";
import { DangerZoneCards } from "@/components/brief/DangerZoneCards";
import { DepartureOptimizer } from "@/components/brief/DepartureOptimizer";
import {
  BEDROCK_LANGUAGES,
  BRIEF_SOURCE_LABELS,
  fetchRegionalBrief,
  type RegionalBriefResponse,
} from "@/services/briefApi";
import { selectIsLoading, useDrishtiStore } from "@/store/useDrishtiStore";
import { exportTripBriefPdf } from "@/utils/briefPdf";
import { formatBriefHtml } from "@/utils/briefFormatting";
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

/** Stage 3 — Pre-Drive Safety Brief, Pan-India Regional Brief & 24-Hour Departure Optimizer tab. */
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

  const [language, setLanguage] = useState<string>("en");
  const [regionalBrief, setRegionalBrief] = useState<RegionalBriefResponse | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const briefAbortRef = useRef<AbortController | null>(null);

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

  useEffect(() => {
    briefAbortRef.current?.abort();
    setRegionalBrief(null);
    setBriefError(null);
    setBriefLoading(false);
  }, [analysis?.id]);

  useEffect(() => {
    return () => briefAbortRef.current?.abort();
  }, []);

  const selectedLangOption = useMemo(
    () => BEDROCK_LANGUAGES.find((opt) => opt.code === language) ?? BEDROCK_LANGUAGES[0],
    [language],
  );

  const handleGenerateBrief = useCallback(
    async (targetLang: string) => {
      if (!analysis || !curve || !snapshot) return;
      briefAbortRef.current?.abort();
      const controller = new AbortController();
      briefAbortRef.current = controller;
      setBriefLoading(true);
      setBriefError(null);

      try {
        const result = await fetchRegionalBrief(
          { analysis, snapshot, curve, zones, checklist, vehicleClass },
          targetLang,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setRegionalBrief(result);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setBriefError(err instanceof Error ? err.message : "Failed to generate regional brief");
        }
      } finally {
        if (!controller.signal.aborted) {
          setBriefLoading(false);
        }
      }
    },
    [analysis, curve, snapshot, zones, checklist, vehicleClass],
  );

  const handleLanguageChange = (nextLang: string) => {
    setLanguage(nextLang);
    void handleGenerateBrief(nextLang);
  };

  const handleGeneratePdf = () => {
    if (!analysis || !curve || !snapshot) return;
    exportTripBriefPdf({
      analysis,
      snapshot,
      curve,
      zones,
      checklist,
      vehicleClass,
      regionalBrief,
      selectedLanguageLabel: `${selectedLangOption.nativeName} (${selectedLangOption.label})`,
    });
  };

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
          Analyze an Indian highway corridor to generate a 24-hour Open-Meteo departure optimizer, Pan-India
          regional safety brief, top 3 danger zones, and PDF trip report.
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
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
            <div>
              <div className="overline">Pre-drive safety brief</div>
              <h1 className="mt-1 text-lg font-semibold text-ink">
                {analysis.originLabel} <span className="text-ink-2">→</span> {analysis.destinationLabel}
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
              <span className="rounded-full border border-line bg-surface px-3 py-1 font-mono tnum">
                {analysis.distanceKm.toFixed(1)} km
              </span>
              <span className="rounded-full border border-line bg-surface px-3 py-1">
                {VEHICLE_SPECS[vehicleClass].label}
              </span>

              {/* Regional Language Selector (11 Pan-India languages) */}
              <label className="inline-flex items-center gap-1.5 rounded-sm border border-line bg-surface px-2.5 py-1 text-xs text-ink">
                <Languages size={13} className="shrink-0 text-accent" />
                <span className="sr-only">Regional brief language</span>
                <select
                  aria-label="Regional brief language"
                  value={language}
                  onChange={(e) => handleLanguageChange(e.target.value)}
                  className="cursor-pointer bg-transparent text-xs font-medium text-ink outline-none"
                >
                  {BEDROCK_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code} className="bg-surface text-ink">
                      {lang.nativeName === lang.label ? lang.label : `${lang.nativeName} · ${lang.label}`}
                    </option>
                  ))}
                </select>
              </label>

              {/* Generate PDF button */}
              <button
                type="button"
                onClick={handleGeneratePdf}
                className="cad-hatch inline-flex items-center gap-1.5 rounded-sm border border-[#9E8F76] bg-[#191612] px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent hover:bg-surface-3"
              >
                <FileDown size={13} className="text-accent" />
                Generate PDF
              </button>
            </div>
          </div>

          {/* Pan-India Regional Brief */}
          <section className="rounded-md border border-line bg-surface p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="overline">Pan-India regional brief</div>
                <h2 className="mt-1 flex items-center gap-2 text-base font-semibold text-ink">
                  <Sparkles size={15} className="text-accent" />
                  Driving advisory ({regionalBrief?.languageName ?? selectedLangOption.nativeName})
                </h2>
              </div>

              <div className="flex items-center gap-2">
                {regionalBrief && (
                  <span className="rounded-sm border border-line bg-surface-2 px-2.5 py-1 font-mono tnum text-[10px] text-ink-2">
                    {BRIEF_SOURCE_LABELS[regionalBrief.source]} · Uncached
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void handleGenerateBrief(language)}
                  disabled={briefLoading}
                  className="inline-flex items-center gap-1.5 rounded-sm border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium text-accent transition-colors hover:bg-surface-3 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {briefLoading ? (
                    <>
                      <Loader2 size={13} className="animate-spin" />
                      Generating…
                    </>
                  ) : (
                    <>
                      <RefreshCw size={13} />
                      {regionalBrief ? "Regenerate Brief" : "Generate AI Brief"}
                    </>
                  )}
                </button>
              </div>
            </div>

            {briefError && (
              <div className="mt-3 rounded-sm border border-danger/50 bg-[#2B1416] px-3.5 py-2.5 text-xs text-blackspot">
                {briefError}
              </div>
            )}

            {regionalBrief ? (
              <div
                lang={regionalBrief.language}
                className="mt-3.5 space-y-3 rounded-sm border border-line bg-surface-2 p-4 text-sm leading-[1.8] text-ink [overflow-wrap:anywhere] [&_h3]:mt-5 [&_h3]:font-semibold [&_li+li]:mt-1 [&_ol]:list-decimal [&_ol]:ps-6 [&_ul]:list-disc [&_ul]:ps-6"
                dangerouslySetInnerHTML={{ __html: formatBriefHtml(regionalBrief.brief) }}
              />
            ) : (
              !briefError && (
                <p className="mt-3 text-xs leading-relaxed text-ink-2">
                  Select any of the 11 Pan-India regional languages above or click{" "}
                  <strong className="text-ink">Generate AI Brief</strong> to generate a
                  driving advisory grounded in this route&apos;s live visibility, PM2.5, blackspot, and weather
                  telemetry.
                </p>
              )
            )}
          </section>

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
