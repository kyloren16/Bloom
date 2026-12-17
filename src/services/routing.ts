import type { LatLng, RouteResult, RouteStepHint } from "@/types";
import { cumulativeDistances, decodePolyline } from "@/utils/geo";

export const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? "").trim();
const CLOUD_MAP_ID = (import.meta.env.VITE_GOOGLE_MAP_ID ?? "").trim();
export const GOOGLE_MAP_ID = CLOUD_MAP_ID || "DEMO_MAP_ID";
/** True when a cloud-styled Map ID is configured (Google then ignores the bundled style JSON). */
export const hasCloudMapId = CLOUD_MAP_ID.length > 0;
export const hasGoogleKey = GOOGLE_MAPS_API_KEY.length > 10;

export class RoutingError extends Error {
  constructor(
    message: string,
    readonly provider: "google" | "osrm",
  ) {
    super(message);
  }
}

interface GoogleRoutesResponse {
  routes?: Array<{
    duration?: string;
    staticDuration?: string;
    distanceMeters?: number;
    polyline?: { encodedPolyline?: string };
    legs?: Array<{
      steps?: Array<{
        distanceMeters?: number;
        staticDuration?: string;
        navigationInstruction?: { instructions?: string };
      }>;
    }>;
  }>;
  error?: { message?: string; status?: string };
}

const toWaypoint = (p: LatLng) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
const EXPRESSWAY_RE = /\b(expressway|expy|motorway|ne[-\s]?\d+|yamuna\s*ex|agra[-\s]*lucknow)\b/i;
const NH_RE = /\b(nh[-\s]?\d+[a-z]?|ah[-\s]?\d+)\b/i;

/** Google Routes API — computeRoutes (REST, browser key). */
export async function fetchGoogleRoute(
  origin: LatLng,
  destination: LatLng,
  via: LatLng[] = [],
  signal?: AbortSignal,
): Promise<RouteResult> {
  const res = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": GOOGLE_MAPS_API_KEY,
      "X-Goog-FieldMask":
        "routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.encodedPolyline," +
        "routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration,routes.legs.steps.navigationInstruction",
    },
    body: JSON.stringify({
      origin: toWaypoint(origin),
      destination: toWaypoint(destination),
      intermediates: via.map((v) => ({ ...toWaypoint(v), via: true })),
      travelMode: "DRIVE",
      routingPreference: "TRAFFIC_AWARE",
      polylineQuality: "HIGH_QUALITY",
      computeAlternativeRoutes: false,
      units: "METRIC",
      languageCode: "en-IN",
    }),
  });
  const json = (await res.json()) as GoogleRoutesResponse;
  if (!res.ok || json.error) {
    throw new RoutingError(json.error?.message ?? `Routes API HTTP ${res.status}`, "google");
  }
  const route = json.routes?.[0];
  const encoded = route?.polyline?.encodedPolyline;
  if (!route || !encoded) throw new RoutingError("Routes API returned no route", "google");
  const polyline = decodePolyline(encoded);
  const cum = cumulativeDistances(polyline);
  const durationSec = parseFloat((route.duration ?? route.staticDuration ?? "0s").replace("s", ""));

  const stepHints: RouteStepHint[] = [];
  let cursorKm = 0;
  for (const leg of route.legs ?? []) {
    for (const st of leg.steps ?? []) {
      const distKm = (st.distanceMeters ?? 0) / 1000;
      const durH = parseFloat((st.staticDuration ?? "1s").replace("s", "")) / 3600;
      const text = st.navigationInstruction?.instructions ?? "";
      const refMatch = text.match(NH_RE);
      stepHints.push({
        startKm: cursorKm,
        endKm: cursorKm + distKm,
        name: text.slice(0, 64),
        ref: refMatch ? refMatch[1].toUpperCase().replace(/\s+/, "-") : "",
        speedKmh: durH > 0 ? distKm / durH : 50,
        isMotorway: EXPRESSWAY_RE.test(text),
        isToll: /toll/i.test(text),
      });
      cursorKm += distKm;
    }
  }

  return {
    polyline,
    distanceKm: route.distanceMeters ? route.distanceMeters / 1000 : cum[cum.length - 1],
    baselineDurationSec: durationSec,
    provider: "google",
    stepHints,
  };
}

interface OsrmStep {
  name?: string;
  ref?: string;
  distance: number;
  duration: number;
  intersections?: Array<{ classes?: string[] }>;
}

interface OsrmResponse {
  code: string;
  message?: string;
  routes?: Array<{
    geometry: string;
    distance: number;
    duration: number;
    legs?: Array<{ steps?: OsrmStep[] }>;
  }>;
}

/** OSRM demo server — live fallback router when no Google key is configured. */
export async function fetchOsrmRoute(
  origin: LatLng,
  destination: LatLng,
  via: LatLng[] = [],
  signal?: AbortSignal,
): Promise<RouteResult> {
  const coords = [origin, ...via, destination].map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(";");
  const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=polyline&steps=true`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new RoutingError(`OSRM HTTP ${res.status}`, "osrm");
  const json = (await res.json()) as OsrmResponse;
  const route = json.routes?.[0];
  if (json.code !== "Ok" || !route) throw new RoutingError(json.message ?? "OSRM returned no route", "osrm");

  const stepHints: RouteStepHint[] = [];
  let cursorKm = 0;
  for (const leg of route.legs ?? []) {
    for (const st of leg.steps ?? []) {
      const distKm = st.distance / 1000;
      const durH = st.duration / 3600;
      const classes = new Set<string>();
      for (const inter of st.intersections ?? []) {
        for (const c of inter.classes ?? []) classes.add(c);
      }
      const name = st.name ?? "";
      const ref = st.ref ?? "";
      stepHints.push({
        startKm: cursorKm,
        endKm: cursorKm + distKm,
        name,
        ref,
        speedKmh: durH > 0 ? distKm / durH : 50,
        isMotorway: classes.has("motorway") || EXPRESSWAY_RE.test(`${name} ${ref}`),
        isToll: classes.has("toll") || /toll/i.test(name),
      });
      cursorKm += distKm;
    }
  }

  return {
    polyline: decodePolyline(route.geometry),
    distanceKm: route.distance / 1000,
    baselineDurationSec: route.duration,
    provider: "osrm",
    stepHints,
  };
}

export async function fetchRoute(
  origin: LatLng,
  destination: LatLng,
  via: LatLng[] = [],
  signal?: AbortSignal,
  onFallback?: (reason: string) => void,
): Promise<RouteResult> {
  if (hasGoogleKey) {
    try {
      return await fetchGoogleRoute(origin, destination, via, signal);
    } catch (e) {
      if (signal?.aborted) throw e;
      onFallback?.((e as Error).message);
    }
  } else {
    onFallback?.("VITE_GOOGLE_MAPS_API_KEY not set");
  }
  return fetchOsrmRoute(origin, destination, via, signal);
}
