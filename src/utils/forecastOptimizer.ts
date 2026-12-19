import type {
  ChecklistItem,
  DangerZone,
  HourlyForecastPoint,
  PhysicsResult,
  RouteAnalysis,
  VehicleClass,
  Waypoint,
} from "@/types";
import { computePhysics, stoppingDistanceM, VEHICLE_SPECS } from "@/utils/physics";

export interface EffectiveWaypoint {
  waypoint: Waypoint;
  visibility: number;
  humidity: number;
  precipitation: number;
  temperature: number;
  observedAt: string;
  pm2_5: number;
  pm10: number;
  usAqi: number;
  physics: PhysicsResult;
}

export interface RouteSnapshot {
  offset: number;
  timestampMs: number;
  waypoints: EffectiveWaypoint[];
  safeDurationSec: number;
  bufferMin: number;
  worstIndex: number;
  meanDanger: number;
  worstDanger: number;
  minVisibility: number;
  peakPm25: number;
  meanPm25: number;
  maxHumidity: number;
}

export function clampOffset(analysis: RouteAnalysis, offset: number): number {
  const max = Math.max(0, analysis.hourlyTimestamps.length - 1);
  return Math.min(max, Math.max(0, Math.round(offset)));
}

export function formatHourClock(tsMs: number): string {
  return new Date(tsMs).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  }).replace(/am|pm/i, (m) => m.toUpperCase());
}

export function formatShortHour(tsMs: number, offset: number): string {
  if (offset === 0) return "Now";
  const d = new Date(tsMs);
  const h = d.toLocaleTimeString("en-IN", { hour: "numeric", hour12: true, timeZone: "Asia/Kolkata" });
  return h.replace(/\s+/g, "").toUpperCase();
}

/** Evaluate every waypoint at a specific departure hour offset (0..24) and vehicle class. */
export function buildRouteSnapshot(
  analysis: RouteAnalysis,
  hourOffset: number,
  vehicleClass: VehicleClass = "hatchback",
): RouteSnapshot {
  const off = clampOffset(analysis, hourOffset);
  const baselineKmh = analysis.distanceKm / Math.max(0.1, analysis.baselineDurationSec / 3600);
  const waypoints: EffectiveWaypoint[] = analysis.waypoints.map((w) => {
    const weather = w.weatherHourly[off] ?? w.weather;
    const air = w.airHourly[off] ?? w.air;
    const physics = computePhysics(w.road, weather, air, w.blackspot, vehicleClass);
    return {
      waypoint: w,
      visibility: weather.visibility,
      humidity: weather.humidity,
      precipitation: weather.precipitation,
      temperature: weather.temperature,
      observedAt: weather.observedAt,
      pm2_5: air.pm2_5,
      pm10: air.pm10,
      usAqi: air.usAqi,
      physics,
    };
  });

  let safeDurationSec = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const segKm = waypoints[i + 1].waypoint.distanceKm - waypoints[i].waypoint.distanceKm;
    const v = Math.max(12, Math.min(baselineKmh, waypoints[i].physics.safeSpeed));
    safeDurationSec += (segKm / v) * 3600;
  }
  safeDurationSec = Math.max(analysis.baselineDurationSec, safeDurationSec);

  let worstIndex = 0;
  let sumDanger = 0;
  let minVisibility = Infinity;
  let peakPm25 = 0;
  let sumPm25 = 0;
  let maxHumidity = 0;
  waypoints.forEach((ew, idx) => {
    const d = ew.physics.dangerScore;
    sumDanger += d;
    if (d > waypoints[worstIndex].physics.dangerScore) worstIndex = idx;
    if (ew.visibility < minVisibility) minVisibility = ew.visibility;
    if (ew.pm2_5 > peakPm25) peakPm25 = ew.pm2_5;
    sumPm25 += ew.pm2_5;
    if (ew.humidity > maxHumidity) maxHumidity = ew.humidity;
  });

  const n = Math.max(1, waypoints.length);
  return {
    offset: off,
    timestampMs: analysis.hourlyTimestamps[off] ?? Date.now() + off * 3600_000,
    waypoints,
    safeDurationSec,
    bufferMin: Math.round((safeDurationSec - analysis.baselineDurationSec) / 60),
    worstIndex,
    meanDanger: Math.round(sumDanger / n),
    worstDanger: waypoints[worstIndex]?.physics.dangerScore ?? 0,
    minVisibility: Number.isFinite(minVisibility) ? minVisibility : 10000,
    peakPm25,
    meanPm25: sumPm25 / n,
    maxHumidity,
  };
}

export interface DepartureAnalysis {
  hours: HourlyForecastPoint[];
  now: HourlyForecastPoint;
  optimal: HourlyForecastPoint;
  dangerDrop: number;
  timeSavedMin: number;
}

