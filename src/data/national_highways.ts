import nhRaw from "@/data/national_highways.json";
import type { RoadMeta } from "@/types";

export interface NhCorridorSpec {
  nh: string;
  name: string;
  lanes: number;
  totalLanes: number;
  width: number;
  divided: boolean;
  maxspeed: number;
  surface: string;
  smoothness: string;
  points: Array<[number, number]>; // [lat, lng]
}

export interface NhSegmentProperties {
  id: string;
  nh: string;
  name: string;
  lanes: number;
  totalLanes: number;
  width: number;
  divided: boolean;
  maxspeed: number;
  surface: string;
  smoothness: string;
  midLat: number;
  midLng: number;
  // Hydrated telemetry fields (updated dynamically once command grid resolves)
  h3Res4: string;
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
  roadAttributesSource?: "source" | "inferred";
}

export interface NhFeature {
  type: "Feature";
  id?: number;
  properties: NhSegmentProperties;
  geometry: {
    type: "LineString";
    coordinates: Array<[number, number]>;
  };
}

export interface NhFeatureCollection {
  type: "FeatureCollection";
  features: NhFeature[];
}

export const NH_CORRIDORS: NhCorridorSpec[] = nhRaw.corridors as NhCorridorSpec[];

/** Default spatial cell key matching backend coarse fallback when h3Res4 is hydrated. */
export function coarseGridKey(lat: number, lng: number): string {
  return `cell:${Math.round(lat * 2) / 2}:${Math.round(lng * 2) / 2}`;
}

export function corridorToRoadMeta(c: Pick<NhSegmentProperties, "nh" | "name" | "lanes" | "totalLanes" | "width" | "divided" | "maxspeed" | "surface" | "smoothness">): RoadMeta {
  return {
    lanes: c.lanes,
    totalLanes: c.totalLanes,
    width: c.width,
    surface: c.surface,
    smoothness: c.smoothness,
    highwayType: /expy|expressway/i.test(c.nh) ? "motorway" : "trunk",
    name: c.name,
    ref: c.nh,
    maxspeed: c.maxspeed,
    divided: c.divided,
    osmWayId: null,
    source: "inferred",
  };
}

/**
 * Build GeoJSON LineString segments across all Indian NH corridors.
 * Splitting corridors into consecutive city-to-city segments allows per-segment
 * GPU data-driven coloring via MapLibre expressions with zero extra geometry allocation.
 */
export function buildBaseNhGeoJson(): NhFeatureCollection {
  const features: NhFeature[] = [];

  for (const c of NH_CORRIDORS) {
    for (let i = 0; i < c.points.length - 1; i++) {
      const [lat1, lng1] = c.points[i];
      const [lat2, lng2] = c.points[i + 1];
      const midLat = Number(((lat1 + lat2) / 2).toFixed(4));
      const midLng = Number(((lng1 + lng2) / 2).toFixed(4));
      const id = `${c.nh.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${i}`;

      features.push({
        type: "Feature",
        id: features.length + 1,
        properties: {
          id,
          nh: c.nh,
          name: c.name,
          lanes: c.lanes,
          totalLanes: c.totalLanes,
          width: c.width,
          divided: c.divided,
          maxspeed: c.maxspeed,
          surface: c.surface,
          smoothness: c.smoothness,
          midLat,
          midLng,
          h3Res4: coarseGridKey(midLat, midLng),
          visibilityM: 3200,
          pm2_5: 55,
          pm10: 85,
          humidity: 58,
          temperature: 22,
          precipitation: 0,
          dangerScore: 18,
          safeSpeedKmh: c.maxspeed,
          mu: 0.7,
          airSource: "hydrating",
        },
        geometry: {
          type: "LineString",
          coordinates: [
            [lng1, lat1],
            [lng2, lat2],
          ],
        },
      });
    }
  }

  return {
    type: "FeatureCollection",
    features,
  };
}

/** Pick representative corridor midpoints across India for fast single/batched Open-Meteo sampling. */
export function getNhSampleAnchors(): Array<{ id: string; nh: string; name: string; lat: number; lng: number }> {
  const seen = new Set<string>();
  const out: Array<{ id: string; nh: string; name: string; lat: number; lng: number }> = [];
  for (const c of NH_CORRIDORS) {
    for (let i = 0; i < c.points.length - 1; i++) {
      const [lat1, lng1] = c.points[i];
      const [lat2, lng2] = c.points[i + 1];
      const lat = Number(((lat1 + lat2) / 2).toFixed(4));
      const lng = Number(((lng1 + lng2) / 2).toFixed(4));
      // Cluster within ~1.4 deg (~150 km) to stay well within Open-Meteo batch rate limits
      const key = `${Math.round(lat / 1.4)}:${Math.round(lng / 1.4)}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({
          id: `${c.nh.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${i}`,
          nh: c.nh,
          name: c.name,
          lat,
          lng,
        });
      }
    }
  }
  return out;
}
