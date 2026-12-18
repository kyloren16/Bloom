import type { LatLng, RoadMeta, RouteStepHint } from "@/types";
import { distanceToPolylineKm } from "@/utils/geo";

const MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

const HIGHWAY_FILTER =
  '"highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|motorway_link|trunk_link|primary_link|secondary_link)$"';

const SEARCH_RADIUS_M = 120;
const MAX_MATCH_KM = 0.18;
const MIRROR_TIMEOUT_MS = 2_000;
export const OVERPASS_BUDGET_MS = 6_500;

const CLASS_SPEED: Record<string, number> = {
  motorway: 100,
  trunk: 80,
  primary: 70,
  secondary: 60,
  tertiary: 50,
  unclassified: 50,
  motorway_link: 60,
  trunk_link: 50,
  primary_link: 50,
  secondary_link: 40,
};

interface OverpassWay {
  type: "way";
  id: number;
  tags?: Record<string, string>;
  geometry?: Array<{ lat: number; lon: number }>;
}

interface OverpassResponse {
  elements?: OverpassWay[];
  remark?: string;
}

const parseNum = (v: string | undefined): number | null => {
  if (!v) return null;
  const m = v.match(/[\d.]+/);
  return m ? parseFloat(m[0]) : null;
};

const parseMaxspeed = (v: string | undefined, cls: string): number => {
  const n = parseNum(v);
  if (n && n > 10) return v?.includes("mph") ? n * 1.609 : n;
  return CLASS_SPEED[cls] ?? 50;
};

export function wayToRoadMeta(way: OverpassWay): RoadMeta {
  const t = way.tags ?? {};
  const cls = t.highway ?? "unclassified";
  const oneway = t.oneway === "yes" || t.oneway === "1" || cls === "motorway" || cls === "motorway_link";
  const dualCarriageway = t.dual_carriageway === "yes" || oneway;
  const lanesTag = parseNum(t.lanes);
  const defaultLanes = cls === "motorway" ? 3 : cls === "trunk" ? 2 : 2;
  const lanes = lanesTag && lanesTag > 0 ? Math.round(lanesTag) : defaultLanes;
  // on an undivided two-way road OSM `lanes` counts both directions
  const perSide = dualCarriageway ? lanes : Math.max(1, Math.round(lanes / 2));
  const widthTag = parseNum(t.width);
  const width = widthTag && widthTag > 2 ? widthTag : lanes * 3.5; // fallback = lanes × 3.5 m
  return {
    lanes: perSide,
    totalLanes: dualCarriageway ? lanes * 2 : lanes,
    width,
    surface: t.surface ?? "asphalt",
    smoothness: t.smoothness ?? "good",
    highwayType: cls,
    name: t.name ?? t["name:en"] ?? "",
    ref: t.ref ?? "",
    maxspeed: parseMaxspeed(t.maxspeed, cls),
    divided: dualCarriageway,
    osmWayId: way.id,
    source: "osm",
  };
}

const TRUNK_RE = /\b(nh[-\s]?\d+|ah[-\s]?\d+|highway|gt\s*road|grand\s*trunk|ring\s*road|bypass|marg)\b/i;

/**
 * Gracefully infer lane count, divider status, and width from the route step's highway classification
 * whenever Overpass misses or rate-limits a waypoint:
 *  - motorway → 6 lanes divided (3 per side, 10.5 m carriageway, 100 km/h)
 *  - trunk    → 4 lanes divided (2 per side, 7.0 m carriageway, 80 km/h)
 *  - primary  → 2 lanes undivided (1 per side, 7.0 m carriageway, 60 km/h)
 */
export function inferRoadFromHint(distanceKm: number, hints: RouteStepHint[]): RoadMeta {
  let matched: RouteStepHint | undefined;
  for (const h of hints) {
    if (distanceKm >= h.startKm - 0.1 && distanceKm <= h.endKm + 0.1) {
      matched = h;
      break;
    }
  }
  // If we landed on a tiny/unnamed toll plaza or via-point split, inherit the dominant highway step within ±5 km
  const isShortOrUnnamed = !matched || (matched.endKm - matched.startKm < 1.5 && !matched.name && !matched.ref);
  if (isShortOrUnnamed && hints.length > 0) {
    let bestSpan = -1;
    for (const h of hints) {
      const span = h.endKm - h.startKm;
      const dist = distanceKm < h.startKm ? h.startKm - distanceKm : distanceKm > h.endKm ? distanceKm - h.endKm : 0;
      if (dist <= 5 && span > bestSpan) {
        bestSpan = span;
        matched = h;
      }
    }
  }
  if (!matched && hints.length > 0) {
    matched = hints[hints.length - 1];
  }

  const name = matched?.name ?? "";
  const ref = matched?.ref ?? "";
  const text = `${name} ${ref}`;
  const speed = matched?.speedKmh ?? 55;

  if (matched?.isMotorway || speed >= 80 || /expressway|expy/i.test(text)) {
    const isConcrete = /yamuna/i.test(text);
    return {
      lanes: 3,
      totalLanes: 6,
      width: 10.5,
      surface: isConcrete ? "concrete" : "asphalt",
      smoothness: "good",
      highwayType: "motorway",
      name: name || "Expressway",
      ref,
      maxspeed: 100,
      divided: true,
      osmWayId: null,
      source: "inferred",
    };
  }

  if (TRUNK_RE.test(text) || speed >= 56 || matched?.isToll) {
    return {
      lanes: 2,
      totalLanes: 4,
      width: 7.0,
      surface: "asphalt",
      smoothness: "good",
      highwayType: "trunk",
      name: name || "National Highway",
      ref,
      maxspeed: 80,
      divided: true,
      osmWayId: null,
      source: "inferred",
    };
  }

  return {
    lanes: 1,
    totalLanes: 2,
    width: 7.0,
    surface: "asphalt",
    smoothness: "intermediate",
    highwayType: "primary",
    name: name || "Primary arterial",
    ref,
    maxspeed: 60,
    divided: false,
    osmWayId: null,
    source: "inferred",
  };
}

