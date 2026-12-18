import type { ActiveTelemetry, RouteAnalysis, VehicleClass } from "@/types";
import { lerp, poseAtDistance } from "@/utils/geo";
import { computePhysics, severityFor } from "@/utils/physics";

export const DEMO_DENSE_FOG_PRESET = {
  visibility: 60,
  rawModelVisibilityM: 60,
  humidity: 96,
  pm2_5: 380,
  pm10: 520,
  usAqi: 420,
} as const;

/**
 * Interpolate live (or forecasted, via `hourOffset` 0..24) telemetry at a normalised progress (0..1)
 * along the analysed route, accounting for the active `vehicleClass` braking margin
 * and optional `demoFogOverride` (60 m · 380 PM2.5 dense winter fog preset).
 */
export function telemetryAt(
  analysis: RouteAnalysis,
  progress: number,
  hourOffset = 0,
  vehicleClass: VehicleClass = "hatchback",
  demoFogOverride = false,
): ActiveTelemetry {
  const p = Math.min(1, Math.max(0, progress));
  const distanceKm = p * analysis.distanceKm;
  const wps = analysis.waypoints;
  const off = Math.min(Math.max(0, Math.round(hourOffset)), Math.max(0, analysis.hourlyTimestamps.length - 1));

  // locate bracketing waypoints
  let lo = 0;
  let hi = wps.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (wps[mid].distanceKm <= distanceKm) lo = mid;
    else hi = mid - 1;
  }
  const i = lo;
  const j = Math.min(wps.length - 1, i + 1);
  const a = wps[i];
  const b = wps[j];
  const span = b.distanceKm - a.distanceKm;
  const t = span > 0 ? Math.min(1, Math.max(0, (distanceKm - a.distanceKm) / span)) : 0;
  const nearest = t < 0.5 ? a : b;

  const rawWa = a.weatherHourly[off] ?? a.weather;
  const rawWb = b.weatherHourly[off] ?? b.weather;
  const rawAa = a.airHourly[off] ?? a.air;
  const rawAb = b.airHourly[off] ?? b.air;

  const wa = demoFogOverride ? { ...rawWa, visibility: DEMO_DENSE_FOG_PRESET.visibility, rawModelVisibilityM: DEMO_DENSE_FOG_PRESET.rawModelVisibilityM, humidity: DEMO_DENSE_FOG_PRESET.humidity } : rawWa;
  const wb = demoFogOverride ? { ...rawWb, visibility: DEMO_DENSE_FOG_PRESET.visibility, rawModelVisibilityM: DEMO_DENSE_FOG_PRESET.rawModelVisibilityM, humidity: DEMO_DENSE_FOG_PRESET.humidity } : rawWb;
  const aa = demoFogOverride ? { ...rawAa, pm2_5: DEMO_DENSE_FOG_PRESET.pm2_5, pm10: DEMO_DENSE_FOG_PRESET.pm10, usAqi: DEMO_DENSE_FOG_PRESET.usAqi } : rawAa;
  const ab = demoFogOverride ? { ...rawAb, pm2_5: DEMO_DENSE_FOG_PRESET.pm2_5, pm10: DEMO_DENSE_FOG_PRESET.pm10, usAqi: DEMO_DENSE_FOG_PRESET.usAqi } : rawAb;

  const useCached = !demoFogOverride && off === 0 && vehicleClass === "hatchback";
  const pa = useCached ? a.physics : computePhysics(a.road, wa, aa, a.blackspot, vehicleClass);
  const pb = useCached ? b.physics : computePhysics(b.road, wb, ab, b.blackspot, vehicleClass);
  const pNearest = t < 0.5 ? pa : pb;

  const pose = poseAtDistance(analysis.polyline, analysis.cumulativeKm, distanceKm);
  const dangerScore = lerp(pa.dangerScore, pb.dangerScore, t);

  return {
    progress: p,
    distanceKm,
    lat: pose.lat,
    lng: pose.lng,
    heading: pose.heading,
    waypointIndex: nearest.index,
    segmentT: t,
    visibility: lerp(wa.visibility, wb.visibility, t),
    rawModelVisibilityM: wa.rawModelVisibilityM != null && wb.rawModelVisibilityM != null
      ? lerp(wa.rawModelVisibilityM, wb.rawModelVisibilityM, t)
      : undefined,
    humidity: lerp(wa.humidity, wb.humidity, t),
    precipitation: lerp(wa.precipitation, wb.precipitation, t),
    temperature: lerp(wa.temperature, wb.temperature, t),
    pm2_5: lerp(aa.pm2_5, ab.pm2_5, t),
    pm10: lerp(aa.pm10, ab.pm10, t),
    usAqi: lerp(aa.usAqi, ab.usAqi, t),
    pm25Source: (t < 0.5 ? aa : ab).pm25Source,
    road: nearest.road,
    blackspot: nearest.blackspot,
    mu: pNearest.mu,
    postedSpeed: pNearest.postedSpeed,
    safeSpeed: lerp(pa.safeSpeed, pb.safeSpeed, t),
    safeHeadway: lerp(pa.safeHeadway, pb.safeHeadway, t),
    stop100: lerp(pa.stop100, pb.stop100, t),
    dangerScore,
    severity: severityFor(dangerScore, nearest.blackspot),
    breakdown: {
      atmosphere: lerp(pa.breakdown.atmosphere, pb.breakdown.atmosphere, t),
      geometry: lerp(pa.breakdown.geometry, pb.breakdown.geometry, t),
      surface: lerp(pa.breakdown.surface, pb.breakdown.surface, t),
      blackspot: lerp(pa.breakdown.blackspot, pb.breakdown.blackspot, t),
    },
    observedAt: (t < 0.5 ? wa : wb).observedAt,
  };
}

export function formatDuration(sec: number): string {
  const m = Math.round(sec / 60);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return h > 0 ? `${h}h ${mm.toString().padStart(2, "0")}m` : `${mm}m`;
}

export function formatClock(date: Date): string {
  return date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function titleCase(s: string): string {
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
