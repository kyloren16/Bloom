import type { AirSample, LandingAnchorTelemetry, LatLng, WeatherSample } from "@/types";

const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";
const AIR_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";

export const FORECAST_HOURS = 25; // Now (0) .. +24h (24)

const fmt = (n: number) => n.toFixed(4);

function coordParams(points: LatLng[]) {
  return `latitude=${points.map((p) => fmt(p.lat)).join(",")}&longitude=${points.map((p) => fmt(p.lng)).join(",")}`;
}

/** Open-Meteo returns an object for one location and an array for many. */
function asArray<T>(json: T | T[]): T[] {
  return Array.isArray(json) ? json : [json];
}

function nearestHourIndex(times: number[], nowSec: number): number {
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < times.length; i++) {
    const d = Math.abs(times[i] - nowSec);
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  }
  return best;
}

const isValidNum = (v: number | null | undefined): v is number =>
  v !== null && v !== undefined && !Number.isNaN(v);

/** Value at index `idx`, else nearest valid slot in the series (model gaps), else `fallback`. */
function pickSlot(arr: Array<number | null> | undefined, idx: number, fallback: number): number {
  if (!arr || arr.length === 0) return fallback;
  const clamped = Math.min(arr.length - 1, Math.max(0, idx));
  if (isValidNum(arr[clamped])) return arr[clamped] as number;
  for (let r = 1; r < arr.length; r++) {
    if (clamped - r >= 0 && isValidNum(arr[clamped - r])) return arr[clamped - r] as number;
    if (clamped + r < arr.length && isValidNum(arr[clamped + r])) return arr[clamped + r] as number;
  }
  return fallback;
}

interface WeatherLocation {
  hourly: {
    time: number[];
    visibility: Array<number | null>;
    relative_humidity_2m: Array<number | null>;
    precipitation: Array<number | null>;
    temperature_2m: Array<number | null>;
    weather_code: Array<number | null>;
  };
  error?: boolean;
  reason?: string;
}

export interface WeatherBatchResult {
  current: WeatherSample[];
  hourly: WeatherSample[][]; // [waypoint][0..24]
  timestampsMs: number[]; // length 25
}

/**
 * Batch visibility / humidity / precipitation / temperature for all waypoints in ONE request,
 * requesting 2 forecast days so we always have 24 full hours ahead of "now".
 */
export async function fetchWeatherBatch(points: LatLng[], signal?: AbortSignal): Promise<WeatherBatchResult> {
  const url =
    `${WEATHER_URL}?${coordParams(points)}` +
    `&hourly=visibility,relative_humidity_2m,precipitation,temperature_2m,weather_code` +
    `&forecast_days=2&timeformat=unixtime&timezone=Asia%2FKolkata`;
  const res = await fetch(url, { signal });
  const json = (await res.json()) as WeatherLocation | WeatherLocation[] | { error: true; reason: string };
  if (!res.ok || (json as { error?: boolean }).error) {
    throw new Error(`Open-Meteo weather: ${(json as { reason?: string }).reason ?? `HTTP ${res.status}`}`);
  }
  const locations = asArray(json as WeatherLocation | WeatherLocation[]);
  if (locations.length !== points.length) {
    throw new Error(`Open-Meteo weather returned ${locations.length} locations for ${points.length} waypoints`);
  }

  const now = Date.now() / 1000;
  const refTimes = locations[0].hourly.time;
  const startIdx = nearestHourIndex(refTimes, now);
  const baseTsMs = (refTimes[startIdx] ?? Math.round(now / 3600) * 3600) * 1000;
  const timestampsMs = Array.from({ length: FORECAST_HOURS }, (_, off) => {
    const t = refTimes[startIdx + off];
    return t !== undefined ? t * 1000 : baseTsMs + off * 3600_000;
  });

  const hourly: WeatherSample[][] = locations.map((loc) => {
    const h = loc.hourly;
    const i0 = nearestHourIndex(h.time, now);
    return Array.from({ length: FORECAST_HOURS }, (_, off) => {
      const idx = Math.min(h.time.length - 1, i0 + off);
      return {
        visibility: pickSlot(h.visibility, idx, 10000),
        humidity: pickSlot(h.relative_humidity_2m, idx, 50),
        precipitation: pickSlot(h.precipitation, idx, 0),
        temperature: pickSlot(h.temperature_2m, idx, 20),
        weatherCode: pickSlot(h.weather_code, idx, 0),
        observedAt: new Date(timestampsMs[off]).toISOString(),
      };
    });
  });

  return {
    current: hourly.map((series) => series[0]),
    hourly,
    timestampsMs,
  };
}

interface AirLocation {
  current?: { time: string; pm2_5: number | null; pm10: number | null; us_aqi: number | null };
  hourly?: {
    time: number[];
    pm2_5: Array<number | null>;
    pm10: Array<number | null>;
    us_aqi?: Array<number | null>;
  };
  error?: boolean;
  reason?: string;
}

export interface AirBatchResult {
  current: AirSample[];
  hourly: AirSample[][]; // [waypoint][0..24]
}

