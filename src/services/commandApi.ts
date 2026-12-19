import {
  buildBaseNhGeoJson,
  corridorToRoadMeta,
  getNhSampleAnchors,
  type NhFeatureCollection,
  type NhSegmentProperties,
} from "@/data/national_highways";
import { nearestBlackspot } from "@/services/blackspots";
import { fetchAirBatch, fetchWeatherBatch } from "@/services/openMeteo";
import { fetchRoadMetaBatch } from "@/services/overpass";
import type { Blackspot, RoadMeta } from "@/types";
import { effectiveVisibilityFor } from "@/utils/atmosphere";
import { haversineKm } from "@/utils/geo";
import { computePhysics } from "@/utils/physics";

const API_BASE = (import.meta.env.VITE_DRISHTI_API_BASE_URL ?? "/api").replace(/\/$/, "");
const NH_GEOJSON_URL = import.meta.env.VITE_NH_GEOJSON_URL?.trim()
  || `${import.meta.env.BASE_URL}nh-national-simplified.geojson`;

export interface NhGridCell {
  h3Res4: string;
  lat: number;
  lng: number;
  visibilityM: number;
  pm2_5: number;
  pm10: number;
  humidity: number;
  temperature: number;
  precipitation: number;
  dangerScore: number;
  safeSpeedKmh: number;
  mu: number;
  airSource: string;
  visibilitySource?: string;
  observedAt?: string;
}

export interface NhCommandAlert {
  id: string;
  nh: string;
  name: string;
  h3Res4: string;
  lat: number;
  lng: number;
  visibilityM: number;
  pm2_5: number;
  dangerScore: number;
  safeSpeedKmh: number;
}

export interface NhCommandPipeline {
  cacheBackend: string;
  cacheHitRate?: number;
  openSearchStatus: string;
  h3Resolution: number;
  cellCount: number;
  syncedAt: string;
  fromCache?: boolean;
  stale?: boolean;
  coverage?: "imported" | "sample_corridors";
  sourceUrl?: string;
  segmentCount?: number;
}

export interface NhCommandGridResponse {
  cells: Record<string, NhGridCell>;
  segmentH3Map: Record<string, string>;
  alerts: NhCommandAlert[];
  pipeline: NhCommandPipeline;
}

export interface NhHydratedCommandData {
  geojson: NhFeatureCollection;
  alerts: NhCommandAlert[];
  pipeline: NhCommandPipeline;
}

export interface NhPointDetails {
  point: { lat: number; lng: number };
  nh: string;
  h3Res4: string;
  h3Res7: string;
  road: (RoadMeta & { lit?: string | null; hazard?: string | null; levelCrossing?: boolean }) | null;
  nearestStation: { name: string; distanceKm: number; aqi: number; pm25DerivedFromAqi?: boolean } | null;
  nearestMetar: { id: string; distanceKm: number; observedAt: string } | null;
  nearestBlackspot: (Blackspot & { distanceKm: number }) | null;
  atmosphere?: { limitingSource?: string; airSource?: string } | null;
}

export interface NhGridStatus {
  phase: "refreshing" | "refresh_failed" | "ready" | "waiting";
  progress: { completedCells: number; totalCells: number } | null;
  syncedAt: string | null;
  nextRefreshAt: string | null;
  cellCount: number;
  segmentCount: number;
  coverage: NhCommandPipeline["coverage"] | null;
  stale: boolean;
}

export interface CorridorTrendPoint {
  timestamp: string;
  count: number;
  meanDangerScore: number | null;
  minVisibilityM: number | null;
  peakPm25: number | null;
}

