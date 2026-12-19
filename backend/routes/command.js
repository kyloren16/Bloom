import { Router } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { latLngToCell, cellToLatLng } from 'h3-js';
import { config, corridors } from '../config.js';
import { get, set, cacheStats } from '../cache.js';
import { distanceKm, upstreamRetryDelayMs, validPoint } from '../geo.js';
import { analyzeAtmosphere } from './atmosphere.js';
import { analyzeRoads } from './roads.js';
import { fetchCurrentAtmosphereBatch } from '../services/openMeteo.js';
import {
  groundStations,
  metarReports,
  nearestStation,
  nearestMetar,
  aqiToPm25,
} from '../services/groundSensors.js';
import { fuseVisibility, stoppingSpeedKmh } from '../services/visibilityPhysics.js';
import {
  queryBlackspotsNearWaypoints,
  ddbStatus,
  getCorridorHistory,
  getActiveDangerAlerts,
} from '../services/dynamodb.js';
import { publish } from '../services/events.js';
import { loadNhSegments } from '../services/nhGeometry.js';

export const router = Router();

const NH_GRID_CACHE_KEY = 'bloom:nh:grid:r4:v3';

const clamp01 = (v) => Math.min(1, Math.max(0, v));

function calcDangerScore(
  segment,
  visibilityM,
  pm25,
  pm10,
  precipitation,
  humidity,
  nearestBsDistKm
) {
  const mu =
    precipitation > 0 || humidity >= 92 || visibilityM < 1000 ? 0.45 : 0.7;
  const v = Math.min(8000, Math.max(40, visibilityM));
  const visRisk = clamp01(1 - Math.log(v / 40) / Math.log(8000 / 40));

  let r25 = 0;
  if (pm25 > 250) r25 = 0.88 + 0.12 * clamp01((pm25 - 250) / 150);
  else if (pm25 > 120) r25 = 0.58 + 0.3 * ((pm25 - 120) / 130);
  else if (pm25 > 60) r25 = 0.28 + 0.3 * ((pm25 - 60) / 60);
  else if (pm25 > 20) r25 = 0.28 * ((pm25 - 20) / 40);
  const r10 = clamp01((pm10 - 50) / 400);
  const particulateRisk = Math.max(r25, r10 * 0.85);

  const atmosphere = clamp01(
    Math.max(visRisk, particulateRisk * 0.9) * 0.78 +
      (visRisk + particulateRisk) * 0.14
  );
  const widthRisk = clamp01((11 - (segment.width || 7.5)) / 6);
  const geometry = clamp01(
    widthRisk * 0.6 +
      (segment.divided ? 0 : 0.45) +
      (segment.lanes <= 1 ? 0.35 : segment.lanes === 2 ? 0.15 : 0)
  );
  const surface =
    segment.smoothness === 'intermediate'
      ? 0.25
      : segment.surface === 'concrete'
        ? 0.15
        : 0.05;
  const blackspot =
    nearestBsDistKm == null
      ? 0
      : nearestBsDistKm <= 1
        ? 1
        : clamp01(1 - (nearestBsDistKm - 1) / 7);

  const surfPenalty = Math.max(0, surface - 0.05);
  const posted = segment.maxspeed || 90;
  const riskScale = Math.max(
    0.32,
    1 - (0.2 * geometry + 0.2 * surfPenalty + 0.35 * blackspot + 0.18 * atmosphere)
  );
  const blackspotMin = Math.min(posted, 50);
  const blackspotCap = blackspotMin + (posted - blackspotMin) * (1 - blackspot);
  const advisoryPosted = Math.min(
    posted,
    blackspotCap,
    Math.max(15, posted * riskScale)
  );
  const visSafe = stoppingSpeedKmh(mu, Math.floor(visibilityM), advisoryPosted);
  const safeSpeedKmh = Math.floor(visSafe * (1 - 0.1 * blackspot));
  const weightedBase =
    0.45 * atmosphere + 0.22 * geometry + 0.18 * surface + 0.15 * blackspot;
  const atmoPeak = atmosphere * 0.92;
  const infraPeak = Math.max(
    geometry * 0.42,
    surface * 0.58,
    blackspot * 0.72
  );
  const overdriveRisk =
    clamp01((posted - safeSpeedKmh) / Math.max(20, posted)) * 0.82;

  const dangerScore = Math.round(
    100 *
      clamp01(
        Math.max(
          weightedBase,
          atmoPeak,
          infraPeak,
          0.58 * weightedBase + 0.48 * overdriveRisk
        )
      )
  );
  return { dangerScore, safeSpeedKmh, mu };
}