/** Batch PM2.5 / PM10 / US AQI (current + 24h hourly CAMS forecast) in ONE request. */
export async function fetchAirBatch(points: LatLng[], signal?: AbortSignal): Promise<AirBatchResult> {
  const url =
    `${AIR_URL}?${coordParams(points)}` +
    `&current=pm2_5,pm10,us_aqi&hourly=pm2_5,pm10,us_aqi` +
    `&forecast_days=2&timeformat=unixtime&timezone=Asia%2FKolkata`;
  const res = await fetch(url, { signal });
  const json = (await res.json()) as AirLocation | AirLocation[] | { error: true; reason: string };
  if (!res.ok || (json as { error?: boolean }).error) {
    throw new Error(`Open-Meteo air quality: ${(json as { reason?: string }).reason ?? `HTTP ${res.status}`}`);
  }
  const locations = asArray(json as AirLocation | AirLocation[]);
  if (locations.length !== points.length) {
    throw new Error(`Open-Meteo air returned ${locations.length} locations for ${points.length} waypoints`);
  }

  const now = Date.now() / 1000;
  const hourly: AirSample[][] = locations.map((loc) => {
    const h = loc.hourly;
    const cur: AirSample = {
      pm2_5: loc.current?.pm2_5 ?? (h ? pickSlot(h.pm2_5, 0, 0) : 0),
      pm10: loc.current?.pm10 ?? (h ? pickSlot(h.pm10, 0, 0) : 0),
      usAqi: loc.current?.us_aqi ?? (h ? pickSlot(h.us_aqi, 0, 0) : 0),
    };
    if (!h || !h.time.length) {
      return Array.from({ length: FORECAST_HOURS }, () => cur);
    }
    const i0 = nearestHourIndex(h.time, now);
    return Array.from({ length: FORECAST_HOURS }, (_, off) => {
      if (off === 0 && loc.current && isValidNum(loc.current.pm2_5)) return cur;
      const idx = Math.min(h.time.length - 1, i0 + off);
      return {
        pm2_5: pickSlot(h.pm2_5, idx, cur.pm2_5),
        pm10: pickSlot(h.pm10, idx, cur.pm10),
        usAqi: pickSlot(h.us_aqi, idx, cur.usAqi),
      };
    });
  });

  return {
    current: hourly.map((series) => series[0]),
    hourly,
  };
}

/** Combine AbortSignal with a per-request timeout cleanly. */
function withTimeout(ms: number, outer?: AbortSignal): { signal: AbortSignal; clear: () => void } {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  outer?.addEventListener("abort", onAbort, { once: true });
  const id = window.setTimeout(() => ctrl.abort(), ms);
  return {
    signal: ctrl.signal,
    clear: () => {
      window.clearTimeout(id);
      outer?.removeEventListener("abort", onAbort);
    },
  };
}

/**
 * Real-time calibration fetch for the Landing 3D Fog Curtain (Yamuna Expy / Delhi-NCR anchor).
 * Queries weather and air quality independently so a timeout on one never hides the other's live reading.
 */
export async function fetchLandingAnchor(point: LatLng, signal?: AbortSignal): Promise<LandingAnchorTelemetry> {
  const wT = withTimeout(10_000, signal);
  const aT = withTimeout(10_000, signal);

  const weatherUrl =
    `${WEATHER_URL}?latitude=${fmt(point.lat)}&longitude=${fmt(point.lng)}` +
    `&hourly=visibility,relative_humidity_2m,temperature_2m&forecast_days=1&timeformat=unixtime&timezone=Asia%2FKolkata`;
  const airUrl =
    `${AIR_URL}?latitude=${fmt(point.lat)}&longitude=${fmt(point.lng)}` +
    `&current=pm2_5,pm10&timezone=Asia%2FKolkata`;

  const [wRes, aRes] = await Promise.allSettled([
    fetch(weatherUrl, { signal: wT.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`Weather HTTP ${r.status}`);
        return r.json() as Promise<WeatherLocation>;
      })
      .finally(wT.clear),
    fetch(airUrl, { signal: aT.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`AQ HTTP ${r.status}`);
        return r.json() as Promise<AirLocation>;
      })
      .finally(aT.clear),
  ]);

  let visibility: number | null = null;
  let humidity: number | null = null;
  let temperature: number | null = null;
  let observedAt: string | null = null;
  let pm2_5: number | null = null;
  let pm10: number | null = null;
  const errors: string[] = [];

  if (wRes.status === "fulfilled" && wRes.value?.hourly?.time?.length) {
    const h = wRes.value.hourly;
    const i = nearestHourIndex(h.time, Date.now() / 1000);
    visibility = pickSlot(h.visibility, i, NaN);
    if (Number.isNaN(visibility)) visibility = null;
    humidity = pickSlot(h.relative_humidity_2m, i, NaN);
    if (Number.isNaN(humidity)) humidity = null;
    temperature = pickSlot(h.temperature_2m, i, NaN);
    if (Number.isNaN(temperature)) temperature = null;
    observedAt = new Date(h.time[i] * 1000).toISOString();
  } else if (wRes.status === "rejected") {
    errors.push(wRes.reason?.message ?? "Weather unavailable");
  }

  if (aRes.status === "fulfilled" && aRes.value?.current) {
    pm2_5 = isValidNum(aRes.value.current.pm2_5) ? aRes.value.current.pm2_5 : null;
    pm10 = isValidNum(aRes.value.current.pm10) ? aRes.value.current.pm10 : null;
    if (!observedAt && aRes.value.current.time) observedAt = aRes.value.current.time;
  } else if (aRes.status === "rejected") {
    errors.push(aRes.reason?.message ?? "Air quality unavailable");
  }

  const hasW = visibility !== null;
  const hasA = pm2_5 !== null;
  return {
    status: hasW && hasA ? "ok" : hasW || hasA ? "partial" : "error",
    visibility,
    humidity,
    temperature,
    pm2_5,
    pm10,
    observedAt,
    errorDetail: errors.length ? errors.join(" · ") : undefined,
  };
}
