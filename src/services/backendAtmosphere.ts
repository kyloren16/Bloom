import type { AirSample, LandingAnchorTelemetry, LatLng, WeatherSample } from "@/types";
import { effectiveVisibilityFor } from "@/utils/atmosphere";

const base = (import.meta.env.VITE_DRISHTI_API_BASE_URL ?? "/api").replace(/\/$/, "");

async function request<T>(path: string, init: RequestInit, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    ...init,
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Bloom API ${path}: HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

interface FusedSlot {
  timestampMs: number;
  rawModelVisibilityM: number;
  effectiveVisibilityM: number;
  humidity: number;
  precipitation: number;
  temperature: number;
  weatherCode: number;
  pm2_5: number;
  pm10: number;
  usAqi: number;
  airSource: string;
  pm25Source?: string;
  rawCamsPm25?: number;
  visSource: string;
}

/** Use the backend's ground-sensor and smog fusion for all 25 forecast slots. */
export async function fetchFusedAtmosphereBatch(points: LatLng[], signal?: AbortSignal): Promise<{
  weather: { current: WeatherSample[]; hourly: WeatherSample[][]; timestampsMs: number[] };
  air: { current: AirSample[]; hourly: AirSample[][] };
}> {
  const payload = await request<{ waypoints: Array<{ current: FusedSlot; hourly: FusedSlot[] }> }>(
    "/atmosphere",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ waypoints: points }) },
    signal,
  );
  if (payload.waypoints?.length !== points.length || payload.waypoints.some((w) =>
    w.hourly?.length !== 25 || w.hourly.some((slot) =>
      !Number.isFinite(slot.effectiveVisibilityM) || !Number.isFinite(slot.rawModelVisibilityM) ||
      !Number.isFinite(slot.pm2_5) || !Number.isFinite(slot.pm10) || !Number.isFinite(slot.timestampMs),
    ),
  )) {
    throw new Error("Bloom API returned an incomplete atmosphere batch");
  }
  const toWeather = (slot: FusedSlot): WeatherSample => ({
    visibility: Math.min(
      slot.effectiveVisibilityM,
      effectiveVisibilityFor(slot.rawModelVisibilityM, slot.pm2_5, slot.pm10, slot.humidity),
    ),
    rawModelVisibilityM: slot.rawModelVisibilityM,
    visSource: slot.visSource,
    humidity: slot.humidity,
    precipitation: slot.precipitation,
    temperature: slot.temperature,
    weatherCode: slot.weatherCode ?? 0,
    observedAt: new Date(slot.timestampMs).toISOString(),
  });
  const toAir = (slot: FusedSlot): AirSample => ({
    pm2_5: slot.pm2_5, pm10: slot.pm10, usAqi: slot.usAqi,
    airSource: slot.airSource, pm25Source: slot.pm25Source, rawCamsPm25: slot.rawCamsPm25,
  });
  const hourlyWeather = payload.waypoints.map((w) => w.hourly.map(toWeather));
  const hourlyAir = payload.waypoints.map((w) => w.hourly.map(toAir));
  return {
    weather: { current: hourlyWeather.map((s) => s[0]), hourly: hourlyWeather, timestampsMs: payload.waypoints[0].hourly.map((s) => s.timestampMs) },
    air: { current: hourlyAir.map((s) => s[0]), hourly: hourlyAir },
  };
}

export async function fetchBackendAnchor(signal?: AbortSignal): Promise<LandingAnchorTelemetry> {
  const result = await request<LandingAnchorTelemetry>("/anchor", {}, signal);
  if (result.status !== "ok" || result.visibility == null || !Number.isFinite(result.visibility)) {
    throw new Error("Bloom API returned an incomplete anchor snapshot");
  }
  return result;
}