let gridPending = null;
let gridCooldown = null;
let gridCheckpoint = null;
let latestGrid = null;
let snapshotLoad = null;
let gridScheduled = false;
let gridProgress = null;
let nextGridRefreshAt = null;
let lastGridFailureAt = null;

function geometryFingerprint(segments) {
  return createHash('sha256').update(JSON.stringify(segments)).digest('hex');
}

async function restoreGrid() {
  if (!config.nhGridSnapshotPath) return;
  try {
    const { geometry, payload } = JSON.parse(await readFile(config.nhGridSnapshotPath, 'utf8'));
    const { segments } = await loadNhSegments();
    const expectedCells = new Set(segments.map((segment) => segment.h3Res4));
    if (geometry === geometryFingerprint(segments)
      && Number.isFinite(Date.parse(payload?.pipeline?.syncedAt))
      && Object.keys(payload.cells).length === expectedCells.size
      && [...expectedCells].every((cell) => Object.hasOwn(payload.cells, cell))) {
      latestGrid = payload;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not restore NH grid snapshot:', error.message);
  }
}

async function saveGrid(segments, payload) {
  const path = config.nhGridSnapshotPath;
  if (!path) return;
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify({ geometry: geometryFingerprint(segments), payload }), { flag: 'wx' });
    await rename(temporary, path);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

/** The single-instance API refreshes on startup if needed, then every eight hours. */
export function startNhGridSchedule() {
  if (!config.requireNationwide && !config.nhGeojsonPath && !config.nhGeojsonUrl) return () => {};
  gridScheduled = true;
  const intervalMs = config.ttl.nhGrid * 1000;
  let stopped = false;
  let timer;
  const tick = async () => {
    snapshotLoad ??= restoreGrid();
    await snapshotLoad;
    if (stopped) return;
    const lastStart = Date.parse(latestGrid?.pipeline.refreshStartedAt) || Date.parse(latestGrid?.pipeline.syncedAt);
    const ageMs = Number.isFinite(lastStart) ? Date.now() - lastStart : intervalMs;
    let nextIn = intervalMs - ageMs;
    if (nextIn <= 0) {
      const startedAt = Date.now();
      nextGridRefreshAt = startedAt + intervalMs;
      try {
        await refreshNhGrid(true);
      } catch (error) {
        console.warn('Scheduled NH grid refresh failed:', error.message);
      }
      nextIn = Math.max(1000, startedAt + intervalMs - Date.now(), (gridCooldown?.until ?? 0) - Date.now());
    }
    if (!stopped) {
      nextGridRefreshAt = Date.now() + nextIn;
      timer = setTimeout(tick, nextIn).unref();
    }
  };
  void tick();
  return () => {
    stopped = true;
    gridScheduled = false;
    nextGridRefreshAt = null;
    clearTimeout(timer);
  };
}

/** Reuse one refresh across concurrent reads or the scheduled prewarm call. */
export async function refreshNhGrid(force = false) {
  snapshotLoad ??= restoreGrid();
  await snapshotLoad;
  const sharedGrid = force ? null : await get(NH_GRID_CACHE_KEY);
  const cached = force ? null : latestGrid ?? sharedGrid;
  if (cached) {
    const cs = cacheStats();
    return {
      ...cached,
      pipeline: {
        ...cached.pipeline,
        cacheBackend: cs.backend,
        cacheHitRate: cs.hitRate,
        fromCache: true,
        stale: Date.now() - Date.parse(cached.pipeline.syncedAt) >= config.ttl.nhGrid * 1000,
      },
    };
  }
  if (!gridPending) {
    if (gridCooldown && Date.now() < gridCooldown.until) throw gridCooldown.error;
    if (gridScheduled && !force) {
      const error = new Error('Waiting for the first scheduled nationwide grid');
      error.status = 503;
      throw error;
    }
    gridPending = buildNhGrid().catch((error) => {
      lastGridFailureAt = new Date().toISOString();
      throw error;
    }).finally(() => {
      gridProgress = null;
      gridPending = null;
    });
  }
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
  const anchors = cellList.map((c) => {
    const [lat, lng] = cellToLatLng(c.h3Res4);
    return { lat, lng };
  });
  const batches = [];
  for (let i = 0; i < anchors.length; i += 40) {
    batches.push(anchors.slice(i, i + 40));
  }
  if (gridCheckpoint?.segments !== segments || Date.now() - gridCheckpoint.startedAt >= 15 * 60_000) {
    gridCheckpoint = { segments, startedAt: Date.now(), nextBatch: 0, readings: [] };
  }
  const checkpoint = gridCheckpoint;
  gridProgress = { completedCells: checkpoint.readings.length, totalCells: anchors.length };
  for (let index = checkpoint.nextBatch; index < batches.length; index++) {
    // Weather and air quality each charge for multiple locations in a batch.
    if (index > 0) await delay(10_000);
    try {
      checkpoint.readings.push(...await fetchCurrentAtmosphereBatch(batches[index]));
      checkpoint.nextBatch = index + 1;
      gridProgress.completedCells = checkpoint.readings.length;
    } catch (error) {
      const timedOut = error.name === 'TimeoutError';
      if (!timedOut && ![429, 502, 503, 504].includes(error.upstreamStatus)) throw error;
      const reason = timedOut ? 'Open-Meteo request timed out' : error.message;
      const unavailable = new Error(`Nationwide telemetry temporarily unavailable (${reason})`, { cause: error });
      unavailable.status = 503;
      gridCooldown = {
        until: Date.now() + Math.max(60_000, upstreamRetryDelayMs(error.upstreamRetryAfter)),
        error: unavailable,
      };
      throw unavailable;
    }
  }
  const anchorAtmospheres = checkpoint.readings;
  const [stations, reports, allBlackspots] = await Promise.all([
    groundStations(anchors).catch(() => []),
    metarReports().catch(() => []),
    queryBlackspotsNearWaypoints(cellList, 10).catch(() => []),
  ]);

  const cells = {};
  const alerts = [];

  for (const [index, c] of cellList.entries()) {
    const slot = anchorAtmospheres[index];
    if (!slot) {
      throw new Error(`Missing live atmosphere for NH cell ${c.h3Res4}`);
    }

    const station = nearestStation(c, stations);
    const metar = nearestMetar(c, reports);
    const pm25 = station ? aqiToPm25(station.aqi) : slot.pm2_5;
    const air = {
      pm2_5: pm25,
      pm10: Math.max(slot.pm10, pm25),
      usAqi: station ? station.aqi : slot.usAqi,
    };

    const fused = fuseVisibility(slot, air, metar);
    let nearestBsDistKm = null;
    for (const bs of allBlackspots) {
      const d = distanceKm(c, bs);
      if (d <= 10 && (nearestBsDistKm === null || d < nearestBsDistKm)) {
        nearestBsDistKm = d;
      }
    }
    const { dangerScore, safeSpeedKmh, mu } = calcDangerScore(
      c,
      fused.effectiveVisibilityM,
      fused.pm2_5,
      fused.pm10,
      fused.precipitation,
      fused.humidity,
      nearestBsDistKm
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
      visibilitySource: fused.limitingSource,
      observedAt: new Date(slot.timestampMs).toISOString(),
    };

    publish('corridor.telemetry.raw', {
      corridorId: c.nh || c.h3Res4,
      lat: c.lat,
      lng: c.lng,
      h3: c.h3Res4,
      timestamp: new Date().toISOString(),
      effectiveVisibilityM: fused.effectiveVisibilityM,
      drivingSightRangeM: fused.drivingSightRangeM,
      pm2_5: fused.pm2_5,
      pm10: fused.pm10,
      dangerScore,
      airSource: station ? 'cpcb_ground' : 'cams_model',
      coverage,
    });

    if (
      dangerScore >= 45 ||
      fused.pm2_5 >= 140 ||
      fused.effectiveVisibilityM <= 800
    ) {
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
        mu,
      });
    }
  }

  alerts.sort((a, b) => b.dangerScore - a.dangerScore || b.pm2_5 - a.pm2_5);

  const segmentH3Map = {};
  if (coverage === 'sample_corridors') {
    for (const s of segments) segmentH3Map[s.id] = s.h3Res4;
  }

  const dynamodbStatus = await ddbStatus().catch(() => 'offline');
  const cs = cacheStats();

  const payload = {
    cells,
    segmentH3Map,
    alerts: alerts.slice(0, 12),
    pipeline: {
      cacheBackend: cs.backend,
      cacheHitRate: cs.hitRate,
      dynamodbStatus,
      h3Resolution: 4,
      cellCount: Object.keys(cells).length,
      refreshStartedAt: new Date(checkpoint.startedAt).toISOString(),
      syncedAt: new Date().toISOString(),
      fromCache: false,
      coverage,
      sourceUrl,
      segmentCount: segments.length,
    },
  };

  for (const alert of alerts) {
    if (alert.dangerScore >= 75) {
      publish('danger.alerts.high', {
        ...alert,
        h3: alert.h3Res4,
        timestamp: new Date().toISOString(),
      });
    }
  }

  await saveGrid(segments, payload);
  latestGrid = payload;
  lastGridFailureAt = null;
  await set(NH_GRID_CACHE_KEY, payload, config.ttl.nhGrid);
  gridCheckpoint = null;
  return payload;
}

