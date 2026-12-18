import gsap from "gsap";
import { useEffect } from "react";
import * as THREE from "three";
import type { HeadlightMode } from "@/types";
import { BEAM_OPTICS } from "@/components/three/beamOptics";
import { setAtmosphereTarget } from "@/components/three/volumetrics/lightingState";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import {
  effectiveVisibilityFor, fogDensityFor, modelAtmosphere,
  nightDarkeningFor, particulateIntensityFor, smogRatioFor,
} from "@/utils/atmosphere";
import { audioEngine } from "@/utils/audioEngine";
import { clamp } from "@/utils/geo";
import { stoppingDistanceM, VEHICLE_SPECS } from "@/utils/physics";
import { sunPosition } from "@/utils/solar";
import { telemetryAt } from "@/utils/telemetry";

export { effectiveVisibilityFor };
const FOG_COOL = new THREE.Color("#8a95a5");
const FOG_SMOG = new THREE.Color("#9e8468");
const NIGHT_SKY = new THREE.Color("#14161a");
const RAD = Math.PI / 180;

/**
 * Mutable frame state shared by every Three.js component. Continuous values are tweened by GSAP
 * (quickTo) from live telemetry; the scene reads this object inside useFrame — zero React renders.
 */
export const sceneState = {
  hasRoute: false,
  leadDistance: 60,
  lanesPerSide: 2,
  divided: 1,
  laneWidth: 3.5,
  carriagewayWidth: 7,
  median: 0.5,
  roadWidth: 15,
  roadCenterX: 2.25,
  wet: 0,
  beamColor: new THREE.Color("#fff1d2"),
  beamSpread: 0.34,
  beamRange: 48,
  beamPitch: BEAM_OPTICS.low.pitch * RAD,
  beamCutoff: BEAM_OPTICS.low.cutoff * RAD,
  beamInnerCos: Math.cos(BEAM_OPTICS.low.inner * RAD),
  beamOuterCos: Math.cos(BEAM_OPTICS.low.outer * RAD),
  beamCandela: BEAM_OPTICS.low.candela,
  beamPower: BEAM_OPTICS.low.power,
  edgeBoost: 0.25,
  speedKmh: 40,
  visibility: 3000,
  pm2_5: 0,
  pm10: 0,
  effectiveVisibility: 3000,
  fogDensity: fogDensityFor(3000),
  fogColor: FOG_COOL.clone(),
  smogRatio: 0,
  particulateIntensity: 0,
  glare: 0,
  humidity: 50,
  precipitation: 0,
  mu: 0.7,
  stop100: 106,
  unsafe: false,
  collision: false,
  dangerScore: 0,
  scroll: 0,
  headlightMode: "low" as HeadlightMode,
  vehicleClass: "hatchback" as "hatchback" | "suv" | "two_wheeler" | "heavy_truck",
  hazardMode: "car" as "car" | "parked_truck",
  eyeHeight: VEHICLE_SPECS.hatchback.eyeHeightM,
  headlightY: VEHICLE_SPECS.hatchback.headlightYM,
  defoggerOn: false,
  reaction: {
    active: false,
    speedKmh: 80,
    leadDistance: 90,
    hardBrakeFlash: false,
    noseDive: 0,
    impactShake: 0,
  },
};

export function activeLeadDistance(): number {
  return sceneState.reaction.active ? sceneState.reaction.leadDistance : sceneState.leadDistance;
}

export function activeSpeedKmh(): number {
  return sceneState.reaction.active ? sceneState.reaction.speedKmh : sceneState.speedKmh;
}

type ScalarKey<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T] & string;

