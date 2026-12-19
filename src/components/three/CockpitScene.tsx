import { createRef, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useShallow } from "zustand/react/shallow";
import { PiPMinimap } from "./PiPMinimap";
import { ReactionTestOverlay } from "./ReactionTestOverlay";
import { activeSpeedKmh, sceneState, useSceneDriver } from "./sceneState";
import { startCockpit } from "./cockpitFrames";
import { WorldLabels, updateLabels } from "./WorldLabel";
import { selectIsLoading, useDrishtiStore } from "@/store/useDrishtiStore";
import { audioEngine } from "@/utils/audioEngine";
import { clamp } from "@/utils/geo";

type Windshield = Record<"mist" | "wipers" | "warning", RefObject<HTMLDivElement | null>>;

export function CockpitScene({ active }: { active: boolean }) {
  useSceneDriver();
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const windshield = useMemo<Windshield>(() => ({
    mist: createRef<HTMLDivElement>(), wipers: createRef<HTMLDivElement>(), warning: createRef<HTMLDivElement>(),
  }), []);
  const { hasRoute, preview, warming, audioEnabled, voiceEnabled } = useDrishtiStore(
    useShallow((s) => ({
      warming: selectIsLoading(s),
      hasRoute: s.analysis !== null,
      preview: s.activeTab === "map" && s.analysis !== null,
      audioEnabled: s.audioEnabled,
      voiceEnabled: s.voiceEnabled,
    })),
  );

  const mode = useRef<"active" | "preview" | "warmup" | "paused">("paused");
  mode.current = active ? "active" : warming ? "warmup" : preview ? "preview" : "paused";

  useEffect(() => {
    if (!active) setReady(false);
  }, [active]);

  useEffect(() => {
    if (!host.current) return;
    let prevCollision = false;
    return startCockpit(host.current, () => mode.current, (frame) => {
      if (labels.current) updateLabels(labels.current, frame);
      setReady(true);
      const speed = activeSpeedKmh();
      audioEngine.updateSpeed(speed, true);
      const isUnsafeNow = sceneState.collision && !sceneState.reaction.active;
      if (isUnsafeNow && !prevCollision) audioEngine.playWarningChime(false);
      prevCollision = isUnsafeNow;

      const { humidity, vehicleClass, defoggerOn, headlightMode, effectiveVisibility, hasRoute } = sceneState;
      const mist = hasRoute && humidity >= 88 && vehicleClass !== "two_wheeler";
      const opacity = mist && !defoggerOn ? clamp((humidity - 86) / 14, 0.28, 0.72).toFixed(3) : "0";
      const glareWarning = hasRoute && headlightMode === "high" && effectiveVisibility < 450;
      if (windshield.mist.current && windshield.mist.current.style.opacity !== opacity) {
        windshield.mist.current.style.opacity = opacity;
      }
      if (windshield.wipers.current && windshield.wipers.current.hidden === (mist && defoggerOn)) {
        windshield.wipers.current.hidden = !(mist && defoggerOn);
      }
      if (windshield.warning.current && windshield.warning.current.hidden === glareWarning) {
        windshield.warning.current.hidden = !glareWarning;
      }
    }, () => setFailed(true));
  }, [windshield]);

  useEffect(() => {
    audioEngine.setEnabled(audioEnabled && active);
    if (!active) audioEngine.cancelSpeech();
  }, [audioEnabled, active]);

  useEffect(() => {
    if (!voiceEnabled) audioEngine.cancelSpeech();
  }, [voiceEnabled]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-canvas">
      <div ref={host} className="absolute inset-0" />
      <WorldLabels host={labels} />
      {active && !ready && (
        <div className="absolute inset-0 grid place-items-center bg-surface text-sm text-ink-2" role="status">
          {failed ? "3D rendering unavailable" : "Preparing cockpit…"}
        </div>
      )}

      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 86% 78% at 50% 46%, transparent 58%, rgba(23,25,28,0.42) 100%), linear-gradient(180deg, rgba(23,25,28,0.55) 0%, transparent 16%, transparent 90%, rgba(23,25,28,0.75) 100%)",
        }}
      />

      <div
        ref={windshield.mist}
        className="pointer-events-none absolute inset-0 transition-opacity duration-700"
        style={{
          opacity: 0,
          background:
            "radial-gradient(ellipse 58% 52% at 50% 48%, rgba(206,216,226,0) 40%, rgba(202,212,222,0.34) 76%, rgba(190,202,214,0.62) 100%)",
        }}
      />
      <div hidden ref={windshield.wipers} className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="wiper-blade absolute bottom-0 left-[38%] h-[68%] w-[3px] origin-bottom bg-[#17191c]/70" />
        <div className="wiper-blade wiper-blade-r absolute bottom-0 left-[72%] h-[62%] w-[3px] origin-bottom bg-[#17191c]/70" />
      </div>

      <div hidden ref={windshield.warning} className="pointer-events-none absolute left-1/2 top-[68px] z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-warn/60 bg-[#3A2F10] px-3 py-1 text-[11px] font-medium text-warn">
        High-beam backscatter glare — switch to Low Beam or Yellow Fog (3000K)
      </div>
      <ReactionTestOverlay />
      <PiPMinimap />

      {!hasRoute && (
        <div className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-line bg-surface px-4 py-1.5 text-xs text-ink-2">
          Standby · Analyze a route to drive the scene with live telemetry
        </div>
      )}
    </div>
  );
}