function summarizeHourlyTrend(items) {
  const buckets = new Map();
  for (const item of items) {
    if (!item.timestamp) continue;
    const hourKey = `${item.timestamp.slice(0, 13)}:00:00.000Z`;
    let bucket = buckets.get(hourKey);
    if (!bucket) {
      bucket = {
        timestamp: hourKey,
        count: 0,
        dangerSum: 0,
        dangerCount: 0,
        minVisibilityM: null,
        peakPm25: null,
      };
      buckets.set(hourKey, bucket);
    }
    bucket.count += 1;
    if (Number.isFinite(item.dangerScore)) {
      bucket.dangerSum += item.dangerScore;
      bucket.dangerCount++;
    }
    if (Number.isFinite(item.effectiveVisibilityM)) {
      bucket.minVisibilityM =
        bucket.minVisibilityM === null
          ? item.effectiveVisibilityM
          : Math.min(bucket.minVisibilityM, item.effectiveVisibilityM);
    }
    if (Number.isFinite(item.pm2_5)) {
      bucket.peakPm25 =
        bucket.peakPm25 === null
          ? item.pm2_5
          : Math.max(bucket.peakPm25, item.pm2_5);
    }
  }

  return [...buckets.values()]
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    .map((b) => ({
      timestamp: b.timestamp,
      count: b.count,
      meanDangerScore: b.dangerCount ? Math.round((b.dangerSum / b.dangerCount) * 10) / 10 : null,
      minVisibilityM: b.minVisibilityM,
      peakPm25: b.peakPm25,
    }));
}

