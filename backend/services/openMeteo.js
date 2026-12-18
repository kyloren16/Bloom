import { setTimeout as delay } from 'node:timers/promises';
import { fetchJson, upstreamRetryDelayMs } from '../geo.js';
import { aqiToPm25 } from './groundSensors.js';

const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';
const AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const asArray = value => Array.isArray(value) ? value : [value];
const finiteOr = (value, fallback) => Number.isFinite(value) ? value : fallback;

function nearest(times, now) {
  let best = 0;
  for (let i = 1; i < times.length; i++) {
    if (Math.abs(times[i] - now) < Math.abs(times[best] - now)) best = i;
  }
  return best;
}

/**
 * US AQI may reflect pollutants other than PM2.5. Apply an explicitly marked
 * PM2.5-equivalent floor only when the AQI signal strongly contradicts CAMS.
 */
export function floorCamsPm25(pm25, pm10, usAqi) {
  const rawCamsPm25 = Math.max(0, finiteOr(pm25, 0));
  const rawCamsPm10 = Math.max(0, finiteOr(pm10, 0));
  const aqi = Math.max(0, finiteOr(usAqi, 0));
  const aqiEquivalent = aqiToPm25(aqi);
  const shouldFloor = aqi >= 100 && aqiEquivalent >= Math.max(25, rawCamsPm25 * 1.8);
  const adjustedPm25 = shouldFloor ? Math.max(rawCamsPm25, aqiEquivalent) : rawCamsPm25;
  return {
    pm2_5: adjustedPm25,
    pm10: Math.max(rawCamsPm10, adjustedPm25),
    usAqi: aqi,
    rawCamsPm25,
    rawCamsPm10,
    pm25Source: shouldFloor ? 'aqi_inferred_floor' : 'cams_model',
    pm10AdjustedToPm25: adjustedPm25 > rawCamsPm10,
  };
}

/** Fetch current plus 24 hourly weather/CAMS slots for H3 cache misses. */
export async function fetchAtmosphereBatch(points) {
  if (!points.length) return [];
  const result = [];
  for (let start = 0; start < points.length; start += 40) {
    const chunk = points.slice(start, start + 40);
    const coords = `latitude=${chunk.map(p => p.lat.toFixed(4)).join(',')}&longitude=${chunk.map(p => p.lng.toFixed(4)).join(',')}`;
    const [weather, air] = await Promise.all([
      fetchJson(`${WEATHER_URL}?${coords}&hourly=visibility,relative_humidity_2m,dew_point_2m,precipitation,temperature_2m,weather_code&forecast_days=2&timeformat=unixtime&timezone=Asia%2FKolkata`),
      fetchJson(`${AIR_URL}?${coords}&hourly=pm2_5,pm10,us_aqi&forecast_days=2&timeformat=unixtime&timezone=Asia%2FKolkata`),
    ]);
    const weatherLocations = asArray(weather);
    const airLocations = asArray(air);
    if (weatherLocations.length !== chunk.length || airLocations.length !== chunk.length) {
      throw new Error('Open-Meteo location count mismatch');
    }
    for (let i = 0; i < chunk.length; i++) {
      const wh = weatherLocations[i].hourly;
      const ah = airLocations[i].hourly;
      if (!wh?.time?.length || !ah?.time?.length) throw new Error('Open-Meteo hourly series missing');
      const wi = nearest(wh.time, Date.now() / 1000);
      const ai = nearest(ah.time, Date.now() / 1000);
      const hourly = Array.from({ length: 25 }, (_, offset) => {
        const weatherIndex = Math.min(wi + offset, wh.time.length - 1);
        const airIndex = Math.min(ai + offset, ah.time.length - 1);
        return {
          timestampMs: wh.time[weatherIndex] * 1000,
          visibility: finiteOr(wh.visibility?.[weatherIndex], 10000),
          humidity: finiteOr(wh.relative_humidity_2m?.[weatherIndex], 50),
          dewpoint: finiteOr(wh.dew_point_2m?.[weatherIndex], 0),
          precipitation: finiteOr(wh.precipitation?.[weatherIndex], 0),
          temperature: finiteOr(wh.temperature_2m?.[weatherIndex], 20),
          weatherCode: finiteOr(wh.weather_code?.[weatherIndex], 0),
          ...floorCamsPm25(ah.pm2_5?.[airIndex], ah.pm10?.[airIndex], ah.us_aqi?.[airIndex]),
        };
      });
      result.push({ current: hourly[0], hourly });
    }
  }
  return result;
}

const transientGatewayStatuses = new Set([502, 503, 504]);

async function fetchCurrentConditions(url) {
  for (const backoff of [2000, 10_000]) {
    try {
      return await fetchJson(url, { timeout: 20_000 });
    } catch (error) {
      const pause = Math.max(backoff, upstreamRetryDelayMs(error.upstreamRetryAfter));
      const transient = error.name === 'TimeoutError' || transientGatewayStatuses.has(error.upstreamStatus);
      if (!transient || pause > 30_000) throw error;
      await delay(pause);
    }
  }
  return fetchJson(url, { timeout: 20_000 });
}

/** Current-only weather and CAMS readings for the nationwide H3 grid. */
export async function fetchCurrentAtmosphereBatch(points) {
  if (!points.length) return [];
  const result = [];
  for (let start = 0; start < points.length; start += 40) {
    const chunk = points.slice(start, start + 40);
    const coords = `latitude=${chunk.map(point => point.lat.toFixed(4)).join(',')}&longitude=${chunk.map(point => point.lng.toFixed(4)).join(',')}`;
    const [weather, air] = await Promise.all([
      fetchCurrentConditions(`${WEATHER_URL}?${coords}&current=visibility,relative_humidity_2m,precipitation,temperature_2m,weather_code&timeformat=unixtime&timezone=Asia%2FKolkata`),
      fetchCurrentConditions(`${AIR_URL}?${coords}&current=pm2_5,pm10,us_aqi&timeformat=unixtime&timezone=Asia%2FKolkata`),
    ]);
    const weatherLocations = asArray(weather);
    const airLocations = asArray(air);
    if (weatherLocations.length !== chunk.length || airLocations.length !== chunk.length) throw new Error('Open-Meteo current location count mismatch');
    for (let i = 0; i < chunk.length; i++) {
      const current = weatherLocations[i].current;
      const currentAir = airLocations[i].current;
      if (!current || !currentAir || !Number.isFinite(current.visibility) ||
        !Number.isFinite(current.relative_humidity_2m) || !Number.isFinite(currentAir.pm2_5) ||
        !Number.isFinite(currentAir.pm10)) throw new Error('Open-Meteo current conditions missing');
      const observedSeconds = Number(current.time);
      const timestampMs = Number.isFinite(observedSeconds) ? observedSeconds * 1000 : Date.parse(current.time);
      if (!Number.isFinite(timestampMs)) throw new Error('Open-Meteo current timestamp missing');
      result.push({
        timestampMs,
        visibility: current.visibility,
        humidity: finiteOr(current.relative_humidity_2m, 50),
        precipitation: finiteOr(current.precipitation, 0),
        temperature: finiteOr(current.temperature_2m, 20),
        weatherCode: finiteOr(current.weather_code, 0),
        ...floorCamsPm25(currentAir.pm2_5, currentAir.pm10, currentAir.us_aqi),
      });
    }
  }
  return result;
}
