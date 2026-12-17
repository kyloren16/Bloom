import {
  AlertOctagon,
  Bike,
  Car,
  CarFront,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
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
  Zap,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { HeadlightMode, VehicleClass } from "@/types";
import { useActiveTelemetry } from "@/hooks/useActiveTelemetry";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { audioEngine } from "@/utils/audioEngine";
import { describeAtmosphere, effectiveVisibilityFor, modelAtmosphere } from "@/utils/atmosphere";
import { cn } from "@/utils/cn";
import { formatIST, PHASE_LABEL, sunPosition } from "@/utils/solar";
import { stoppingDistanceM, VEHICLE_SPECS } from "@/utils/physics";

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
 *  - 1 unified Right Capsule: Sun/Time bar, AR Braking sim, Reflex test, Audio & Co-pilot.
 *  - Clean / Minimal HUD mode toggle for an unobstructed windshield.
 */
export function CockpitHUD() {
  const t = useActiveTelemetry(20);
  const [timeExpanded, setTimeExpanded] = useState(false);

  const {
    activeTab,
    analysis,
    departureHourOffset,
    demoFogOverride,
    unsafeSim,
    headlightMode,
    vehicleClass,
    hazardMode,
    defoggerOn,
    audioEnabled,
    voiceEnabled,
    reactionPhase,
    isFullscreen,
    hudVisible,
    setUnsafeSim,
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
      unsafeSim: s.unsafeSim,
      headlightMode: s.headlightMode,
      vehicleClass: s.vehicleClass,
      hazardMode: s.hazardMode,
      defoggerOn: s.defoggerOn,
      audioEnabled: s.audioEnabled,
      voiceEnabled: s.voiceEnabled,
      reactionPhase: s.reactionTestState.phase,
      isFullscreen: s.isFullscreen,
      hudVisible: s.cockpitHudVisible,
      setUnsafeSim: s.setUnsafeSim,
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
    const effVis = Math.min(
      t.visibility,
      effectiveVisibilityFor(t.rawModelVisibilityM ?? t.visibility, t.pm2_5, t.pm10, t.humidity),
    );
    const model = modelAtmosphere({
      visibilityM: effVis,
      weatherVisibilityM: t.rawModelVisibilityM ?? t.visibility,
      pm2_5: t.pm2_5,
      pm10: t.pm10,
      humidityPct: t.humidity,
      temperatureC: t.temperature,
    });
    return { timeMs, sun, model };
  }, [t, analysis, departureHourOffset]);

  if (activeTab !== "cockpit") return null;

  const stop100 = t ? stoppingDistanceM(100, t.mu) : 0;
  const collision = !!t && unsafeSim && stop100 > t.visibility;
  const overrun = t ? Math.max(0, stop100 - t.visibility) : 0;
  const highHumidity = !!t && t.humidity >= 88;
  const activeSpec = VEHICLE_SPECS[vehicleClass];
  const reflexBusy = reactionPhase === "waiting" || reactionPhase === "brake_now" || reactionPhase === "braking";

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20" style={{ bottom: 100 }}>
      {/* HUD Visibility Toggle (Cinema / Clean Mode) */}
      <div className="pointer-events-auto absolute left-4 top-4 z-30">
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
      </div>

      {/* ---------------- LEFT DOCK: Unified Vehicle & Environment Capsule ---------------- */}
      <div
        className={cn(
          "pointer-events-auto absolute left-4 top-14 flex w-[214px] flex-col gap-2 rounded-md border border-line bg-surface p-2.5 shadow-none transition-all duration-300",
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
          "pointer-events-auto absolute right-4 top-14 flex w-[258px] flex-col gap-2 rounded-md border border-line bg-surface p-2.5 shadow-none transition-all duration-300",
          (!hudVisible || reflexBusy) && "pointer-events-none translate-x-4 opacity-0",
        )}
      >
        {/* Section 1: Compact Time & Solar Header */}
        {solarInfo && (
          <div
            className={cn(
              "rounded-md border p-2 transition-colors",
              demoFogOverride ? "border-[#75532B] bg-[#1A140D]" : "border-line bg-surface-2",
            )}
          >
            <button
              type="button"
              onClick={() => setTimeExpanded((v) => !v)}
              aria-expanded={timeExpanded}
              className="flex w-full items-center justify-between text-left text-xs"
            >
              <div className="flex items-center gap-1.5">
                {sunIcon(solarInfo.sun.elevationDeg)}
                <span className="font-mono tnum font-semibold text-ink">
                  {formatIST(solarInfo.timeMs)}
                </span>
                <span className="text-[10px] text-ink-2">
                  {PHASE_LABEL[solarInfo.sun.phase].split(" ")[0]}
                </span>
              </div>
              <div className="flex items-center gap-1 text-[10px] text-ink-2">
                {demoFogOverride && (
                  <span className="rounded-sm border border-[#75532B] bg-[#261B0F] px-1 py-0.5 font-mono text-[9px] font-semibold uppercase text-[#E6A259]">
                    Demo
                  </span>
                )}
                <span className="font-mono tnum">{Math.round(solarInfo.model.smogFraction * 100)}% smog</span>
                {timeExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </div>
            </button>

            {timeExpanded && (
              <div className="mt-2 space-y-2 border-t border-line/60 pt-2 text-[10px] leading-tight text-ink-2">
                <div className="font-mono tnum">
                  <div>{describeAtmosphere(solarInfo.model)}</div>
                  <div className="mt-1">
                    Sun elevation: {solarInfo.sun.elevationDeg.toFixed(0)}° ·{" "}
                    {solarInfo.sun.streetlightsOn || solarInfo.model.morM < 180 ? "Streetlights on" : "Daylight"}
                  </div>
                </div>

                {/* Live Demo Override preset for daylight judging */}
                <div className="space-y-1 border-t border-line/60 pt-2">
                  <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-[0.06em] text-[#9E9380]">
                    <span>Atmosphere source</span>
                    <span className="font-mono text-[#E6A259]">{demoFogOverride ? "Demo override" : "Live data"}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDemoFogOverride(false)}
                    aria-pressed={!demoFogOverride}
                    className={cn(
                      "flex w-full items-center justify-between rounded-sm border px-2 py-1.5 text-left text-[11px] transition-colors",
                      !demoFogOverride
                        ? "border-safe/60 bg-[#12261A] font-semibold text-[#4CC38A]"
                        : "border-line bg-surface text-ink-2 hover:bg-surface-3 hover:text-ink",
                    )}
                  >
                    <span>Real Live Data (Default)</span>
                    <span className="font-mono text-[9px]">{!demoFogOverride ? "Active" : "Use"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDemoFogOverride(true)}
                    aria-pressed={demoFogOverride}
                    className={cn(
                      "flex w-full items-start gap-1.5 rounded-sm border px-2 py-1.5 text-left text-[11px] leading-snug transition-colors",
                      demoFogOverride
                        ? "border-[#E6A259]/80 bg-[#261B0F] font-semibold text-[#FDE68A]"
                        : "border-line bg-surface text-ink-2 hover:bg-surface-3 hover:text-ink",
                    )}
                  >
                    <CloudFog size={13} className="mt-0.5 shrink-0 text-[#E6A259]" />
                    <span>Simulate Dense Winter Fog (60 m · 380 PM2.5)</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Section 2: AR Braking Distance Simulation */}
        <div
          className={cn(
            "rounded-md border p-2 transition-colors",
            collision
              ? "border-danger bg-[#2B1416]"
              : unsafeSim
                ? "border-danger/60 bg-[#261416]"
                : "border-line bg-surface-2",
          )}
        >
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              disabled={!analysis}
              onClick={() => setUnsafeSim(!unsafeSim)}
              aria-pressed={unsafeSim}
              className="flex items-center gap-1.5 text-left text-xs font-medium text-[#EA4335] transition-colors hover:text-[#F28B82] disabled:opacity-40"
            >
              <Zap size={13} className="shrink-0 text-[#EA4335]" />
              <span className="flex items-center gap-1.5">
                <span>
                  Simulate <span className="font-mono tnum">100 km/h</span>
                </span>
                <span className="rounded border border-[#EA4335]/50 bg-[#3C1F1C] px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#F28B82]">
                  Unsafe
                </span>
              </span>
            </button>
            <button
              type="button"
              disabled={!analysis}
              onClick={() => setUnsafeSim(!unsafeSim)}
              aria-pressed={unsafeSim}
              aria-label="Toggle unsafe 100 km/h simulation"
              className={cn(
                "relative h-4 w-7 shrink-0 rounded-full transition-colors",
                unsafeSim ? "bg-[#EA4335]" : "bg-surface-3",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 h-3 w-3 rounded-full transition-all",
                  unsafeSim ? "left-[14px] bg-white" : "left-0.5 bg-ink",
                )}
              />
            </button>
          </div>

          {/* Metric pair */}
          {t && (
            <div className="mt-1.5 flex items-center justify-between border-t border-line/50 pt-1.5 font-mono tnum text-[11px]">
              <div>
                <span className="text-ink-2">Stop: </span>
                <span className={cn("font-semibold", collision ? "text-blackspot" : "text-ink")}>
                  {stop100.toFixed(0)}m
                </span>
              </div>
              <div className="h-3 w-px bg-line" />
              <div>
                <span className="text-ink-2">Visible: </span>
                <span className="font-semibold text-ink">
                  {Math.min(t.visibility, 9999).toFixed(0)}m
                </span>
              </div>
            </div>
          )}

          {/* Collision warning inline */}
          {t && collision && (
            <div className="mt-1.5 flex items-center gap-1.5 text-[10px] font-semibold text-blackspot">
              <AlertOctagon size={12} className="shrink-0 text-danger" />
              <span>Overrun: <span className="font-mono tnum">+{overrun.toFixed(0)}m</span> blind zone!</span>
            </div>
          )}
          {t && !collision && unsafeSim && (
            <div className="mt-1.5 flex items-center gap-1.5 text-[10px] font-semibold text-safe">
              <CheckCircle2 size={12} className="shrink-0 text-safe" />
              <span>Stops safely (<span className="font-mono tnum">{(t.visibility - stop100).toFixed(0)}m</span> margin)</span>
            </div>
          )}
        </div>

        {/* Section 3: Reflex Test & Audio/Voice Row */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!analysis}
            onClick={() => openReactionTest()}
            className="cad-hatch flex h-8 flex-1 items-center justify-center gap-1.5 rounded-sm border border-[#9E8F76] bg-[#191612] px-2.5 text-xs font-semibold text-ink shadow-none transition-colors hover:border-accent hover:bg-surface-3 disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-3 disabled:text-ink-3"
          >
            <Timer size={13} />
            <span>Test reflexes</span>
          </button>

          {/* Audio toggle */}
          <button
            type="button"
            onClick={() => setAudioEnabled(!audioEnabled)}
            aria-pressed={audioEnabled}
            title={audioEnabled ? "Mute engine & road hum" : "Enable procedural Web Audio road hum"}
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-sm border text-xs transition-colors",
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
            title={voiceEnabled ? "Mute ADAS voice advisories" : "Enable Web Speech ADAS voice advisories"}
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-sm border text-xs transition-colors",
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
                <strong className="font-semibold">{Math.round(t.safeSpeed)}</strong> km/h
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