async function queryOverpass(ql: string, signal?: AbortSignal): Promise<OverpassWay[]> {
  let lastErr: Error | null = null;
  for (const mirror of MIRRORS) {
    if (signal?.aborted) throw signal.reason;
    const mirrorTimeout = AbortSignal.timeout(MIRROR_TIMEOUT_MS);
    const requestSignal = signal ? AbortSignal.any([signal, mirrorTimeout]) : mirrorTimeout;
    try {
      const res = await fetch(mirror, {
        method: "POST",
        signal: requestSignal,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: `data=${encodeURIComponent(ql)}`,
      });
      if (!res.ok) throw new Error(`Overpass ${new URL(mirror).host} HTTP ${res.status}`);
      const json = (await res.json()) as OverpassResponse;
      if (!json.elements) throw new Error(json.remark ?? "Overpass returned no elements");
      return json.elements.filter((e) => e.type === "way");
    } catch (e) {
      if (signal?.aborted) throw e;
      lastErr = e as Error;
    }
  }
  throw lastErr ?? new Error("Overpass unavailable");
}

export interface SampleWithDist extends LatLng {
  distanceKm: number;
}

/**
 * Road geometry for every waypoint: union query per 24 waypoints with 120 m radius
 * (`way(around:120,lat,lng)[highway]`), matched to nearest carriageway by point-to-segment distance.
 * Remaining gaps interpolate from an adjacent OSM way (within 15 km) or infer cleanly from route step class.
 */
export async function fetchRoadMetaBatch(
  points: SampleWithDist[],
  stepHints: RouteStepHint[],
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
  budgetMs = OVERPASS_BUDGET_MS,
): Promise<RoadMeta[]> {
  const CHUNK = 24;
  const chunks: SampleWithDist[][] = [];
  for (let i = 0; i < points.length; i += CHUNK) chunks.push(points.slice(i, i + CHUNK));

  const results: Array<RoadMeta | null> = new Array(points.length).fill(null);
  let done = 0;
  onProgress?.(0, chunks.length);
  const budgetSignal = AbortSignal.timeout(budgetMs);
  const requestSignal = signal ? AbortSignal.any([signal, budgetSignal]) : budgetSignal;

  for (let c = 0; c < chunks.length; c++) {
    if (signal?.aborted) throw signal.reason;
    if (budgetSignal.aborted) break;
    const chunk = chunks[c];
    const ql =
      `[out:json][timeout:30];(` +
      chunk
        .map((p) => `way(around:${SEARCH_RADIUS_M},${p.lat.toFixed(5)},${p.lng.toFixed(5)})[${HIGHWAY_FILTER}];`)
        .join("") +
      `);out tags geom qt;`;
    try {
      const ways = await queryOverpass(ql, requestSignal);
      const geoms = ways.map((w) => (w.geometry ?? []).map((g) => ({ lat: g.lat, lng: g.lon })));

      chunk.forEach((p, k) => {
        let best: OverpassWay | null = null;
        let bestScore = Infinity;
        ways.forEach((w, wi) => {
          const d = distanceToPolylineKm(p, geoms[wi]);
          if (d > MAX_MATCH_KM) return;
          const cls = w.tags?.highway ?? "";
          const penalty = cls.endsWith("_link") ? 0.06 : cls === "unclassified" ? 0.05 : cls === "tertiary" ? 0.03 : 0;
          const score = d + penalty;
          if (score < bestScore) {
            bestScore = score;
            best = w;
          }
        });
        if (best) results[c * CHUNK + k] = wayToRoadMeta(best);
      });
    } catch (e) {
      if (signal?.aborted) throw e;
      // Leave this chunk null so neighbouring interpolation / highway-class inference fills it below.
    }

    done++;
    onProgress?.(done, chunks.length);
    if (budgetSignal.aborted) break;
  }

  // Fill gaps: first interpolate from a nearby live OSM match (≤ 3 waypoints / 15 km),
  // otherwise gracefully infer from route step highway class.
  const finalMeta: RoadMeta[] = new Array(points.length);
  for (let i = 0; i < results.length; i++) {
    if (results[i]) {
      finalMeta[i] = results[i]!;
      continue;
    }
    let neighbour: RoadMeta | null = null;
    for (let r = 1; r <= 3; r++) {
      const left = results[i - r];
      const right = results[i + r];
      if (left?.source === "osm") {
        neighbour = left;
        break;
      }
      if (right?.source === "osm") {
        neighbour = right;
        break;
      }
    }
    finalMeta[i] = neighbour
      ? { ...neighbour, source: "interpolated" }
      : inferRoadFromHint(points[i].distanceKm, stepHints);
  }
  return finalMeta;
}