router.get('/nh-grid', async (_req, res) => res.json(await refreshNhGrid()));

router.get('/nh-grid/status', async (_req, res) => {
  snapshotLoad ??= restoreGrid();
  await snapshotLoad;
  const pipeline = (latestGrid ?? await get(NH_GRID_CACHE_KEY))?.pipeline ?? null;
  res.set('Cache-Control', 'no-store').json({
    phase: gridPending ? 'refreshing' : lastGridFailureAt ? 'refresh_failed' : pipeline ? 'ready' : 'waiting',
    progress: gridProgress,
    syncedAt: pipeline?.syncedAt ?? null,
    nextRefreshAt: nextGridRefreshAt ? new Date(nextGridRefreshAt).toISOString() : null,
    cellCount: pipeline?.cellCount ?? 0,
    segmentCount: pipeline?.segmentCount ?? 0,
    coverage: pipeline?.coverage ?? null,
    stale: !!pipeline && Date.now() - Date.parse(pipeline.syncedAt) >= config.ttl.nhGrid * 1000,
  });
});

router.get('/trend', async (req, res) => {
  const corridorId = typeof req.query.corridorId === 'string' ? req.query.corridorId.trim() : '';
  if (!corridorId || corridorId.length > 120) return res.status(400).json({ error: 'Expected corridorId' });
  if (!config.dynamodbTablePrefix) return res.json({ status: 'history_unavailable', trend: [] });
  try {
    const items = await getCorridorHistory(corridorId, 24);
    res.json({ status: 'ok', trend: summarizeHourlyTrend(items) });
  } catch {
    res.status(503).json({ error: 'Corridor history is temporarily unavailable' });
  }
});

