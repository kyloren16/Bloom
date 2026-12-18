import { Router } from 'express';
import { latLngToCell, cellToLatLng } from 'h3-js';
import { config } from '../config.js';
import { get, set, cacheStats } from '../cache.js';
import { distanceKm, validPoint } from '../geo.js';
import { analyzeAtmosphere } from './atmosphere.js';
import { analyzeRoads } from './roads.js';
import { fetchCurrentAtmosphereBatch } from '../services/openMeteo.js';
import { groundStations, metarReports, nearestStation, nearestMetar, aqiToPm25 } from '../services/groundSensors.js';
import { fuseVisibility } from '../services/visibilityPhysics.js';
import { findBlackspots, nearbySpots, osStatus, nationalOverview } from '../services/opensearch.js';
import { publish } from '../services/events.js';
import { loadNhSegments } from '../services/nhGeometry.js';

export const router = Router();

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

let gridPending = null;

/** Reuse one refresh across concurrent reads or the scheduled prewarm call. */
export async function refreshNhGrid(force = false) {
  const cacheKey = 'cmd:nh-grid:v4';
  const cached = force ? null : await get(cacheKey);
  if (cached) {
    const cs = cacheStats();
    return {
      ...cached,
      pipeline: {
        ...cached.pipeline,
        cacheBackend: cs.backend,
        cacheHitRate: cs.hitRate,
        fromCache: true,
      },
    };
  }
  if (!gridPending) gridPending = buildNhGrid().finally(() => { gridPending = null; });
  return gridPending;
}

async function buildNhGrid() {
  const { segments, coverage, sourceUrl } = await loadNhSegments();

  // Deduplicate into H3 Res-4 cells (~22 km edge centroids)
  const cellMap = new Map();
  for (const seg of segments) {
    if (!cellMap.has(seg.h3Res4)) {
      cellMap.set(seg.h3Res4, seg);
    }
  }

  const cellList = [...cellMap.values()];
  const anchors = cellList.map(c => {
    const [lat, lng] = cellToLatLng(c.h3Res4);
    return { lat, lng };
  });
  const batches = [];
  for (let i = 0; i < anchors.length; i += 40) batches.push(anchors.slice(i, i + 40));
  const anchorAtmospheres = [];
  for (let i = 0; i < batches.length; i += 3) {
    const wave = await Promise.all(batches.slice(i, i + 3).map(fetchCurrentAtmosphereBatch));
    anchorAtmospheres.push(...wave.flat());
  }
  const [stations, reports, allBlackspots] = await Promise.all([
    groundStations(anchors).catch(() => []),
    metarReports().catch(() => []),
    findBlackspots(cellList).catch(() => []),
  ]);

  const cells = {};
  const alerts = [];

  for (const [index, c] of cellList.entries()) {
    const slot = anchorAtmospheres[index];
    if (!slot) throw new Error(`Missing live atmosphere for NH cell ${c.h3Res4}`);

    const station = nearestStation(c, stations);
    const metar = nearestMetar(c, reports);
    const pm25 = station ? aqiToPm25(station.aqi) : slot.pm2_5;
    const air = { pm2_5: pm25, pm10: Math.max(slot.pm10, pm25), usAqi: station ? station.aqi : slot.usAqi };
    const weatherSlot = slot;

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
      airSource: station ? 'cpcb_ground' : 'cams_model',
    };

    publish('corridor.telemetry.raw', {
      lat: c.lat, lng: c.lng, h3: c.h3Res4, timestamp: new Date().toISOString(),
      effectiveVisibilityM: fused.effectiveVisibilityM, drivingSightRangeM: fused.drivingSightRangeM,
      pm2_5: fused.pm2_5, pm10: fused.pm10, dangerScore,
      airSource: station ? 'cpcb_ground' : 'cams_model', coverage,
    });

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
  if (coverage === 'sample_corridors') for (const s of segments) segmentH3Map[s.id] = s.h3Res4;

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
      coverage,
      sourceUrl,
      segmentCount: segments.length,
    },
  };

  for (const alert of alerts) if (alert.dangerScore >= 75) {
    publish('danger.alerts.high', { ...alert, timestamp: new Date().toISOString() });
  }

  await set('cmd:nh-grid:v4', payload, config.ttl.nhGrid);
  return payload;
}

router.get('/nh-grid', async (_req, res) => res.json(await refreshNhGrid()));

router.get('/overview', async (_req, res) => {
  try {
    const overview = await nationalOverview();
    if (overview) return res.json({ status: 'ok', ...overview });
  } catch (error) {
    console.warn('OpenSearch overview unavailable:', error.message);
  }
  const grid = await get('cmd:nh-grid:v4');
  res.json({ status: 'history_unavailable', totalTelemetry: 0, trend: [], alerts: grid?.alerts || [] });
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