/** Compute the full 24-hour departure curve and identify the lowest-risk departure window. */
export function computeDepartureCurve(
  analysis: RouteAnalysis,
  vehicleClass: VehicleClass = "hatchback",
): DepartureAnalysis {
  const count = Math.max(1, analysis.hourlyTimestamps.length);
  const hours: HourlyForecastPoint[] = [];
  for (let off = 0; off < count; off++) {
    const snap = buildRouteSnapshot(analysis, off, vehicleClass);
    const worst = snap.waypoints[snap.worstIndex]?.waypoint;
    hours.push({
      offset: off,
      timestampMs: snap.timestampMs,
      clockLabel: off === 0 ? `Now (${formatHourClock(snap.timestampMs)})` : formatHourClock(snap.timestampMs),
      shortHour: formatShortHour(snap.timestampMs, off),
      meanDanger: snap.meanDanger,
      worstDanger: snap.worstDanger,
      minVisibility: snap.minVisibility,
      meanPm25: snap.meanPm25,
      maxHumidity: snap.maxHumidity,
      safeDurationSec: snap.safeDurationSec,
      bufferMin: snap.bufferMin,
      worstSegment: worst ? { name: worst.road.ref || worst.road.name, distanceKm: worst.distanceKm } : undefined,
    });
  }

  // Optimal window minimizes composite (65% worst-segment risk + 35% mean danger), tie-breaking by earlier ETA/offset
  let optimal = hours[0];
  let bestScore = Infinity;
  for (const h of hours) {
    const cost = h.worstDanger * 0.65 + h.meanDanger * 0.35 + h.bufferMin * 0.08;
    if (cost < bestScore - 0.01) {
      bestScore = cost;
      optimal = h;
    }
  }

  const now = hours[0];
  const dangerDrop = Math.max(0, now.worstDanger - optimal.worstDanger);
  const timeSavedMin = Math.max(0, Math.round((now.safeDurationSec - optimal.safeDurationSec) / 60));
  return { hours, now, optimal, dangerDrop, timeSavedMin };
}

/** Extract top 3 highest-risk non-adjacent waypoints (separated by at least `minGapKm`). */
export function extractTopDangerZones(snapshot: RouteSnapshot, count = 3, minGapKm = 15): DangerZone[] {
  const sorted = [...snapshot.waypoints].sort((a, b) => {
    if (b.physics.dangerScore !== a.physics.dangerScore) return b.physics.dangerScore - a.physics.dangerScore;
    return a.visibility - b.visibility;
  });

  const picked: EffectiveWaypoint[] = [];
  for (const ew of sorted) {
    if (picked.length >= count) break;
    const farEnough = picked.every((p) => Math.abs(p.waypoint.distanceKm - ew.waypoint.distanceKm) >= minGapKm);
    if (farEnough) picked.push(ew);
  }
  // If the route is very short, relax gap requirement so we still show up to `count` zones
  if (picked.length < count) {
    for (const ew of sorted) {
      if (picked.length >= count) break;
      if (!picked.includes(ew)) picked.push(ew);
    }
  }

  return picked.map((ew, i) => ({
    rank: i + 1,
    waypointIndex: ew.waypoint.index,
    distanceKm: ew.waypoint.distanceKm,
    lat: ew.waypoint.lat,
    lng: ew.waypoint.lng,
    dangerScore: ew.physics.dangerScore,
    severity: ew.physics.severity,
    visibility: ew.visibility,
    pm2_5: ew.pm2_5,
    humidity: ew.humidity,
    safeSpeed: ew.physics.safeSpeed,
    road: ew.waypoint.road,
    blackspot: ew.waypoint.blackspot,
  }));
}

