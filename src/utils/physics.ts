import type {
  AirSample,
  BlackspotHit,
  DangerBreakdown,
  PhysicsResult,
  RoadMeta,
  Severity,
  VehicleClass,
  WeatherSample,
} from "@/types";
import { effectiveVisibilityFor } from "@/utils/atmosphere";

export const G = 9.81; // m/s²
export const REACTION_TIME = 1.8; // s
export const MU_DRY = 0.7;
export const MU_WET = 0.45;
export const MU_POOR = 0.3;

/** Practical obstacle-recognition fraction of Koschmieder MOR (5% daylight contrast). */
export const SIGHT_CONTRAST_RATIO = 0.35;
/** Minimum stopping clearance buffer (m) ahead of a detected hazard. */
export const SIGHT_CLEARANCE_M = 10;
/** Cruising braking utilization on peak μ so safe speed avoids emergency ABS lockup. */
export const CRUISE_BRAKE_UTILIZATION = 0.75;

export interface VehicleSpec {
  id: VehicleClass;
  label: string;
  shortLabel: string;
  eyeHeightM: number; // 3D camera y
  headlightYM: number; // low-beam vertical mount
  brakeFactor: number; // effective deceleration multiplier on μ
  massNote: string;
}

export const VEHICLE_SPECS: Record<VehicleClass, VehicleSpec> = {
  hatchback: {
    id: "hatchback",
    label: "Hatchback",
    shortLabel: "Hatchback",
    eyeHeightM: 1.18,
    headlightYM: 0.66,
    brakeFactor: 1.0,
    massNote: "Baseline passenger car (1.0× μ)",
  },
  suv: {
    id: "suv",
    label: "SUV",
    shortLabel: "SUV",
    eyeHeightM: 1.58,
    headlightYM: 0.84,
    brakeFactor: 0.94,
    massNote: "Higher mass / CG (0.94× μ)",
  },
  two_wheeler: {
    id: "two_wheeler",
    label: "Two-Wheeler",
    shortLabel: "2-Wheeler",
    eyeHeightM: 1.38,
    headlightYM: 0.78,
    brakeFactor: 0.82,
    massNote: "Smaller contact patch (0.82× μ)",
  },
  heavy_truck: {
    id: "heavy_truck",
    label: "Heavy Truck",
    shortLabel: "Truck",
    eyeHeightM: 2.42,
    headlightYM: 1.02,
    brakeFactor: 0.68,
    massNote: "Heavy load + air-brake lag (0.68× μ)",
  },
};

export const VEHICLE_CLASS_LIST: VehicleSpec[] = [
  VEHICLE_SPECS.hatchback,
  VEHICLE_SPECS.suv,
  VEHICLE_SPECS.two_wheeler,
  VEHICLE_SPECS.heavy_truck,
];

const POOR_SURFACES = new Set([
  "unpaved",
  "gravel",
  "fine_gravel",
  "dirt",
  "earth",
  "ground",
  "compacted",
  "sand",
  "mud",
  "grass",
  "pebblestone",
  "cobblestone",
  "sett",
]);
const POOR_SMOOTHNESS = new Set(["bad", "very_bad", "horrible", "very_horrible", "impassable"]);

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Friction coefficient μ from live surface + weather, scaled by vehicle class braking margin. */
export function frictionCoefficient(
  road: RoadMeta,
  weather: WeatherSample,
  vehicleClass: VehicleClass = "hatchback",
): number {
  let base = MU_DRY;
  if (POOR_SURFACES.has(road.surface) || POOR_SMOOTHNESS.has(road.smoothness)) {
    base = MU_POOR;
  } else {
    const wet =
      weather.precipitation > 0 ||
      weather.humidity >= 92 ||
      weather.visibility < 1000; // dense fog / mist deposits moisture film on asphalt
    base = wet ? MU_WET : MU_DRY;
  }
  return base * VEHICLE_SPECS[vehicleClass].brakeFactor;
}

/** Practical hazard-recognition distance (m) derived from meteorological visibility. */
export function sightDistanceM(visibilityM: number): number {
  return Math.max(8, visibilityM * SIGHT_CONTRAST_RATIO - SIGHT_CLEARANCE_M);
}

/**
 * v_safe = min(v_posted, 3.6 · (−μ_c g t_r + sqrt((μ_c g t_r)² + 2 μ_c g D_sight)))
 * Uses practical hazard-recognition distance (with bumper clearance) and cruising braking reserve.
 */
export function safeSpeedKmh(
  mu: number,
  visibilityM: number,
  postedKmh: number,
  reactionSec = REACTION_TIME,
): number {
  const cruiseMu = mu * CRUISE_BRAKE_UTILIZATION;
  const a = cruiseMu * G * reactionSec;
  const dSight = sightDistanceM(visibilityM);
  const vMs = -a + Math.sqrt(a * a + 2 * cruiseMu * G * dSight);
  return Math.max(10, Math.min(postedKmh, 3.6 * vMs));
}

