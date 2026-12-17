import {
  AlertOctagon,
  Bike,
  Car,
  CarFront,
  CheckCircle2,
  Droplets,
  Megaphone,
  MegaphoneOff,
  Sun,
  SunDim,
  Timer,
  Truck,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { HeadlightMode, VehicleClass } from "@/types";
import { CountUp } from "@/components/hud/CountUp";
import { useActiveTelemetry } from "@/hooks/useActiveTelemetry";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { audioEngine } from "@/utils/audioEngine";
import { cn } from "@/utils/cn";
import { FullscreenTelemetryStrip, TimeOfDayCard } from "@/components/hud/TimeOfDayCard";
import { stoppingDistanceM, VEHICLE_CLASS_LIST, VEHICLE_SPECS } from "@/utils/physics";

const HEADLIGHT_MODES: Array<{
  id: HeadlightMode;
  label: string;
  temp: string;
  swatch: string;
  icon: React.ReactNode;
}> = [
  { id: "high", label: "High Beam", temp: "6000K", swatch: "#DCEBFF", icon: <Sun size={13} /> },
  { id: "low", label: "Low Beam", temp: "Std", swatch: "#FFF1D2", icon: <SunDim size={13} /> },
  { id: "fog", label: "Yellow Fog", temp: "3000K", swatch: "#FFBF47", icon: <Wind size={13} /> },
];

function vehicleIcon(id: VehicleClass) {
  switch (id) {
    case "hatchback":
      return <Car size={13} />;
    case "suv":
      return <CarFront size={13} />;
    case "two_wheeler":
      return <Bike size={13} />;
    case "heavy_truck":
      return <Truck size={13} />;
  }
}

/**
 * Compact, solid Material Dark driving-lab controls docked along the edges of the 3D Cockpit stage,
 * leaving the center windshield, top-center ViewSwitcher, and bottom-right PiP Minimap completely clear.
 */
export function CockpitHUD() {
  const t = useActiveTelemetry(20);
  const {
    activeTab,
    analysis,
    unsafeSim,
    headlightMode,
    vehicleClass,
    hazardMode,
    defoggerOn,
    audioEnabled,
    voiceEnabled,
    reactionPhase,
    setUnsafeSim,
    setHeadlightMode,
    setVehicleClass,
    setHazardMode,
    setDefoggerOn,
    setAudioEnabled,
    setVoiceEnabled,
    openReactionTest,
  } = useDrishtiStore(
    useShallow((s) => ({
      activeTab: s.activeTab,
      analysis: s.analysis,
      unsafeSim: s.unsafeSim,
      headlightMode: s.headlightMode,
      vehicleClass: s.vehicleClass,
      hazardMode: s.hazardMode,
      defoggerOn: s.defoggerOn,
      audioEnabled: s.audioEnabled,
      voiceEnabled: s.voiceEnabled,
      reactionPhase: s.reactionTestState.phase,
      setUnsafeSim: s.setUnsafeSim,
      setHeadlightMode: s.setHeadlightMode,
      setVehicleClass: s.setVehicleClass,
      setHazardMode: s.setHazardMode,
      setDefoggerOn: s.setDefoggerOn,
      setAudioEnabled: s.setAudioEnabled,
      setVoiceEnabled: s.setVoiceEnabled,
      openReactionTest: s.openReactionTest,
    })),
  );

  if (activeTab !== "cockpit") return null;

  const stop100 = t ? stoppingDistanceM(100, t.mu) : 0;
  const collision = !!t && unsafeSim && stop100 > t.visibility;
  const overrun = t ? Math.max(0, stop100 - t.visibility) : 0;
  const highHumidity = !!t && t.humidity >= 88;
  const activeSpec = VEHICLE_SPECS[vehicleClass];
  const reflexBusy = reactionPhase === "waiting" || reactionPhase === "brake_now" || reactionPhase === "braking";

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20" style={{ bottom: 100 }}>
      {/* ---------------- Left Dock: Lighting, Hazard Scenario, Defogger ---------------- */}
      <div
        className={cn(
          "pointer-events-auto absolute left-4 top-[72px] flex w-[224px] flex-col gap-2.5 transition-opacity duration-300",
          reflexBusy && "pointer-events-none opacity-30",
        )}
      >
        {/* 3-Way Headlight & Glare Physics */}
        <div className="rounded-xl border border-line bg-surface p-3 shadow-lg">
          <div className="overline mb-2">Headlights</div>
          <div className="space-y-1">
            {HEADLIGHT_MODES.map((m) => {
              const active = headlightMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setHeadlightMode(m.id)}
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors",
                    active
                      ? "border-accent bg-surface-3 font-medium text-ink"
                      : "border-line bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink",
                  )}
                >
                  <span className="inline-flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full border border-black/30"
                      style={{ background: m.swatch }}
                    />
                    {m.label}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-ink-3">
                    {m.temp}
                    {m.icon}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* North India Real-World Hazard Mode */}
        <div className="rounded-xl border border-line bg-surface p-3 shadow-lg">
          <div className="overline mb-2">Hazard scenario</div>
          <div className="grid grid-cols-1 gap-1">
            <button
              type="button"
              onClick={() => setHazardMode("car")}
              className={cn(
                "flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors",
                hazardMode === "car"
                  ? "border-accent bg-surface-3 font-medium text-ink"
                  : "border-line bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink",
              )}
            >
              <span className="inline-flex items-center gap-1.5">
                <Car size={13} /> Standard Car
              </span>
              <span className="text-[10px] text-ink-3">LED tail</span>
            </button>
            <button
              type="button"
              onClick={() => setHazardMode("parked_truck")}
              className={cn(
                "flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors",
                hazardMode === "parked_truck"
                  ? "border-warn bg-[#3A2F10] font-medium text-ink"
                  : "border-line bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink",
              )}
            >
              <span className="inline-flex items-center gap-1.5">
                <Truck size={13} /> Unlit Parked Truck
              </span>
              <span className="text-[10px] text-ink-3">Strip only</span>
            </button>
          </div>
        </div>

        {/* Dewpoint Windshield Mist · Defogger / Wipers */}
        <button
          type="button"
          onClick={() => setDefoggerOn(!defoggerOn)}
          disabled={vehicleClass === "two_wheeler"}
          title={
            vehicleClass === "two_wheeler"
              ? "Windshield defogger applies to enclosed vehicles"
              : "Toggle windshield defogger & wipers when humidity ≥ 88%"
          }
          className={cn(
            "flex items-center justify-between rounded-xl border px-3 py-2.5 text-left shadow-lg transition-colors disabled:cursor-not-allowed disabled:opacity-45",
            defoggerOn
              ? "border-accent bg-surface-3 text-ink"
              : highHumidity
                ? "border-warn bg-[#3A2F10] text-ink"
                : "border-line bg-surface text-ink-2 hover:bg-surface-3 hover:text-ink",
          )}
        >
          <span className="flex items-center gap-2">
            <Droplets size={14} className={defoggerOn ? "text-accent" : highHumidity ? "text-warn" : "text-ink-2"} />
            <span className="leading-tight">
              <span className="block text-xs font-medium text-ink">Defogger / Wipers</span>
              <span className="block font-mono tnum text-[10px] text-ink-2">
                {t ? `RH ${t.humidity.toFixed(0)}%${highHumidity && !defoggerOn ? " · misting" : ""}` : "RH —"}
              </span>
            </span>
          </span>
          <span
            className={cn(
              "rounded px-1.5 py-0.5 text-[10px] font-medium",
              defoggerOn ? "bg-accent text-surface" : "bg-surface-2 text-ink-3",
            )}
          >
            {defoggerOn ? "On" : "Off"}
          </span>
        </button>
      </div>

      {/* ---------------- Right Dock: AR Braking, Reflex Test, Audio / Voice ---------------- */}
      <div
        className={cn(
          "pointer-events-auto absolute right-4 top-[72px] flex w-[268px] flex-col gap-2.5 transition-opacity duration-300",
          reflexBusy && "pointer-events-none opacity-30",
        )}
      >
        {/* AR Braking-Distance Overlay */}
        <div
          className={cn(
            "rounded-xl border border-line bg-surface p-3 shadow-lg",
            collision && "border-danger alert-pulse",
            !collision && unsafeSim && "border-safe",
          )}
        >
          <div className="overline mb-2">AR braking overlay</div>
          <button
            type="button"
            disabled={!analysis}
            onClick={() => setUnsafeSim(!unsafeSim)}
            className={cn(
              "flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:text-ink-3",
              unsafeSim ? "border-danger bg-[#3C1F1C]" : "border-line bg-surface-2 hover:bg-surface-3",
            )}
          >
            <div className="flex items-center gap-2">
              <Zap size={14} className={unsafeSim ? "text-danger" : "text-ink-2"} />
              <div>
                <div className="text-xs font-medium text-ink">Simulate 100 km/h</div>
                <div className="font-mono text-[10px] text-ink-3">d = v·t_r + v²/2μg</div>
              </div>
            </div>
            <span
              className={cn(
                "relative h-5 w-9 shrink-0 rounded-full transition-colors",
                unsafeSim ? "bg-danger" : "bg-surface-3",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 h-4 w-4 rounded-full bg-ink transition-all",
                  unsafeSim ? "left-[18px]" : "left-0.5",
                )}
              />
            </span>
          </button>

          {t && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-line bg-surface-2 px-2.5 py-1.5">
                <div className="text-[10px] text-ink-2">Stop @100</div>
                <div className="flex items-baseline gap-1">
                  <CountUp
                    value={stop100}
                    className={cn("text-base font-semibold", collision ? "text-danger" : "text-ink")}
                  />
                  <span className="text-[10px] text-ink-2">m</span>
                </div>
              </div>
              <div className="rounded-lg border border-line bg-surface-2 px-2.5 py-1.5">
                <div className="text-[10px] text-ink-2">Visible</div>
                <div className="flex items-baseline gap-1">
                  <CountUp value={Math.min(t.visibility, 9999)} className="text-base font-semibold text-ink" />
                  <span className="text-[10px] text-ink-2">m</span>
                </div>
              </div>
            </div>
          )}

          {t && collision && (
            <div className="mt-2 flex items-start gap-2 rounded-lg bg-[#3C1F1C] px-2.5 py-1.5 text-[11px] text-blackspot">
              <AlertOctagon size={14} className="mt-0.5 shrink-0 text-danger" />
              <span>
                Overruns sight by <strong className="font-mono tnum text-ink">{overrun.toFixed(0)} m</strong> — blind
                impact zone.
              </span>
            </div>
          )}
          {t && !collision && unsafeSim && (
            <div className="mt-2 flex items-start gap-2 rounded-lg bg-[#1B2E20] px-2.5 py-1.5 text-[11px] text-safe">
              <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
              <span>
                Stops within sight (<strong className="font-mono tnum">{(t.visibility - stop100).toFixed(0)} m</strong>{" "}
                margin).
              </span>
            </div>
          )}
        </div>

        {/* Reaction-Time Mini-Sim Trigger */}
        <button
          type="button"
          disabled={!analysis}
          onClick={() => openReactionTest()}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-accent px-3.5 text-xs font-semibold text-surface shadow-lg transition-colors hover:bg-[#AECBFA] disabled:cursor-not-allowed disabled:bg-surface-3 disabled:text-ink-3"
        >
          <Timer size={15} />
          Test reflexes
        </button>

        {/* Procedural Web Audio & ADAS Voice Co-Pilot (muted by default) */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-surface p-1.5 shadow-lg">
          <button
            type="button"
            onClick={() => setAudioEnabled(!audioEnabled)}
            title="Procedural Web Audio road hum & ADAS warning chime"
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors",
              audioEnabled ? "bg-surface-3 text-accent" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
          >
            {audioEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
            {audioEnabled ? "Audio on" : "Audio off"}
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !voiceEnabled;
              setVoiceEnabled(next);
              if (next && t) {
                audioEngine.maybeSpeakAdvisory(t.distanceKm, t.visibility, t.safeSpeed, t.dangerScore, true);
              }
            }}
            title="Web Speech API Voice Co-Pilot for severe visibility pockets"
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors",
              voiceEnabled ? "bg-surface-3 text-accent" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
          >
            {voiceEnabled ? <Megaphone size={13} /> : <MegaphoneOff size={13} />}
            {voiceEnabled ? "Co-pilot on" : "Co-pilot"}
          </button>
        </div>

        {/* Live time-of-day + physically-derived fog state */}
        <TimeOfDayCard />
      </div>

      <FullscreenTelemetryStrip />

      {/* ---------------- Bottom-Left Dock: Vehicle Class & Eye-Level Switcher ---------------- */}
      <div
        className={cn(
          "pointer-events-auto absolute bottom-14 left-4 flex flex-col gap-1 transition-opacity duration-300",
          reflexBusy && "pointer-events-none opacity-30",
        )}
      >
        <div className="flex items-center gap-1 rounded-full border border-line bg-surface p-1 shadow-lg">
          {VEHICLE_CLASS_LIST.map((vc) => {
            const active = vehicleClass === vc.id;
            return (
              <button
                key={vc.id}
                type="button"
                onClick={() => setVehicleClass(vc.id)}
                title={`${vc.label} · Eye height ${vc.eyeHeightM.toFixed(2)} m · ${vc.massNote}`}
                className={cn(
                  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs transition-colors",
                  active
                    ? "bg-accent font-semibold text-surface"
                    : "font-medium text-ink-2 hover:bg-surface-3 hover:text-ink",
                )}
              >
                {vehicleIcon(vc.id)}
                <span>{vc.label}</span>
              </button>
            );
          })}
        </div>
        <div className="w-fit rounded-full border border-line bg-surface px-2.5 py-0.5 font-mono tnum text-[10px] text-ink-2">
          Eye {activeSpec.eyeHeightM.toFixed(2)} m · {activeSpec.massNote}
        </div>
      </div>
    </div>
  );
}