// Reuse a tween per scalar; unchanged targets must not restart when the playhead moves.
function tweenChannels<T extends object>(target: T, owned: gsap.core.Tween[]) {
  const channels = new Map<ScalarKey<T>, { last: number; move: ReturnType<typeof gsap.quickTo> }>();
  return (key: ScalarKey<T>, value: number, duration = 0.85) => {
    let channel = channels.get(key);
    if (!channel) {
      const move = gsap.quickTo(target, key, { duration, ease: "power2.out" });
      channel = { last: NaN, move };
      channels.set(key, channel);
      owned.push(move.tween);
    }
    if (channel.last === value) return;
    channel.move(value);
    channel.last = value;
  };
}

export function useSceneDriver() {
  useEffect(() => {
    const tweens: gsap.core.Tween[] = [];
    const move = tweenChannels(sceneState, tweens);
    const tint = tweenChannels(sceneState.fogColor, tweens);
    const beam = tweenChannels(sceneState.beamColor, tweens);
    const haze = new THREE.Color();

    const apply = () => {
      const s = useDrishtiStore.getState();
      sceneState.headlightMode = s.headlightMode;
      sceneState.vehicleClass = s.vehicleClass;
      sceneState.hazardMode = s.hazardMode;
      sceneState.defoggerOn = s.defoggerOn;
      const vSpec = VEHICLE_SPECS[s.vehicleClass];
      move("eyeHeight", vSpec.eyeHeightM, 0.65);
      const lamp = BEAM_OPTICS[s.headlightMode];
      move("headlightY", s.headlightMode === "fog" ? 0.38 : vSpec.headlightYM, 0.4);
      move("beamPitch", lamp.pitch * RAD, 0.35);
      move("beamCutoff", lamp.cutoff * RAD, 0.35);
      move("beamInnerCos", Math.cos(lamp.inner * RAD), 0.35);
      move("beamOuterCos", Math.cos(lamp.outer * RAD), 0.35);
      move("beamSpread", Math.tan(lamp.outer * RAD), 0.35);
      move("beamRange", lamp.range, 0.35);
      move("beamCandela", lamp.candela, 0.35);
      move("beamPower", lamp.power, 0.35);
      beam("r", lamp.color[0], 0.35);
      beam("g", lamp.color[1], 0.35);
      beam("b", lamp.color[2], 0.35);

      if (!s.analysis) {
        sceneState.hasRoute = false;
        sceneState.unsafe = false;
        sceneState.collision = false;
        move("pm2_5", 0);
        move("pm10", 0);
        move("particulateIntensity", 0);
        move("smogRatio", 0);
        move("glare", 0, 0.4);
        move("visibility", 3000);
        move("effectiveVisibility", 3000);
        move("fogDensity", fogDensityFor(3000));
        tint("r", FOG_COOL.r);
        tint("g", FOG_COOL.g);
        tint("b", FOG_COOL.b);
        move("humidity", 50);
        sceneState.precipitation = 0;
        sceneState.mu = 0.7 * vSpec.brakeFactor;
        const now = Date.now();
        setAtmosphereTarget(modelAtmosphere({ visibilityM: 3000, pm2_5: 0, humidityPct: 0 }), sunPosition(now, { lat: 28.46, lng: 77.5 }, 0));
        move("leadDistance", 60, 1);
        move("speedKmh", 45, 1.2);
        return;
      }

      const t = telemetryAt(s.analysis, s.progress, s.departureHourOffset, s.vehicleClass, s.demoFogOverride);
      sceneState.hasRoute = true;
      move("humidity", t.humidity);
      sceneState.precipitation = t.precipitation;
      sceneState.mu = t.mu;

      // Live atmosphere + solar geometry for the simulated hour at the active waypoint
      const timeMs = s.analysis.hourlyTimestamps[s.departureHourOffset] ?? Date.now();
      const sun = sunPosition(timeMs, { lat: t.lat, lng: t.lng }, t.heading);
      const effVis = Math.min(
        t.visibility,
        effectiveVisibilityFor(t.rawModelVisibilityM ?? t.visibility, t.pm2_5, t.pm10, t.humidity),
      );
      const smog = smogRatioFor(t.pm2_5);
      const fogSeverity = clamp(1 - Math.log(clamp(effVis, 40, 1600) / 40) / Math.log(40), 0, 1);
      const glareTarget =
        fogSeverity *
        (s.headlightMode === "high"
          ? 0.9
          : s.headlightMode === "low"
            ? 0.1
            : s.headlightMode === "fog"
              ? 0.025
              : 0);
      haze.copy(FOG_COOL).lerp(FOG_SMOG, smog).lerp(NIGHT_SKY, nightDarkeningFor(effVis, smog));
      move("pm2_5", t.pm2_5);
      move("pm10", t.pm10);
      move("effectiveVisibility", effVis);
      move("fogDensity", fogDensityFor(effVis));
      move("smogRatio", smog);
      move("glare", glareTarget, 0.4);
      move("particulateIntensity", particulateIntensityFor(t.pm2_5, t.pm10));
      tint("r", haze.r);
      tint("g", haze.g);
      tint("b", haze.b);
      const model = modelAtmosphere({
        visibilityM: effVis, weatherVisibilityM: t.rawModelVisibilityM ?? t.visibility,
        pm2_5: t.pm2_5, pm10: t.pm10, humidityPct: t.humidity,
      });
      setAtmosphereTarget(model, sun, haze);
      if (s.activeTab === "cockpit" && s.voiceEnabled) {
        audioEngine.maybeSpeakAdvisory(t.distanceKm, t.visibility, t.safeSpeed, t.dangerScore);
      }

      // road geometry from OSM / inferred class
      const lanesPerSide = clamp(Math.round(t.road.lanes), 1, 3);
      const divided = t.road.divided ? 1 : 0;
      const laneWidth = clamp(t.road.width / Math.max(1, divided ? t.road.lanes : t.road.totalLanes), 2.8, 4.0);
      const cw = lanesPerSide * laneWidth;
      const median = divided ? 0.55 : 0;
      sceneState.lanesPerSide = lanesPerSide;
      sceneState.divided = divided;
      move("laneWidth", laneWidth);
      move("carriagewayWidth", cw);
      move("median", median);
      move("roadWidth", 2 * cw + 2 * median);
      move("roadCenterX", median + laneWidth / 2);

      move("leadDistance", t.safeHeadway, 1);
      move("wet", t.mu < 0.7 * vSpec.brakeFactor ? 1 : 0);
      move("visibility", t.visibility);
      move("dangerScore", t.dangerScore);
      const stop100 = stoppingDistanceM(100, t.mu);
      move("stop100", stop100);
      sceneState.unsafe = s.unsafeSim;
      sceneState.collision = s.unsafeSim && stop100 > t.visibility;
      const cruise = s.unsafeSim ? 100 : t.safeSpeed;
      move("speedKmh", s.playing ? cruise : cruise * 0.45, 1.2);
    };

    apply();
    const unsubs = [
      useDrishtiStore.subscribe((s) => s.progress, apply),
      useDrishtiStore.subscribe((s) => s.analysis, apply),
      useDrishtiStore.subscribe((s) => s.unsafeSim, apply),
      useDrishtiStore.subscribe((s) => s.playing, apply),
      useDrishtiStore.subscribe((s) => s.departureHourOffset, apply),
      useDrishtiStore.subscribe((s) => s.headlightMode, apply),
      useDrishtiStore.subscribe((s) => s.vehicleClass, apply),
      useDrishtiStore.subscribe((s) => s.demoFogOverride, apply),
      useDrishtiStore.subscribe((s) => s.hazardMode, apply),
      useDrishtiStore.subscribe((s) => s.defoggerOn, apply),
      useDrishtiStore.subscribe((s) => s.activeTab, apply),
      useDrishtiStore.subscribe((s) => s.voiceEnabled, apply),
    ];
    return () => {
      unsubs.forEach((u) => u());
      tweens.forEach((tween) => tween.kill());
    };
  }, []);
}
