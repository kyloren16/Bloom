import { Router } from 'express';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { latLngToCell } from 'h3-js';
import { config } from '../config.js';
import { get, set, cacheStats } from '../cache.js';
import { distanceKm, validPoint } from '../geo.js';
import { analyzeAtmosphere } from './atmosphere.js';
import { analyzeRoads } from './roads.js';
import { fetchAtmosphereBatch } from '../services/openMeteo.js';
import { groundStations, metarReports, nearestStation, nearestMetar, aqiToPm25 } from '../services/groundSensors.js';
import { fuseVisibility } from '../services/visibilityPhysics.js';
import { findBlackspots, nearbySpots, osStatus } from '../services/opensearch.js';
import { publish } from '../services/kafka.js';

export const router = Router();

const nhDataPath = fileURLToPath(new URL('../../src/data/national_highways.json', import.meta.url));
let nhCache = null;

async function loadCorridors() {
  if (nhCache) return nhCache;
  const raw = JSON.parse(await readFile(nhDataPath, 'utf8'));
  nhCache = raw.corridors || [];
  return nhCache;
}

function buildSegmentsFromCorridors(corridors) {
  const segments = [];
  for (const c of corridors) {
    for (let i = 0; i < c.points.length - 1; i++) {
      const [lat1, lng1] = c.points[i];
      const [lat2, lng2] = c.points[i + 1];
      const lat = Number(((lat1 + lat2) / 2).toFixed(4));
      const lng = Number(((lng1 + lng2) / 2).toFixed(4));
      segments.push({
        id: `${c.nh.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${i}`,
        nh: c.nh,
        name: c.name,
        lat,
        lng,
        h3Res4: latLngToCell(lat, lng, 4),
        maxspeed: c.maxspeed,
        lanes: c.lanes,
        divided: c.divided,
      });
    }
  }
  return segments;
}

function safeSpeedEstimate(visibilityM, maxspeed, precipitation, humidity) {
  const mu = precipitation > 0 || humidity >= 92 || visibilityM < 1000 ? 0.45 : 0.7;
  const cruiseMu = mu * 0.75;
  const g = 9.81;
  const tr = 1.8;
  const dSight = Math.max(8, visibilityM * 0.35 - 10);
  const a = cruiseMu * g * tr;
  const vMs = -a + Math.sqrt(a * a + 2 * cruiseMu * g * dSight);
  return Math.round(Math.max(15, Math.min(maxspeed || 90, 3.6 * vMs)));
}

