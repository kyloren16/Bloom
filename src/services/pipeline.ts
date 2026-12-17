import type { ApiName, ApiStatus, LatLng, Place, PipelineStage, RouteAnalysis, Waypoint } from "@/types";
import { nearestBlackspot } from "@/services/blackspots";
import { fetchAirBatch, fetchWeatherBatch } from "@/services/openMeteo";
import { fetchRoadMetaBatch, inferRoadFromHint } from "@/services/overpass";
import { fetchRoute } from "@/services/routing";
import { cumulativeDistances, sampleRoute } from "@/utils/geo";
import { computePhysics } from "@/utils/physics";

export const SAMPLE_STEP_KM = 5;

export interface PipelineHooks {
  stage: (stage: PipelineStage, message: string) => void;
  health: (api: ApiName, status: ApiStatus, detail?: string) => void;
}

let analysisCounter = 0;

/**
 * Live analysis pipeline:
 *  route (Google Routes / OSRM w/ steps) → 5 km sampling → Open-Meteo 24h weather + air (batched)
 *  ∥ Overpass road metadata (120 m radius, class fallback) → MoRTH blackspot lookup → physics & ETA.
 */
export async function runPipeline(
  origin: Place,
  destination: Place,
  via: LatLng[] | undefined,
  hooks: PipelineHooks,
  signal?: AbortSignal,
): Promise<RouteAnalysis> {
  hooks.stage("routing", "Computing drive route · Google Routes API computeRoutes");
  hooks.health("routing", "loading");
  const route = await fetchRoute(origin, destination, via, signal, (reason) =>
    hooks.health("routing", "fallback", `Google Routes unavailable (${reason}) → OSRM live router`),
  );
  hooks.health(
    "routing",
    route.provider === "google" ? "ok" : "fallback",
    route.provider === "google" ? "Google Routes API" : "OSRM live router",
  );

  hooks.stage("sampling", `Decoded ${route.polyline.length} vertices · sampling every ${SAMPLE_STEP_KM} km`);
  const cumulativeKm = cumulativeDistances(route.polyline);
  const samples = sampleRoute(route.polyline, cumulativeKm, SAMPLE_STEP_KM);

  hooks.stage("atmosphere", `Open-Meteo 24h visibility + PM2.5 batch for ${samples.length} waypoints`);
  hooks.health("weather", "loading");
  hooks.health("air", "loading");
  hooks.health("osm", "loading");

  const weatherP = fetchWeatherBatch(samples, signal).then(
    (w) => (hooks.health("weather", "ok", "24h hourly forecast"), w),
    (e: Error) => {
      hooks.health("weather", "error", e.message);
      throw e;
    },
  );
  const airP = fetchAirBatch(samples, signal).then(
    (a) => (hooks.health("air", "ok", "Current + 24h CAMS"), a),
    (e: Error) => {
      hooks.health("air", "error", e.message);
      throw e;
    },
  );
  const roadP = fetchRoadMetaBatch(
    samples,
    route.stepHints,
    (done, total) => hooks.stage("road", `Overpass OSM road geometry (120 m) · chunk ${done}/${total}`),
    signal,
  ).then(
    (r) => {
      const osmCount = r.filter((x) => x.source === "osm").length;
      const interpCount = r.filter((x) => x.source === "interpolated").length;
      if (osmCount > 0) {
        hooks.health("osm", "ok", `${osmCount} live · ${interpCount} neighbour · ${r.length - osmCount - interpCount} class-estimated`);
      } else {
        hooks.health("osm", "fallback", "Estimated from route highway class");
      }
      return r;
    },
    (e: Error) => {
      if (signal?.aborted) throw e;
      hooks.health("osm", "fallback", `Overpass unavailable — estimated from highway class`);
      return samples.map((s) => inferRoadFromHint(s.distanceKm, route.stepHints));
    },
  );

  const [weatherBatch, airBatch, roads] = await Promise.all([weatherP, airP, roadP]);

  hooks.stage("physics", "Stopping-distance physics & 24h composite danger scoring");
  const waypoints: Waypoint[] = samples.map((s, i) => {
    const blackspot = nearestBlackspot(s, 10);
    const weather = weatherBatch.current[i];
    const air = airBatch.current[i];
    const physics = computePhysics(roads[i], weather, air, blackspot);
    return {
      index: i,
      lat: s.lat,
      lng: s.lng,
      distanceKm: s.distanceKm,
      heading: s.heading,
      weather,
      air,
      weatherHourly: weatherBatch.hourly[i],
      airHourly: airBatch.hourly[i],
      road: roads[i],
      blackspot,
      physics,
    };
  });

  // Smog-adjusted ETA at offset = 0
  const baselineKmh = route.distanceKm / Math.max(0.1, route.baselineDurationSec / 3600);
  let safeDurationSec = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const seg = waypoints[i + 1].distanceKm - waypoints[i].distanceKm;
    const v = Math.max(12, Math.min(baselineKmh, waypoints[i].physics.safeSpeed));
    safeDurationSec += (seg / v) * 3600;
  }
  safeDurationSec = Math.max(route.baselineDurationSec, safeDurationSec);

  let worstIndex = 0;
  let meanDanger = 0;
  waypoints.forEach((w) => {
    meanDanger += w.physics.dangerScore;
    if (w.physics.dangerScore > waypoints[worstIndex].physics.dangerScore) worstIndex = w.index;
  });
  meanDanger /= Math.max(1, waypoints.length);

  hooks.stage("done", `Analyzed ${waypoints.length} live waypoints · 24h forecast ready`);
  return {
    ...route,
    id: ++analysisCounter,
    originLabel: origin.label,
    destinationLabel: destination.label,
    cumulativeKm,
    waypoints,
    hourlyTimestamps: weatherBatch.timestampsMs,
    safeDurationSec,
    worstIndex,
    meanDanger,
    analyzedAt: new Date().toISOString(),
  };
}