router.get('/overview', async (req, res) => {
  if (config.dynamodbTablePrefix) {
    try {
      const corridorIds = req.query.corridorId
        ? [String(req.query.corridorId)]
        : corridors.map((c) => c.id);
      const [historySets, alerts] = await Promise.all([
        Promise.all(corridorIds.map((id) => getCorridorHistory(id, 24))),
        getActiveDangerAlerts(30),
      ]);
      const items = historySets.flat();
      return res.json({
        status: 'ok',
        totalTelemetry: items.length,
        trend: summarizeHourlyTrend(items),
        alerts: alerts.map((alert) => {
          // Older rows may contain a rounded-up speed and lack friction data.
          if (!Number.isFinite(alert.visibilityM) || !Number.isFinite(alert.safeSpeedKmh)) return alert;
          return {
            ...alert,
            safeSpeedKmh: Math.floor(stoppingSpeedKmh(alert.mu ?? 0.45, alert.visibilityM, alert.safeSpeedKmh)),
          };
        }),
      });
    } catch (error) {
      console.warn('DynamoDB overview unavailable:', error.message);
    }
  }

  snapshotLoad ??= restoreGrid();
  await snapshotLoad;
  const grid = latestGrid ?? await get(NH_GRID_CACHE_KEY);
  res.json({
    status: 'history_unavailable',
    totalTelemetry: 0,
    trend: [],
    alerts: grid?.alerts || [],
  });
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
    analyzeRoads(
      [point],
      [
        {
          startKm: 0,
          endKm: 10,
          name: nh,
          ref: nh,
          speedKmh: /expy|expressway/i.test(nh) ? 100 : 80,
          isMotorway: /expy|expressway/i.test(nh),
        },
      ]
    ).catch(() => null),
    queryBlackspotsNearWaypoints([point], 10).catch(() => []),
  ]);

  let closestSpot = spotsList[0] || null;
  if (!closestSpot && !config.dynamodbTablePrefix) {
    const wideSpots = await queryBlackspotsNearWaypoints([point], 60).catch(
      () => []
    );
    closestSpot = wideSpots[0] || null;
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
      ? {
          ...closestSpot,
          distanceKm: Math.round(closestSpot.distanceKm * 10) / 10,
        }
      : null,
  });
});
