import tollRaw from "@/data/toll_plazas.json";
import type { Blackspot, LatLng, RouteAnalysis, TollPlaza, VehicleClass } from "@/types";
import { haversineKm, slicePolyline } from "@/utils/geo";
import { buildRouteSnapshot } from "@/utils/forecastOptimizer";
import { dangerColor } from "@/utils/physics";

export { FIT_EVENT, MAP_PADDING, RECENTER_EVENT } from "@/utils/layout";

export interface DangerSegment {
  path: LatLng[];
  color: string;
  score: number;
}

export interface FogCloudPoint {
  lat: number;
  lng: number;
  score: number;
  visibility: number;
  pm2_5: number;
  radiusM: number;
}

const ALL_TOLLS = tollRaw as TollPlaza[];

/** Route split into 5 km waypoint segments, coloured by the active forecast hour & vehicle class. */
export function buildDangerSegments(
  a: RouteAnalysis,
  hourOffset = 0,
  vehicleClass: VehicleClass = "hatchback",
): DangerSegment[] {
  const snap = buildRouteSnapshot(a, hourOffset, vehicleClass);
  const segs: DangerSegment[] = [];
  for (let i = 0; i < snap.waypoints.length - 1; i++) {
    const w0 = snap.waypoints[i];
    const w1 = snap.waypoints[i + 1];
    const score = (w0.physics.dangerScore + w1.physics.dangerScore) / 2;
    segs.push({
      path: slicePolyline(a.polyline, a.cumulativeKm, w0.waypoint.distanceKm, w1.waypoint.distanceKm),
      color: dangerColor(score),
      score,
    });
  }
  return segs;
}

/** Waypoints with Danger Score > 60 (for subtle radial fog/smog cloud overlays on the 2D map). */
export function buildFogClouds(
  a: RouteAnalysis,
  hourOffset = 0,
  vehicleClass: VehicleClass = "hatchback",
  threshold = 60,
): FogCloudPoint[] {
  const snap = buildRouteSnapshot(a, hourOffset, vehicleClass);
  return snap.waypoints
    .filter((ew) => ew.physics.dangerScore > threshold)
    .map((ew) => ({
      lat: ew.waypoint.lat,
      lng: ew.waypoint.lng,
      score: ew.physics.dangerScore,
      visibility: ew.visibility,
      pm2_5: ew.pm2_5,
      radiusM: 4500 + ((ew.physics.dangerScore - threshold) / 40) * 5500,
    }));
}

/** Unique MoRTH blackspots lying within `maxKm` of any sampled waypoint. */
export function routeBlackspots(a: RouteAnalysis, maxKm = 3.5): Blackspot[] {
  const seen = new Map<string, Blackspot>();
  for (const w of a.waypoints) {
    if (w.blackspot && w.blackspot.distanceKm <= maxKm) seen.set(w.blackspot.spot.id, w.blackspot.spot);
  }
  return [...seen.values()];
}

/** Major toll plazas across North India (or near the active route). */
export function allTollPlazas(): TollPlaza[] {
  return ALL_TOLLS;
}

export function routeTollPlazas(a: RouteAnalysis, maxKm = 12): TollPlaza[] {
  return ALL_TOLLS.filter((tp) => a.waypoints.some((w) => haversineKm(w, tp) <= maxKm));
}
