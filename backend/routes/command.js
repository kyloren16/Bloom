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
import { findBlackspots, localBlackspots, nearbySpots, osStatus } from '../services/opensearch.js';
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

const clamp01 = (v) => Math.min(1, Math.max(0, v));

function calcDangerScore(segment, visibilityM, pm25, pm10, precipitation, humidity, nearestBsDistKm) {
  const mu = precipitation > 0 || humidity >= 92 || visibilityM < 1000 ? 0.45 : 0.7;
  const v = Math.min(8000, Math.max(40, visibilityM));
  const visRisk = clamp01(1 - Math.log(v / 40) / Math.log(8000 / 40));

  let r25 = 0;
  if (pm25 > 250) r25 = 0.88 + 0.12 * clamp01((pm25 - 250) / 150);
  else if (pm25 > 120) r25 = 0.58 + 0.30 * ((pm25 - 120) / 130);
  else if (pm25 > 60) r25 = 0.28 + 0.30 * ((pm25 - 60) / 60);
  else if (pm25 > 20) r25 = 0.28 * ((pm25 - 20) / 40);
  const r10 = clamp01((pm10 - 50) / 400);
  const particulateRisk = Math.max(r25, r10 * 0.85);

  const atmosphere = clamp01(Math.max(visRisk, particulateRisk * 0.90) * 0.78 + (visRisk + particulateRisk) * 0.14);
  const widthRisk = clamp01((11 - (segment.width || 7.5)) / 6);
  const geometry = clamp01(widthRisk * 0.6 + (segment.divided ? 0 : 0.45) + (segment.lanes <= 1 ? 0.35 : segment.lanes === 2 ? 0.15 : 0));
  const surface = segment.smoothness === 'intermediate' ? 0.25 : segment.surface === 'concrete' ? 0.15 : 0.05;
  const blackspot = nearestBsDistKm == null ? 0 : nearestBsDistKm <= 1 ? 1 : clamp01(1 - (nearestBsDistKm - 1) / 7);

  const surfPenalty = Math.max(0, surface - 0.05);
  const posted = segment.maxspeed || 90;
  const riskScale = Math.max(
    0.32,
    1 - (0.20 * geometry + 0.20 * surfPenalty + 0.35 * blackspot + 0.18 * atmosphere),
  );
  const blackspotMin = Math.min(posted, 50);
  const blackspotCap = blackspotMin + (posted - blackspotMin) * (1 - blackspot);
  const advisoryPosted = Math.min(posted, blackspotCap, Math.max(15, posted * riskScale));
  const visSafe = safeSpeedEstimate(visibilityM, advisoryPosted, precipitation, humidity);
  const safeSpeedKmh = Math.round(Math.max(10, visSafe * (1 - 0.1 * blackspot)));
  const weightedBase = 0.45 * atmosphere + 0.22 * geometry + 0.18 * surface + 0.15 * blackspot;
  const atmoPeak = atmosphere * 0.92;
  const infraPeak = Math.max(geometry * 0.42, surface * 0.58, blackspot * 0.72);
  const overdriveRisk = clamp01((posted - safeSpeedKmh) / Math.max(20, posted)) * 0.82;

  const dangerScore = Math.round(
    100 * clamp01(Math.max(weightedBase, atmoPeak, infraPeak, 0.58 * weightedBase + 0.48 * overdriveRisk)),
  );
  return { dangerScore, safeSpeedKmh, mu };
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
        width: c.width || 7.5,
        divided: c.divided,
        surface: c.surface || 'asphalt',
        smoothness: c.smoothness || 'good',
      });
    }
  }
  return segments;
}

/** GET /api/command/nh-grid -> All-India NH H3 Resolution-4 telemetry grid */
router.get('/nh-grid', async (_req, res) => {
  const cacheKey = 'cmd:nh-grid:v4';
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
      cellMap.set(seg.h3Res4, seg);
    }
  }

  const allBlackspots = await localBlackspots().catch(() => []);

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
      visibility: 4200,
      humidity: 58,
      precipitation: 0,
      temperature: 22,
      weatherCode: 0,
    };

    const fused = fuseVisibility(weatherSlot, air, metar);
    let nearestBsDistKm = null;
    for (const bs of allBlackspots) {
      const d = distanceKm(c, bs);
      if (d <= 10 && (nearestBsDistKm === null || d < nearestBsDistKm)) nearestBsDistKm = d;
    }
    const { dangerScore, safeSpeedKmh, mu } = calcDangerScore(
      c,
      fused.effectiveVisibilityM,
      fused.pm2_5,
      fused.pm10,
      fused.precipitation,
      fused.humidity,
      nearestBsDistKm,
    );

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
      mu,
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