async function fetchCommandJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE}/command/${path}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!response.ok) throw new Error(`Command API HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

export function fetchNhGridStatus(signal: AbortSignal) {
  return fetchCommandJson<NhGridStatus>("nh-grid/status", signal);
}

export function fetchCorridorTrend(corridorId: string, signal: AbortSignal) {
  const params = new URLSearchParams({ corridorId });
  return fetchCommandJson<{ status: "ok" | "history_unavailable"; trend: CorridorTrendPoint[] }>(`trend?${params}`, signal);
}

function hydrateGeoJson(base: NhFeatureCollection, payload: NhCommandGridResponse): NhFeatureCollection {
  return {
    type: "FeatureCollection",
    features: base.features.map((f) => {
      const p = f.properties;
      const h3Key = payload.segmentH3Map[p.id] ?? p.h3Res4;
      const cell = payload.cells[h3Key];
      if (!cell) return f;
      return {
        ...f,
        properties: {
          ...p,
          h3Res4: h3Key,
          visibilityM: cell.visibilityM,
          pm2_5: cell.pm2_5,
          pm10: cell.pm10,
          humidity: cell.humidity,
          temperature: cell.temperature,
          precipitation: cell.precipitation,
          dangerScore: cell.dangerScore,
          safeSpeedKmh: cell.safeSpeedKmh,
          mu: cell.mu,
          airSource: cell.airSource,
          visibilitySource: cell.visibilitySource,
          observedAt: cell.observedAt,
        },
      };
    }),
  };
}

/**
 * Fetch All-India NH H3 Res-4 telemetry grid from GET /api/command/nh-grid.
 * Gracefully falls back to live browser Open-Meteo sampling across NH corridors when the backend is offline.
 */
export async function fetchNhCommandGrid(signal?: AbortSignal): Promise<NhHydratedCommandData> {
  const sampleGeoJson = buildBaseNhGeoJson();
  const gridRequest = fetch(`${API_BASE}/command/nh-grid`, {
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(7000)]) : AbortSignal.timeout(7000),
  }).then(response => ({ response }), error => ({ error }));
  let baseGeoJson = sampleGeoJson;
  try {
    const downloadTimeout = AbortSignal.timeout(45_000);
    const response = await fetch(NH_GEOJSON_URL, {
      signal: signal ? AbortSignal.any([signal, downloadTimeout]) : downloadTimeout,
    });
    if (!response.ok) throw new Error(`NH geometry HTTP ${response.status}`);
    const collection = await response.json() as NhFeatureCollection;
    if (collection.type !== "FeatureCollection" || !Array.isArray(collection.features) || !collection.features.length) {
      throw new Error("NH geometry response is incomplete");
    }
    baseGeoJson = collection;
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn("Nationwide highway geometry unavailable. Showing sample corridors.", error);
  }

  try {
    const gridResult = await gridRequest;
    if ("error" in gridResult) throw gridResult.error;
    const res = gridResult.response;
    if (res.ok) {
      const payload = (await res.json()) as NhCommandGridResponse;
      if (payload?.cells && Object.keys(payload.cells).length > 0) {
        const matched = baseGeoJson.features.filter((feature) =>
          Boolean(payload.cells[payload.segmentH3Map?.[feature.properties.id] ?? feature.properties.h3Res4]),
        ).length;
        if (matched < baseGeoJson.features.length * 0.9) {
          throw new Error("NH geometry and telemetry grid use different source versions");
        }
        return {
          geojson: hydrateGeoJson(baseGeoJson, payload),
          alerts: payload.alerts ?? [],
          pipeline: payload.pipeline,
        };
      }
    }
  } catch (err) {
    if (signal?.aborted) throw err;
  }

  if (baseGeoJson !== sampleGeoJson) {
    return {
      geojson: baseGeoJson,
      alerts: [],
      pipeline: {
        cacheBackend: "unavailable",
        openSearchStatus: "unavailable",
        h3Resolution: 4,
        cellCount: 0,
        syncedAt: "",
        coverage: "imported",
        segmentCount: baseGeoJson.features.length,
      },
    };
  }

  // Without imported geometry, sample representative corridors directly.
  const anchors = getNhSampleAnchors();
  try {
    const [weather, air] = await Promise.all([
      fetchWeatherBatch(anchors, signal),
      fetchAirBatch(anchors, signal),
    ]);

    const cells: Record<string, NhGridCell> = {};
    const segmentH3Map: Record<string, string> = {};
    const alerts: NhCommandAlert[] = [];

    const features = baseGeoJson.features.map((f) => {
      const p = f.properties;
      let bestIdx = 0;
      let bestDist = Infinity;
      const pt = { lat: p.midLat, lng: p.midLng };
      for (let i = 0; i < anchors.length; i++) {
        const d = haversineKm(pt, anchors[i]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }

      const w = weather.current[bestIdx];
      const a = air.current[bestIdx];
      const effVis = Math.round(effectiveVisibilityFor(w.visibility, a.pm2_5, a.pm10, w.humidity));
      const roadMeta = corridorToRoadMeta(p);
      const bs = nearestBlackspot(pt, 10);
      const phys = computePhysics(roadMeta, { ...w, visibility: effVis }, a, bs, "hatchback");
      const h3Res4 = p.h3Res4;

      segmentH3Map[p.id] = h3Res4;
      cells[h3Res4] = {
        h3Res4,
        lat: p.midLat,
        lng: p.midLng,
        visibilityM: effVis,
        pm2_5: Math.round(a.pm2_5 * 10) / 10,
        pm10: Math.round(a.pm10 * 10) / 10,
        humidity: Math.round(w.humidity),
        temperature: Math.round(w.temperature * 10) / 10,
        precipitation: w.precipitation,
        dangerScore: Math.round(phys.dangerScore),
        safeSpeedKmh: Math.floor(phys.safeSpeed),
        mu: phys.mu,
        airSource: "open_meteo_direct",
      };

      const score = Math.round(phys.dangerScore);
      if ((score >= 42 || a.pm2_5 >= 140 || effVis <= 800) && alerts.length < 18) {
        alerts.push({
          id: `alert-${p.id}`,
          nh: p.nh,
          name: p.name,
          h3Res4,
          lat: p.midLat,
          lng: p.midLng,
          visibilityM: effVis,
          pm2_5: Math.round(a.pm2_5),
          dangerScore: score,
          safeSpeedKmh: Math.floor(phys.safeSpeed),
        });
      }

      return {
        ...f,
        properties: {
          ...p,
          visibilityM: effVis,
          pm2_5: Math.round(a.pm2_5 * 10) / 10,
          pm10: Math.round(a.pm10 * 10) / 10,
          humidity: Math.round(w.humidity),
          temperature: Math.round(w.temperature * 10) / 10,
          precipitation: w.precipitation,
          dangerScore: score,
          safeSpeedKmh: Math.floor(phys.safeSpeed),
          mu: phys.mu,
          airSource: "open_meteo_direct",
        },
      };
    });

    alerts.sort((a, b) => b.dangerScore - a.dangerScore || b.pm2_5 - a.pm2_5);

    return {
      geojson: { type: "FeatureCollection", features },
      alerts: alerts.slice(0, 10),
      pipeline: {
        cacheBackend: "open-meteo-live",
        openSearchStatus: "local-index",
        h3Resolution: 4,
        cellCount: Object.keys(cells).length,
        syncedAt: new Date().toISOString(),
        fromCache: false,
        coverage: "sample_corridors",
        segmentCount: features.length,
      },
    };
  } catch (err) {
    if (signal?.aborted) throw err;
    // Last-resort offline baseline if both backend & Open-Meteo fail
    return {
      geojson: baseGeoJson,
      alerts: [],
      pipeline: {
        cacheBackend: "offline-baseline",
        openSearchStatus: "local-index",
        h3Resolution: 4,
        cellCount: baseGeoJson.features.length,
        syncedAt: new Date().toISOString(),
        fromCache: false,
        coverage: "sample_corridors",
        segmentCount: baseGeoJson.features.length,
      },
    };
  }
}

/**
 * Stage 2 click hydration: GET /api/command/point?lat=...&lng=...&nh=...
 * Falls back to direct browser Overpass + local MoRTH blackspot spatial index if backend is offline.
 */
export async function fetchNhPointDetails(
  lat: number,
  lng: number,
  nh: string,
  fallbackProps: NhSegmentProperties,
  signal?: AbortSignal,
): Promise<NhPointDetails> {
  try {
    const qs = new URLSearchParams({ lat: lat.toFixed(5), lng: lng.toFixed(5), nh });
    const res = await fetch(`${API_BASE}/command/point?${qs.toString()}`, {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(6000)]) : AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const json = (await res.json()) as NhPointDetails;
      if (json && json.point) return json;
    }
  } catch (err) {
    if (signal?.aborted) throw err;
  }

  const pt = { lat, lng, distanceKm: 0 };
  const bs = nearestBlackspot(pt, 35);
  let road: RoadMeta = corridorToRoadMeta(fallbackProps);
  try {
    const roads = await fetchRoadMetaBatch(
      [{ lat, lng, distanceKm: 0 }],
      [
        {
          startKm: 0,
          endKm: 10,
          name: fallbackProps.name,
          ref: nh,
          speedKmh: fallbackProps.maxspeed,
          isMotorway: /expy|expressway/i.test(nh),
          isToll: false,
        },
      ],
      undefined,
      signal,
    );
    if (roads[0]) road = roads[0];
  } catch {
    // Keep corridor-inferred road metadata
  }

  return {
    point: { lat, lng },
    nh,
    h3Res4: fallbackProps.h3Res4,
    h3Res7: `h3r7:${lat.toFixed(2)}:${lng.toFixed(2)}`,
    road,
    nearestStation: null,
    nearestMetar: null,
    nearestBlackspot: bs ? { ...bs.spot, locationAccuracy: "approximate_centroid", distanceKm: Math.round(bs.distanceKm * 10) / 10 } : null,
  };
}