/** d_follow = max(15, v_safe/3.6 × 3 s) */
export function safeHeadwayM(safeSpeed: number): number {
  return Math.max(15, (safeSpeed / 3.6) * 3);
}

/** d_stop = v·t_r + v² / (2 μ g) */
export function stoppingDistanceM(speedKmh: number, mu: number, reactionSec = REACTION_TIME): number {
  const v = speedKmh / 3.6;
  return v * reactionSec + (v * v) / (2 * mu * G);
}

/** Impact speed (km/h) if a vehicle at `speedKmh` with measured `reactionSec` has only `availableDistM`. */
export function impactSpeedKmh(
  speedKmh: number,
  mu: number,
  reactionSec: number,
  availableDistM: number,
): number {
  const v = speedKmh / 3.6;
  const dReact = v * reactionSec;
  if (dReact >= availableDistM) return speedKmh; // struck before brakes even bite
  const rem = availableDistM - dReact;
  const v2 = v * v - 2 * mu * G * rem;
  if (v2 <= 0) return 0;
  return Math.sqrt(v2) * 3.6;
}

/** 0 at ≥ 8 km visibility → 1 at ≤ 40 m, log-scaled (human perception of fog is logarithmic). */
export function visibilityRisk(visibilityM: number): number {
  const v = Math.min(8000, Math.max(40, visibilityM));
  return clamp01(1 - Math.log(v / 40) / Math.log(8000 / 40));
}

/** CPCB/AQI-aligned PM risk: steep escalation across Moderate (60), Poor (120), Severe (250+). */
export function pmRisk(pm25: number, pm10: number): number {
  let r25 = 0;
  if (pm25 > 250) r25 = 0.88 + 0.12 * clamp01((pm25 - 250) / 150);
  else if (pm25 > 120) r25 = 0.58 + 0.30 * ((pm25 - 120) / 130);
  else if (pm25 > 60) r25 = 0.28 + 0.30 * ((pm25 - 60) / 60);
  else if (pm25 > 20) r25 = 0.28 * ((pm25 - 20) / 40);
  const r10 = clamp01((pm10 - 50) / 400);
  return Math.max(r25, r10 * 0.85);
}

export function geometryRisk(road: RoadMeta): number {
  // narrow carriageways, undivided roads and 2-lane single carriageways are deadliest in fog
  const widthRisk = clamp01((11 - road.width) / 6); // 11 m+ → 0, 5 m → 1
  const dividerRisk = road.divided ? 0 : 0.45;
  const laneRisk = road.lanes <= 1 ? 0.35 : road.lanes === 2 ? 0.15 : 0;
  return clamp01(widthRisk * 0.6 + dividerRisk + laneRisk);
}

export function surfaceRisk(road: RoadMeta): number {
  let r = 0;
  if (POOR_SURFACES.has(road.surface)) r += 0.7;
  else if (road.surface === "concrete" || road.surface === "concrete:plates") r += 0.1;
  else if (road.surface === "unknown") r += 0.18;
  switch (road.smoothness) {
    case "excellent":
      break;
    case "good":
      r += 0.05;
      break;
    case "intermediate":
      r += 0.25;
      break;
    case "bad":
      r += 0.55;
      break;
    case "very_bad":
    case "horrible":
    case "very_horrible":
    case "impassable":
      r += 0.85;
      break;
    default:
      r += road.source === "osm" ? 0.1 : 0.15;
  }
  return clamp01(r);
}

/** 1 inside 1 km of a MoRTH blackspot, fading linearly to 0 at 8 km. */
export function blackspotRisk(hit: BlackspotHit | null): number {
  if (!hit) return 0;
  if (hit.distanceKm <= 1) return 1;
  return clamp01(1 - (hit.distanceKm - 1) / 7);
}

export function severityFor(score: number, hit: BlackspotHit | null): Severity {
  if (score >= 75) return "CRITICAL BLACKSPOT";
  if (hit && hit.distanceKm <= 1.5 && score >= 40) return "CRITICAL BLACKSPOT";
  if (score >= 50) return "SEVERE";
  if (score >= 25) return "MODERATE";
  return "LOW";
}

