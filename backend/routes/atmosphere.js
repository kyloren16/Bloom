import { Router } from 'express';
import { config } from '../config.js';
import { cell, validPoint } from '../geo.js';
import { getMany, setMany } from '../cache.js';
import { fetchAtmosphereBatch } from '../services/openMeteo.js';
import { groundStations, metarReports, nearestStation, nearestMetar, aqiToPm25 } from '../services/groundSensors.js';
import { fuseVisibility } from '../services/visibilityPhysics.js';
import { publish } from '../services/events.js';

export const router = Router();

function atmoDangerScore(current) {
  const v = Math.min(8000, Math.max(40, current.effectiveVisibilityM));
  const visRisk = Math.max(0, Math.min(1, 1 - Math.log(v / 40) / Math.log(8000 / 40)));
  const p25 = current.pm2_5 || 0;
  const p10 = current.pm10 || 0;
  let r25 = 0;
  if (p25 > 250) r25 = 0.88 + 0.12 * Math.min(1, (p25 - 250) / 150);
  else if (p25 > 120) r25 = 0.58 + 0.3 * (p25 - 120) / 130;
  else if (p25 > 60) r25 = 0.28 + 0.3 * (p25 - 60) / 60;
  else if (p25 > 20) r25 = 0.28 * (p25 - 20) / 40;
  const pmRisk = Math.max(r25, Math.min(1, Math.max(0, (p10 - 50) / 400)) * 0.85);
  const atmosphereRisk = Math.min(1, Math.max(visRisk, pmRisk * 0.9) * 0.78 + (visRisk + pmRisk) * 0.14);
  return Math.min(100, Math.round(atmosphereRisk * 92));
}

/** POST /api/atmosphere {waypoints:[{lat,lng}]} -> fused current and 25 hourly slots. */
export async function analyzeAtmosphere(waypoints) {
  if (!Array.isArray(waypoints) || !waypoints.length || waypoints.length > 500 || !waypoints.every(validPoint)) {
    const error = new Error('Expected 1–500 valid waypoints');
    error.status = 400;
    throw error;
  }
  const cells = waypoints.map(cell);
  const unique = [...new Set(cells)];
  const cached = await getMany(unique.map((h3) => `bloom:atmo:h3:${h3}`));
  const misses = unique.flatMap((h3, i) =>
    cached[i] === null
      ? [{ h3, point: waypoints[cells.indexOf(h3)] }]
      : []
  );
  if (misses.length) {
    const batches = await fetchAtmosphereBatch(
      misses.map((entry) => entry.point)
    );
    await setMany(
      misses.map((entry, i) => [`bloom:atmo:h3:${entry.h3}`, batches[i]]),
      config.ttl.atmosphere
    );
    misses.forEach((entry, i) => {
      cached[unique.indexOf(entry.h3)] = batches[i];
    });
  }

  const [stations, reports] = await Promise.all([groundStations(waypoints), metarReports()]);
  return waypoints.map((point, i) => {
    const model = cached[unique.indexOf(cells[i])];
    const station = nearestStation(point, stations);
    const metar = nearestMetar(point, reports);
    const hourly = model.hourly.map((slot, offset) => {
      const air = {
        pm2_5: slot.pm2_5,
        pm10: slot.pm10,
        usAqi: slot.usAqi,
        rawCamsPm25: slot.rawCamsPm25,
        rawCamsPm10: slot.rawCamsPm10,
        pm25Source: slot.pm25Source,
        pm10AdjustedToPm25: slot.pm10AdjustedToPm25,
      };
      if (offset === 0 && station) {
        air.usAqi = station.aqi;
        air.pm2_5 = aqiToPm25(station.aqi);
        air.pm10 = Math.max(air.pm10, air.pm2_5);
        air.pm25Source = 'waqi_aqi_inferred';
      }
      return {
        ...fuseVisibility(slot, air, offset === 0 ? metar : null),
        airSource: offset === 0 && station ? 'cpcb_ground' : 'cams_model',
      };
    });
    const current = {
      ...hourly[0],
      nearestStation: station
        ? { name: station.name, distanceKm: station.distanceKm, aqi: station.aqi, pm25DerivedFromAqi: true }
        : null,
      nearestMetar: metar
        ? { id: metar.id, distanceKm: metar.distanceKm, observedAt: metar.observedAt }
        : null,
    };
    const dangerScore = atmoDangerScore(current);
    const event = {
      lat: point.lat, lng: point.lng, h3: cells[i], timestamp: new Date().toISOString(),
      effectiveVisibilityM: current.effectiveVisibilityM,
      drivingSightRangeM: current.drivingSightRangeM,
      pm2_5: current.pm2_5, pm10: current.pm10,
      dangerScore, airSource: current.airSource, pm25Source: current.pm25Source,
    };
    publish('corridor.telemetry.raw', event);
    if (dangerScore >= 75 || current.effectiveVisibilityM < 150) publish('danger.alerts.high', event);
    if (metar?.visibilityM < 200) publish('incidents.verified.live', { ...event, source: 'METAR', metarId: metar.id });
    return { lat: point.lat, lng: point.lng, h3: cells[i], current, hourly, dangerScore };
  });
}

router.post('/', async (req, res) => res.json({ waypoints: await analyzeAtmosphere(req.body?.waypoints) }));
