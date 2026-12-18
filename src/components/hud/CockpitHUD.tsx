import {
  Bike,
  Car,
  CarFront,
  CloudFog,
  Droplets,
  Eye,
  EyeOff,
  Gauge,
  Megaphone,
  MegaphoneOff,
  Moon,
  Ruler,
  Sun,
  Sunrise,
  Sunset,
  Timer,
  Truck,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import type { HeadlightMode, VehicleClass } from "@/types";
import { useActiveTelemetry } from "@/hooks/useActiveTelemetry";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { audioEngine } from "@/utils/audioEngine";
import { cn } from "@/utils/cn";
import { formatIST, PHASE_LABEL, sunPosition } from "@/utils/solar";
import { VEHICLE_SPECS } from "@/utils/physics";

const VEHICLE_OPTIONS: Array<{ id: VehicleClass; label: string; icon: React.ReactNode }> = [
  { id: "hatchback", label: "Car", icon: <Car size={13} /> },
  { id: "suv", label: "SUV", icon: <CarFront size={13} /> },
  { id: "two_wheeler", label: "Moto", icon: <Bike size={13} /> },
  { id: "heavy_truck", label: "Truck", icon: <Truck size={13} /> },
];

const HEADLIGHT_OPTIONS: Array<{
  id: HeadlightMode;
  label: string;
  spec: string;
  swatch: string;
  activeClass: string;
}> = [
  {
    id: "off",
    label: "Off",
    spec: "Off",
    swatch: "#6E7681",
    activeClass: "border-[#6E7681]/70 bg-[#272A30] text-[#E5E7EB]",
  },
  {
    id: "low",
    label: "Low",
    spec: "4300K",
    swatch: "#FFE082",
    activeClass: "border-[#FFE082]/70 bg-[#332B18] text-[#FFF3C4]",
  },
  {
    id: "high",
    label: "High",
    spec: "6000K",
    swatch: "#93C5FD",
    activeClass: "border-[#93C5FD]/70 bg-[#18293D] text-[#DBEAFE]",
  },
  {
    id: "fog",
    label: "Fog",
    spec: "3000K",
    swatch: "#FBBF24",
    activeClass: "border-[#FBBF24]/80 bg-[#38270D] text-[#FDE68A]",
  },
];

function sunIcon(elevation: number) {
  if (elevation > 8) return <Sun size={13} className="text-ink-2" />;
  if (elevation > 0) return <Sunrise size={13} className="text-ink-2" />;
  if (elevation > -6) return <Sunset size={13} className="text-ink-2" />;
  return <Moon size={13} className="text-accent" />;
}

/**
 * Decluttered, elegant, high-efficiency automotive HUD.
 * Replaces 7 fragmented floating boxes with:
 *  - 1 unified Left Capsule: Vehicle class, Headlights, Hazard vehicle, Defogger.
 *  - 1 unified Right Capsule: Atmosphere, Reflex test, Audio & Co-pilot.
 *  - Clean / Minimal HUD mode toggle for an unobstructed windshield.
 */
export function CockpitHUD() {
  const t = useActiveTelemetry(20);

  const {
    activeTab,
    analysis,
    departureHourOffset,
    demoFogOverride,
    headlightMode,
    vehicleClass,
    hazardMode,
    defoggerOn,
    audioEnabled,
    voiceEnabled,
    reactionPhase,
    isFullscreen,
    hudVisible,
    setDemoFogOverride,
    setHeadlightMode,
    setVehicleClass,
    setHazardMode,
    setDefoggerOn,
    setAudioEnabled,
    setVoiceEnabled,
    toggleCockpitHud,
    openReactionTest,
  } = useDrishtiStore(
    useShallow((s) => ({
      activeTab: s.activeTab,
      analysis: s.analysis,
      departureHourOffset: s.departureHourOffset,
      demoFogOverride: s.demoFogOverride,
      headlightMode: s.headlightMode,
      vehicleClass: s.vehicleClass,
      hazardMode: s.hazardMode,
      defoggerOn: s.defoggerOn,
      audioEnabled: s.audioEnabled,
      voiceEnabled: s.voiceEnabled,
      reactionPhase: s.reactionTestState.phase,
      isFullscreen: s.isFullscreen,
      hudVisible: s.cockpitHudVisible,
      setDemoFogOverride: s.setDemoFogOverride,
      setHeadlightMode: s.setHeadlightMode,
      setVehicleClass: s.setVehicleClass,
      setHazardMode: s.setHazardMode,
      setDefoggerOn: s.setDefoggerOn,
      setAudioEnabled: s.setAudioEnabled,
      setVoiceEnabled: s.setVoiceEnabled,
      toggleCockpitHud: s.toggleCockpitHud,
      openReactionTest: s.openReactionTest,
    })),
  );

  const solarInfo = useMemo(() => {
    if (!t || !analysis) return null;
    const timeMs = analysis.hourlyTimestamps[departureHourOffset] ?? Date.now();
    const sun = sunPosition(timeMs, { lat: t.lat, lng: t.lng }, t.heading);
    return { timeMs, sun };
  }, [t, analysis, departureHourOffset]);

  if (activeTab !== "cockpit") return null;

  const highHumidity = !!t && t.humidity >= 88;
  const activeSpec = VEHICLE_SPECS[vehicleClass];
  const reflexBusy = reactionPhase === "waiting" || reactionPhase === "brake_now" || reactionPhase === "braking";
  const simDivided = t ? t.road.divided : true;
  const simLanesPerSide = t ? Math.min(3, Math.max(1, Math.round(t.road.lanes))) : 2;
  const totalLanes = !simDivided || simLanesPerSide <= 1 ? 2 : simLanesPerSide >= 3 ? 6 : 4;

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20" style={{ bottom: 100 }}>
      {/* HUD Visibility Toggle (Cinema / Clean Mode) + Active Lane Count */}
      <div className="pointer-events-auto absolute left-2 top-13 z-30 flex items-center gap-2 sm:left-4 sm:top-4">
        <button
          type="button"
          onClick={toggleCockpitHud}
          title={hudVisible ? "Hide cockpit HUD for clean driving view (C)" : "Show cockpit controls (C)"}
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-sm border px-2.5 text-xs font-medium transition-all shadow-none",
            hudVisible
              ? "border-line-strong bg-surface/95 text-ink-2 hover:border-accent hover:text-ink"
              : "cad-hatch border-[#9E8F76] bg-[#191612] text-ink hover:border-accent",
          )}
        >
          {hudVisible ? <EyeOff size={13} /> : <Eye size={13} />}
          <span>{hudVisible ? "Hide HUD" : "Show Controls"}</span>
        </button>
        {hudVisible && !reflexBusy && (
          <div
            className="flex h-8 items-center gap-1.5 rounded-sm border border-line-strong bg-surface/95 px-2.5 text-xs text-ink-2"
            title={t?.road.name ? `${t.road.name} · ${totalLanes} lanes (${simDivided ? "Divided" : "Undivided"})` : `${totalLanes} lanes (${simDivided ? "Divided" : "Undivided"})`}
          >
            <span className="font-mono tnum font-semibold text-ink">{totalLanes} lanes</span>
            <span className="text-line-strong">·</span>
            <span className="text-[11px]">{simDivided ? "Divided" : "Undivided"}</span>
          </div>
        )}
      </div>

      {/* ---------------- LEFT DOCK: Unified Vehicle & Environment Capsule ---------------- */}
      <div
        className={cn(
          "hud-scroll pointer-events-auto absolute left-2 top-23 flex max-h-[calc(100%-6.5rem)] w-[200px] flex-col gap-2 overflow-y-auto rounded-md border border-line bg-surface p-2.5 shadow-none transition-all duration-300 sm:left-4 sm:top-14 sm:max-h-none sm:w-[214px] sm:overflow-visible",
          (!hudVisible || reflexBusy) && "pointer-events-none -translate-x-4 opacity-0",
        )}
      >
        {/* Row 1: Vehicle Class Segmented Bar */}
        <div>
          <div className="mb-1 flex items-center justify-between px-0.5 text-[10px] text-ink-2">
            <span>Vehicle class</span>
            <span className="font-mono text-ink-2">{activeSpec.shortLabel}</span>
          </div>
          <div className="grid grid-cols-4 gap-0.5 rounded-sm border border-line bg-surface-2 p-0.5">
            {VEHICLE_OPTIONS.map((vc) => {
              const active = vehicleClass === vc.id;
              return (
                <button
                  key={vc.id}
                  type="button"
                  onClick={() => setVehicleClass(vc.id)}
                  aria-pressed={active}
                  title={`${vc.label} · Eye ${VEHICLE_SPECS[vc.id].eyeHeightM.toFixed(1)}m`}
                  className={cn(
                    "flex h-7 items-center justify-center rounded-md text-xs transition-colors",
                    active
                      ? "bg-accent font-semibold text-canvas hover:bg-accent-hover"
                      : "text-ink-2 hover:bg-surface-3 hover:text-ink",
                  )}
                >
                  {vc.icon}
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 2: 4-Way Headlights Segmented Bar (Off / Low / High / Fog) */}
        <div>
          <div className="mb-1 flex items-center justify-between px-0.5 text-[10px] text-ink-2">
            <span>Headlights</span>
            <span
              className="font-mono text-[10px] font-medium"
              style={{ color: HEADLIGHT_OPTIONS.find((o) => o.id === headlightMode)?.swatch }}
            >
              {HEADLIGHT_OPTIONS.find((o) => o.id === headlightMode)?.spec}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-0.5 rounded-sm border border-line bg-surface-2 p-0.5">
            {HEADLIGHT_OPTIONS.map((m) => {
              const active = headlightMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setHeadlightMode(m.id)}
                  aria-pressed={active}
                  title={`Headlights: ${m.label} (${m.spec})`}
                  className={cn(
                    "flex h-7 items-center justify-center gap-1 rounded-md border text-[11px] font-medium transition-colors",
                    active
                      ? `${m.activeClass} font-semibold`
                      : "border-transparent text-ink-2 hover:bg-surface-3 hover:text-ink",
                  )}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{
                      background: m.id === "off" ? "transparent" : m.swatch,
                      border: m.id === "off" ? `1.5px solid ${m.swatch}` : "none",
                      boxShadow: active && m.id !== "off" ? `0 0 6px ${m.swatch}` : "none",
                    }}
                  />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 3: Hazard Vehicle Toggle Pill */}
        <div>
          <div className="mb-1 px-0.5 text-[10px] text-ink-2">Lead hazard</div>
          <div className="grid grid-cols-2 gap-0.5 rounded-sm border border-line bg-surface-2 p-0.5">
            <button
              type="button"
              onClick={() => setHazardMode("car")}
              aria-pressed={hazardMode === "car"}
              className={cn(
                "flex h-7 items-center justify-center gap-1 rounded-md text-[11px] font-medium transition-colors",
                hazardMode === "car"
                  ? "bg-accent text-canvas font-semibold hover:bg-accent-hover"
                  : "text-ink-2 hover:bg-surface-3 hover:text-ink",
              )}
            >
              <Car size={12} /> Car
            </button>
            <button
              type="button"
              onClick={() => setHazardMode("parked_truck")}
              aria-pressed={hazardMode === "parked_truck"}
              className={cn(
                "flex h-7 items-center justify-center gap-1 rounded-md text-[11px] font-medium transition-colors",
                hazardMode === "parked_truck"
                  ? "bg-accent text-canvas font-semibold hover:bg-accent-hover"
                  : "text-ink-2 hover:bg-surface-3 hover:text-ink",
              )}
            >
              <Truck size={12} /> Unlit Truck
            </button>
          </div>
        </div>

        {/* Row 4: Defogger / Wipers Toggle */}
        <button
          type="button"
          onClick={() => setDefoggerOn(!defoggerOn)}
          aria-pressed={defoggerOn}
          disabled={vehicleClass === "two_wheeler"}
          className={cn(
            "flex h-8 items-center justify-between rounded-sm border px-2 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40",
            defoggerOn
              ? "border-accent bg-accent text-canvas font-medium hover:bg-accent-hover"
              : highHumidity
                ? "border-warn/60 bg-[#2A2112] text-warn"
                : "border-line bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink",
          )}
        >
          <span className="inline-flex items-center gap-1.5 text-[11px]">
            <Droplets size={13} className={defoggerOn ? "text-canvas" : highHumidity ? "text-warn" : "text-ink-2"} />
            <span>Defogger</span>
            {t && <span className={cn("text-[10px] font-mono", defoggerOn ? "text-canvas" : "text-ink-2")}>{t.humidity.toFixed(0)}% RH</span>}
          </span>
          <span
            className={cn(
              "rounded px-1.5 py-0.2 text-[10px] font-semibold",
              defoggerOn ? "bg-canvas text-accent" : "bg-surface-3 text-ink-2",
            )}
          >
            {defoggerOn ? "On" : "Off"}
          </span>
        </button>
      </div>

      {/* ---------------- RIGHT DOCK: Unified Safety, Telemetry & Co-Pilot Capsule ---------------- */}
      <div
        className={cn(
          "pointer-events-auto absolute right-4 top-14 hidden w-[276px] flex-col gap-3 rounded-md border border-line bg-surface p-3 shadow-none transition-all duration-300 md:flex",
          (!hudVisible || reflexBusy) && "pointer-events-none translate-x-4 opacity-0",
        )}
      >
        {/* Atmosphere: the time and two available data modes at a glance. */}
        {solarInfo && (
          <div>
            <div className="flex items-center gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {sunIcon(solarInfo.sun.elevationDeg)}
                <span className="font-mono tnum text-xs font-semibold text-ink">
                  {formatIST(solarInfo.timeMs)}
                </span>
                <span className="truncate text-[11px] text-ink-2">
                  {PHASE_LABEL[solarInfo.sun.phase]}
                </span>
              </div>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-1 rounded-md border border-line bg-surface-2 p-1" role="group" aria-label="Atmosphere source">
              <button
                type="button"
                onClick={() => setDemoFogOverride(false)}
                aria-pressed={!demoFogOverride}
                className={cn(
                  "min-h-8 rounded-sm px-2 text-[11px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  !demoFogOverride ? "bg-accent text-canvas" : "text-ink-2 hover:bg-surface-3 hover:text-ink",
                )}
              >
                Live conditions
              </button>
              <button
                type="button"
                onClick={() => setDemoFogOverride(true)}
                aria-pressed={demoFogOverride}
                title="Simulate dense winter fog: 60 m visibility and PM2.5 of 380"
                className={cn(
                  "flex min-h-8 items-center justify-center gap-1.5 rounded-sm px-2 text-[11px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  demoFogOverride ? "bg-accent text-canvas" : "text-ink-2 hover:bg-surface-3 hover:text-ink",
                )}
              >
                <CloudFog size={13} /> Dense fog demo
              </button>
            </div>
            {demoFogOverride && (
              <p className="mt-1.5 font-mono tnum text-[10px] text-ink-2">60 m visibility · PM2.5 380</p>
            )}
          </div>
        )}

        {/* Reflex test and audio controls */}
        <div className="flex items-center gap-1.5 border-t border-line pt-3">
          <button
            type="button"
            disabled={!analysis}
            onClick={() => openReactionTest()}
            className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-sm border border-line bg-surface-2 px-2.5 text-xs font-medium text-ink shadow-none transition-colors hover:bg-surface-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:text-ink-3"
          >
            <Timer size={13} />
            <span>Test reflexes</span>
          </button>

          {/* Audio toggle */}
          <button
            type="button"
            onClick={() => setAudioEnabled(!audioEnabled)}
            aria-pressed={audioEnabled}
            aria-label={audioEnabled ? "Mute road audio" : "Enable road audio"}
            title={audioEnabled ? "Mute engine & road hum" : "Enable procedural Web Audio road hum"}
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-sm border text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              audioEnabled
                ? "border-accent bg-accent text-canvas hover:bg-accent-hover"
                : "border-line bg-surface-2 text-ink-2 hover:text-ink",
            )}
          >
            {audioEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
          </button>

          {/* Voice Co-pilot toggle */}
          <button
            type="button"
            onClick={() => {
              const next = !voiceEnabled;
              setVoiceEnabled(next);
              if (next && t) {
                audioEngine.maybeSpeakAdvisory(t.distanceKm, t.visibility, t.safeSpeed, t.dangerScore, true);
              }
            }}
            aria-pressed={voiceEnabled}
            aria-label={voiceEnabled ? "Mute voice advisories" : "Enable voice advisories"}
            title={voiceEnabled ? "Mute ADAS voice advisories" : "Enable Web Speech ADAS voice advisories"}
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-sm border text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              voiceEnabled
                ? "border-accent bg-accent text-canvas hover:bg-accent-hover"
                : "border-line bg-surface-2 text-ink-2 hover:text-ink",
            )}
          >
            {voiceEnabled ? <Megaphone size={13} /> : <MegaphoneOff size={13} />}
          </button>
        </div>
      </div>

      {/* Fullscreen Mode Telemetry Strip */}
      {isFullscreen && (
        <div className="pointer-events-none absolute left-4 top-4 z-30 flex items-center gap-3 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs shadow-none">
          {t && (
            <>
              <span className="flex items-center gap-1 font-mono tnum text-ink">
                <Gauge size={12} className="text-accent" />
                <strong className="font-semibold">{Math.floor(t.safeSpeed)}</strong> km/h
              </span>
              <span className="h-3 w-px bg-line" />
              <span className="flex items-center gap-1 font-mono tnum text-ink">
                <Ruler size={12} className="text-accent" />
                <strong className="font-semibold">{Math.round(t.safeHeadway)}</strong> m
              </span>
              <span className="h-3 w-px bg-line" />
              <span className="font-mono tnum text-ink-2">
                vis <strong className="text-ink">{Math.round(t.visibility)}</strong>m
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
