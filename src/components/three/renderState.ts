import * as THREE from "three";
import type { HeadlightMode } from "@/types";
import { BEAM_OPTICS } from "./beamOptics";
import { fogDensityFor } from "@/utils/atmosphere";
import { VEHICLE_SPECS } from "@/utils/physics";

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
  fogColor: new THREE.Color("#8a95a5"),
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