export function computePhysics(
  road: RoadMeta,
  weather: WeatherSample,
  air: AirSample,
  blackspot: BlackspotHit | null,
  vehicleClass: VehicleClass = "hatchback",
): PhysicsResult {
  const effectiveVis = effectiveVisibilityFor(weather.visibility, air.pm2_5, air.pm10, weather.humidity);
  const mu = frictionCoefficient(road, { ...weather, visibility: effectiveVis }, vehicleClass);
  const posted = vehicleClass === "heavy_truck" ? Math.min(road.maxspeed, 80) : road.maxspeed;
  const stop100 = stoppingDistanceM(100, mu);

  const visRisk = visibilityRisk(effectiveVis);
  const particulateRisk = pmRisk(air.pm2_5, air.pm10);
  const atmosphere = clamp01(
    Math.max(visRisk, particulateRisk * 0.90) * 0.78 + (visRisk + particulateRisk) * 0.14,
  );
  const breakdown: DangerBreakdown = {
    atmosphere,
    geometry: geometryRisk(road),
    surface: surfaceRisk(road),
    blackspot: blackspotRisk(blackspot),
  };

  // Scale posted limit by road geometry, surface degradation, blackspot proximity, and haze risk
  const surfPenalty = Math.max(0, breakdown.surface - 0.05);
  const riskScale = Math.max(
    0.32,
    1 - (0.20 * breakdown.geometry + 0.20 * surfPenalty + 0.35 * breakdown.blackspot + 0.18 * breakdown.atmosphere),
  );
  // MoRTH blackspot speed calming: taper posted ceiling down toward 50 km/h within 1 km of fatal crash zones
  const blackspotMin = Math.min(posted, 50);
  const blackspotCap = blackspotMin + (posted - blackspotMin) * (1 - breakdown.blackspot);
  const advisoryPosted = Math.min(posted, blackspotCap, Math.max(15, posted * riskScale));
  const visSafe = safeSpeedKmh(mu, effectiveVis, advisoryPosted);
  const safeSpeed = Math.max(10, visSafe * (1 - 0.1 * breakdown.blackspot));
  const safeHeadway = safeHeadwayM(safeSpeed);

  const weightedBase =
    0.45 * breakdown.atmosphere +
    0.22 * breakdown.geometry +
    0.18 * breakdown.surface +
    0.15 * breakdown.blackspot;
  const atmoPeak = breakdown.atmosphere * 0.92;
  const infraPeak = Math.max(
    breakdown.geometry * 0.42,
    breakdown.surface * 0.58,
    // Modulate blackspot risk by live atmosphere so clear hours drop below 72 and foggy hours rise above it
    breakdown.blackspot * (0.42 + 0.34 * breakdown.atmosphere),
  );
  const overdriveRisk = clamp01((posted - safeSpeed) / Math.max(20, posted)) * 0.82;

  const dangerScore = Math.round(
    100 * clamp01(Math.max(weightedBase, atmoPeak, infraPeak, 0.58 * weightedBase + 0.48 * overdriveRisk)),
  );

  return {
    mu,
    postedSpeed: posted,
    safeSpeed,
    safeHeadway,
    stop100,
    dangerScore,
    severity: severityFor(dangerScore, blackspot),
    breakdown,
  };
}

/** Google navigation traffic tokens. */
export const COLOR_SAFE = "#34A853";
export const COLOR_MODERATE = "#F5A623";
export const COLOR_SEVERE = "#E5484D";
export const COLOR_BLACKSPOT = "#F28B82";
export const COLOR_BLACKSPOT_BG = "#2B1416";

export const SEVERITY_COLOR: Record<Severity, string> = {
  LOW: COLOR_SAFE,
  MODERATE: COLOR_MODERATE,
  SEVERE: COLOR_SEVERE,
  "CRITICAL BLACKSPOT": COLOR_BLACKSPOT,
};

/** Severity label in sentence case. */
export const SEVERITY_LABEL: Record<Severity, string> = {
  LOW: "Low",
  MODERATE: "Moderate",
  SEVERE: "Severe",
  "CRITICAL BLACKSPOT": "Critical blackspot",
};

/**
 * Discrete Google traffic colours for a danger score: green (low) → amber (moderate) → red (severe).
 */
export function dangerColor(score: number): string {
  if (score < 25) return COLOR_SAFE;
  if (score < 50) return COLOR_MODERATE;
  return COLOR_SEVERE;
}

/** Solid badge colours (text on background) for a severity level. */
export function severityBadge(severity: Severity): { fg: string; bg: string; border: string; label: string } {
  switch (severity) {
    case "LOW":
      return { fg: "#4CC38A", bg: "#12261A", border: "#24583A", label: SEVERITY_LABEL.LOW };
    case "MODERATE":
      return { fg: COLOR_MODERATE, bg: "#2A2112", border: "#5A421E", label: SEVERITY_LABEL.MODERATE };
    case "SEVERE":
      return { fg: COLOR_BLACKSPOT, bg: COLOR_BLACKSPOT_BG, border: "#5A2327", label: SEVERITY_LABEL.SEVERE };
    default:
      return { fg: COLOR_BLACKSPOT, bg: COLOR_BLACKSPOT_BG, border: "#5A2327", label: SEVERITY_LABEL["CRITICAL BLACKSPOT"] };
  }
}