/** GET /api/command/nh-grid -> All-India NH H3 Resolution-4 telemetry grid */
router.get('/nh-grid', async (_req, res) => {
  const cacheKey = 'cmd:nh-grid:v1';
  const cached = await get(cacheKey);
  if (cached) {
    const cs = cacheStats();
    res.json({
      ...cached,
      pipeline: {
        ...cached.pipeline,
        cacheBackend: cs.backend,
        cacheHitRate: cs.hitRate,
        fromCache: true,
      },
    });
    return;
  }

  const corridors = await loadCorridors();
  const segments = buildSegmentsFromCorridors(corridors);

  // Deduplicate into H3 Res-4 cells (~22 km edge centroids)
  const cellMap = new Map();
  for (const seg of segments) {
    if (!cellMap.has(seg.h3Res4)) {
      cellMap.set(seg.h3Res4, { h3Res4: seg.h3Res4, lat: seg.lat, lng: seg.lng, nh: seg.nh, name: seg.name, maxspeed: seg.maxspeed });
    }
  }

  // Sub-sample spatial grid (every ~130 km) for rapid Open-Meteo batch, then assign each Res-4 cell its nearest reading
  const cellList = [...cellMap.values()];
  const anchors = [];
  for (const c of cellList) {
    if (!anchors.some((a) => distanceKm(a, c) < 130)) anchors.push(c);
  }

  let anchorAtmospheres = [];
  let stations = [];
  let reports = [];
  try {
    const chunkResults = [];
    for (let i = 0; i < anchors.length; i += 40) {
      const slice = anchors.slice(i, i + 40);
      const batch = await fetchAtmosphereBatch(slice);
      chunkResults.push(...batch);
    }
    anchorAtmospheres = chunkResults;
    [stations, reports] = await Promise.all([
      groundStations(anchors).catch(() => []),
      metarReports().catch(() => []),
    ]);
  } catch (e) {
    console.warn('NH Command grid live feed fallback:', e.message);
  }

  const cells = {};
  const alerts = [];

  for (const c of cellList) {
    let slot = null;
    if (anchorAtmospheres.length === anchors.length && anchors.length > 0) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < anchors.length; i++) {
        const d = distanceKm(c, anchors[i]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      slot = anchorAtmospheres[bestIdx]?.hourly?.[0] || null;
    }

    const station = nearestStation(c, stations);
    const metar = nearestMetar(c, reports);
    const air = slot
      ? { pm2_5: station ? aqiToPm25(station.aqi) : slot.pm2_5, pm10: slot.pm10, usAqi: station ? station.aqi : slot.usAqi }
      : { pm2_5: 48, pm10: 82, usAqi: 130 };
    const weatherSlot = slot || {
      rawModelVisibilityM: 4200,
      humidity: 58,
      precipitation: 0,
      temperature: 22,
      weatherCode: 0,
    };

    const fused = fuseVisibility(weatherSlot, air, metar);
    const visRisk = 1 - Math.log(Math.min(5000, Math.max(50, fused.effectiveVisibilityM)) / 50) / Math.log(5000 / 50);
    const pmRisk = Math.min(1, Math.max(0, (fused.pm2_5 - 30) / 370));
    const dangerScore = Math.min(100, Math.max(4, Math.round(Math.max(visRisk, pmRisk * 0.82) * 85)));
    const safeSpeedKmh = safeSpeedEstimate(fused.effectiveVisibilityM, c.maxspeed, fused.precipitation, fused.humidity);

    cells[c.h3Res4] = {
      h3Res4: c.h3Res4,
      lat: c.lat,
      lng: c.lng,
      visibilityM: Math.round(fused.effectiveVisibilityM),
      pm2_5: Math.round(fused.pm2_5 * 10) / 10,
      pm10: Math.round(fused.pm10 * 10) / 10,
      humidity: Math.round(fused.humidity),
      temperature: Math.round(fused.temperature * 10) / 10,
      precipitation: fused.precipitation,
      dangerScore,
      safeSpeedKmh,
      mu: fused.precipitation > 0 || fused.humidity >= 92 || fused.effectiveVisibilityM < 1000 ? 0.45 : 0.7,
      airSource: station ? 'cpcb_ground' : slot ? 'cams_model' : 'baseline',
    };

    if (dangerScore >= 45 || fused.pm2_5 >= 140 || fused.effectiveVisibilityM <= 800) {
      alerts.push({
        id: `alert-${c.h3Res4}`,
        nh: c.nh,
        name: c.name,
        h3Res4: c.h3Res4,
        lat: c.lat,
        lng: c.lng,
        visibilityM: Math.round(fused.effectiveVisibilityM),
        pm2_5: Math.round(fused.pm2_5),
        dangerScore,
        safeSpeedKmh,
      });
    }
  }

  alerts.sort((a, b) => b.dangerScore - a.dangerScore || b.pm2_5 - a.pm2_5);

  const segmentH3Map = {};
  for (const s of segments) segmentH3Map[s.id] = s.h3Res4;

  const openSearchStatus = await osStatus().catch(() => 'offline');
  const cs = cacheStats();

  const payload = {
    cells,
    segmentH3Map,
    alerts: alerts.slice(0, 12),
    pipeline: {
      cacheBackend: cs.backend,
      cacheHitRate: cs.hitRate,
      openSearchStatus,
      h3Resolution: 4,
      cellCount: Object.keys(cells).length,
      syncedAt: new Date().toISOString(),
      fromCache: false,
    },
  };

  if (alerts[0] && alerts[0].dangerScore >= 75) {
    publish('danger.alerts.high', alerts[0]);
  }

  await set(cacheKey, payload, config.ttl.atmosphere);
  res.json(payload);
});

/** GET /api/command/point?lat=...&lng=...&nh=... -> Stage 2 inspection (OSM + ground sensors + blackspot) */
router.get('/point', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const nh = typeof req.query.nh === 'string' ? req.query.nh : '';
  const point = { lat, lng, distanceKm: 0 };

  if (!validPoint(point)) {
    const e = new Error('Expected valid lat and lng query parameters');
    e.status = 400;
    throw e;
  }

  const h3Res4 = latLngToCell(lat, lng, 4);
  const h3Res7 = latLngToCell(lat, lng, 7);

  const [atmoRes, roadRes, spotsList] = await Promise.all([
    analyzeAtmosphere([point]).catch(() => null),
    analyzeRoads([point], [{
      startKm: 0,
      endKm: 10,
      name: nh,
      ref: nh,
      speedKmh: /expy|expressway/i.test(nh) ? 100 : 80,
      isMotorway: /expy|expressway/i.test(nh),
    }]).catch(() => null),
    findBlackspots([point]).catch(() => []),
  ]);

  const nearestSpots = nearbySpots([point], spotsList);
  let closestSpot = nearestSpots[0] || null;
  if (!closestSpot && spotsList.length > 0) {
    const globalBest = spotsList
      .map((s) => ({ spot: s, distanceKm: distanceKm(point, s) }))
      .sort((a, b) => a.distanceKm - b.distanceKm)[0];
    if (globalBest && globalBest.distanceKm <= 60) closestSpot = globalBest;
  }

  const atmo = atmoRes?.[0] || null;
  const road = roadRes?.[0] || null;

  res.json({
    point: { lat, lng },
    nh: nh || road?.ref || 'National Highway',
    h3Res4,
    h3Res7,
    atmosphere: atmo?.current || null,
    dangerScore: atmo?.dangerScore ?? null,
    road,
    nearestStation: atmo?.current?.nearestStation || null,
    nearestMetar: atmo?.current?.nearestMetar || null,
    nearestBlackspot: closestSpot
      ? { ...closestSpot.spot, distanceKm: Math.round(closestSpot.distanceKm * 10) / 10 }
      : null,
  });
});