/** Generate dynamic, condition-specific driver setup checklist items from the worst segment & corridor forecast. */
export function buildDriverChecklist(snapshot: RouteSnapshot, vehicleClass: VehicleClass): ChecklistItem[] {
  const worst = snapshot.waypoints[snapshot.worstIndex];
  if (!worst) return [];
  const vis = snapshot.minVisibility;
  const pm = snapshot.peakPm25;
  const hum = snapshot.maxHumidity;
  const spec = VEHICLE_SPECS[vehicleClass];
  const postedStop = stoppingDistanceM(worst.physics.postedSpeed, worst.physics.mu);
  const speedCeiling = Math.floor(worst.physics.safeSpeed);
  const modeledStop = stoppingDistanceM(speedCeiling, worst.physics.mu);
  const items: ChecklistItem[] = [];

  // 1. Headlight mode
  if (vis < 250) {
    items.push({
      id: "headlight",
      title: "Headlight setup",
      recommendation: "Use Yellow Fog Lamps (3000K)",
      detail: `Minimum visibility drops to ${Math.round(vis)} m. Avoid high beams — cool 6000K glare bounces off dense droplets and hides vehicles ahead.`,
      level: "danger",
      actionLabel: "Apply in 3D",
      applyHeadlight: "fog",
    });
  } else if (vis < 1200) {
    items.push({
      id: "headlight",
      title: "Headlight setup",
      recommendation: "Use Low Beam + rear fog lamp",
      detail: `Haze narrows visibility to ${Math.round(vis)} m near km ${worst.waypoint.distanceKm.toFixed(0)}. Keep low beams angled down on lane lines.`,
      level: "warn",
      actionLabel: "Apply in 3D",
      applyHeadlight: "low",
    });
  } else {
    items.push({
      id: "headlight",
      title: "Headlight setup",
      recommendation: "Standard Low Beam sufficient",
      detail: `Visibility stays above ${(vis / 1000).toFixed(1)} km along the corridor. Dip high beams on approach to oncoming traffic.`,
      level: "safe",
      actionLabel: "Apply in 3D",
      applyHeadlight: "low",
    });
  }

  // 2. Modeled speed ceiling
  items.push({
    id: "speed",
    title: "Estimated speed ceiling",
    recommendation: `Estimated ceiling of ${speedCeiling} km/h in worst pocket`,
    detail: `For a ${spec.label.toLowerCase()} (μ = ${worst.physics.mu.toFixed(2)}), the modeled stopping distance at ${speedCeiling} km/h is ${Math.ceil(modeledStop)} m. Posted ${Math.round(worst.physics.postedSpeed)} km/h needs ${Math.round(postedStop)} m.`,
    level: worst.physics.safeSpeed < worst.physics.postedSpeed * 0.7 ? "danger" : worst.physics.safeSpeed < worst.physics.postedSpeed ? "warn" : "safe",
  });

  // 3. Rear fog / hazard lamp & lane discipline
  items.push({
    id: "rear-fog",
    title: "Rear fog & lane discipline",
    recommendation: vis < 300 ? "Switch on rear fog lamp — stay off left shoulder" : "Maintain 3-second headway in center lane",
    detail:
      vis < 300
        ? "Avoid driving with hazard flashers continuously on (it masks brake/turn intent). Watch for unlit parked trucks straddling the left shoulder."
        : `Keep at least ${Math.round(worst.physics.safeHeadway)} m spacing behind the lead vehicle; avoid sudden lane changes near toll tapers.`,
    level: vis < 300 ? "warn" : "info",
  });

  // 4. Stopping-distance margin
  const marginAtPosted = vis - postedStop;
  items.push({
    id: "margin",
    title: "Stopping-distance margin",
    recommendation:
      marginAtPosted < 0
        ? `${Math.abs(Math.round(marginAtPosted))} m blind zone at posted speed`
        : `${Math.round(marginAtPosted)} m sight reserve at posted speed`,
    detail:
      marginAtPosted < 0
        ? `At ${Math.round(worst.physics.postedSpeed)} km/h you overdrive your headlights by ${Math.abs(Math.round(marginAtPosted))} m near km ${worst.waypoint.distanceKm.toFixed(0)}.`
        : `Braking distance (${Math.round(postedStop)} m) remains shorter than minimum corridor visibility (${Math.round(vis)} m).`,
    level: marginAtPosted < 0 ? "danger" : marginAtPosted < 80 ? "warn" : "safe",
  });

  // 5. Windshield condensation / defogger
  if (hum >= 85) {
    items.push({
      id: "dewpoint",
      title: "Dewpoint & windshield mist",
      recommendation: "Pre-engage cabin defogger & check wipers",
      detail: `Relative humidity peaks at ${Math.round(hum)}% — rapid interior/exterior glass misting and slick damp asphalt are expected.`,
      level: hum >= 92 ? "danger" : "warn",
      actionLabel: "Enable defogger",
      applyDefogger: true,
    });
  } else {
    items.push({
      id: "air-cabin",
      title: "Cabin air & smog filter",
      recommendation: pm > 150 ? "Switch HVAC to recirculate mode" : "Standard ventilation",
      detail: `Peak PM2.5 along route is ${pm.toFixed(0)} µg/m³${pm > 150 ? " — limit prolonged window-down exposure and eye irritation." : "."}`,
      level: pm > 250 ? "danger" : pm > 150 ? "warn" : "safe",
    });
  }

  // 6. Blackspot vigilance
  const nearbySpots = snapshot.waypoints.filter((ew) => ew.waypoint.blackspot && ew.waypoint.blackspot.distanceKm <= 2.5);
  const uniqueSpots = new Set(nearbySpots.map((ew) => ew.waypoint.blackspot!.spot.id)).size;
  items.push({
    id: "blackspots",
    title: "MoRTH blackspot proximity",
    recommendation: uniqueSpots > 0 ? `${uniqueSpots} indexed blackspot${uniqueSpots > 1 ? "s" : ""} on corridor` : "No close blackspots flagged",
    detail:
      uniqueSpots > 0 && worst.waypoint.blackspot
        ? `Closest to worst segment: ${worst.waypoint.blackspot.spot.name} (${worst.waypoint.blackspot.distanceKm.toFixed(1)} km away) — ${worst.waypoint.blackspot.spot.note}.`
        : "No historical MoRTH accident blackspots within 2.5 km of sampled waypoints.",
    level: uniqueSpots >= 3 ? "danger" : uniqueSpots > 0 ? "warn" : "safe",
  });

  return items;
}
