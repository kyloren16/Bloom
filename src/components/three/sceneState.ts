import gsap from "gsap";
import { useEffect } from "react";
import * as THREE from "three";
import { setAtmosphereTarget } from "@/components/three/volumetrics/lightingState";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { modelAtmosphere } from "@/utils/atmosphere";
import { clamp } from "@/utils/geo";
import { stoppingDistanceM, VEHICLE_SPECS } from "@/utils/physics";
import { sunPosition } from "@/utils/solar";
import { telemetryAt } from "@/utils/telemetry";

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
  beam: 1.15,
  beamColor: new THREE.Color("#fff1d2"),
  beamSpread: 0.34,
  beamRange: 48,
  edgeBoost: 0.25,
  speedKmh: 40,
  visibility: 3000,
  humidity: 50,
  mu: 0.7,
  stop100: 106,
  unsafe: false,
  collision: false,
  dangerScore: 0,
  scroll: 0,
  headlightMode: "low" as "high" | "low" | "fog",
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

/** Hook: subscribe to the store and tween sceneState targets with GSAP; derive atmosphere + sun targets. */
export function useSceneDriver() {
  useEffect(() => {
    const ease = { duration: 0.85, ease: "power2.out" } as const;
    const toLead = gsap.quickTo(sceneState, "leadDistance", { duration: 1.0, ease: "power3.out" });
    const toLane = gsap.quickTo(sceneState, "laneWidth", ease);
    const toCw = gsap.quickTo(sceneState, "carriagewayWidth", ease);
    const toMedian = gsap.quickTo(sceneState, "median", ease);
    const toRoadW = gsap.quickTo(sceneState, "roadWidth", ease);
    const toCenter = gsap.quickTo(sceneState, "roadCenterX", ease);
    const toWet = gsap.quickTo(sceneState, "wet", ease);
    const toSpeed = gsap.quickTo(sceneState, "speedKmh", { duration: 1.2, ease: "power2.inOut" });
    const toVis = gsap.quickTo(sceneState, "visibility", ease);
    const toStop = gsap.quickTo(sceneState, "stop100", ease);
    const toDanger = gsap.quickTo(sceneState, "dangerScore", ease);
    const toEye = gsap.quickTo(sceneState, "eyeHeight", { duration: 0.65, ease: "power3.out" });
    const toHlY = gsap.quickTo(sceneState, "headlightY", { duration: 0.65, ease: "power3.out" });

    const apply = () => {
      const s = useDrishtiStore.getState();
      sceneState.headlightMode = s.headlightMode;
      sceneState.vehicleClass = s.vehicleClass;
      sceneState.hazardMode = s.hazardMode;
      sceneState.defoggerOn = s.defoggerOn;
      const vSpec = VEHICLE_SPECS[s.vehicleClass];
      toEye(vSpec.eyeHeightM);
      toHlY(vSpec.headlightYM);

      if (!s.analysis) {
        sceneState.hasRoute = false;
        sceneState.unsafe = false;
        sceneState.collision = false;
        sceneState.humidity = 50;
        sceneState.mu = 0.7 * vSpec.brakeFactor;
        const now = Date.now();
        setAtmosphereTarget(modelAtmosphere({ visibilityM: 2500, pm2_5: 120, humidityPct: 70 }), sunPosition(now, { lat: 28.46, lng: 77.5 }, 0));
        toLead(60);
        toSpeed(45);
        return;
      }

      const t = telemetryAt(s.analysis, s.progress, s.departureHourOffset, s.vehicleClass);
      sceneState.hasRoute = true;
      sceneState.humidity = t.humidity;
      sceneState.mu = t.mu;

      // Live atmosphere + solar geometry for the simulated hour at the active waypoint
      const timeMs = s.analysis.hourlyTimestamps[s.departureHourOffset] ?? Date.now();
      const sun = sunPosition(timeMs, { lat: t.lat, lng: t.lng }, t.heading);
      const model = modelAtmosphere({ visibilityM: t.visibility, pm2_5: t.pm2_5, humidityPct: t.humidity, temperatureC: t.temperature });
      setAtmosphereTarget(model, sun);

      // road geometry from OSM / inferred class
      const lanesPerSide = clamp(Math.round(t.road.lanes), 1, 3);
      const divided = t.road.divided ? 1 : 0;
      const laneWidth = clamp(t.road.width / Math.max(1, divided ? t.road.lanes : t.road.totalLanes), 2.8, 4.0);
      const cw = lanesPerSide * laneWidth;
      const median = divided ? 0.55 : 0;
      sceneState.lanesPerSide = lanesPerSide;
      sceneState.divided = divided;
      toLane(laneWidth);
      toCw(cw);
      toMedian(median);
      toRoadW(2 * cw + 2 * median);
      toCenter(median + laneWidth / 2);

      toLead(t.safeHeadway);
      toWet(t.mu < 0.7 * vSpec.brakeFactor ? 1 : 0);
      toVis(t.visibility);
      toDanger(t.dangerScore);
      const stop100 = stoppingDistanceM(100, t.mu);
      toStop(stop100);
      sceneState.unsafe = s.unsafeSim;
      sceneState.collision = s.unsafeSim && stop100 > t.visibility;
      const cruise = s.unsafeSim ? 100 : t.safeSpeed;
      toSpeed(s.playing ? cruise : cruise * 0.45);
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
      useDrishtiStore.subscribe((s) => s.hazardMode, apply),
      useDrishtiStore.subscribe((s) => s.defoggerOn, apply),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);
}
