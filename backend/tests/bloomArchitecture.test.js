import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ddbStatus,
  getActiveDangerAlerts,
  getCorridorHistory,
  queryBlackspotsNearWaypoints,
} from '../services/dynamodb.js';
import { wayToRoadMeta, inferRoad } from '../services/overpass.js';
import { analyzeRoads } from '../routes/roads.js';
import { metarReports } from '../services/groundSensors.js';
import { get, cacheStats } from '../cache.js';
import { SUPPORTED_LANGUAGES } from '../services/bedrock.js';

test('DynamoDB service degrades cleanly in local dev without DYNAMODB_TABLE_PREFIX', async () => {
  assert.equal(await ddbStatus(), 'disabled');
  assert.deepEqual(await getCorridorHistory('yamuna', 24), []);
  assert.deepEqual(await getActiveDangerAlerts(30), []);

  // Near Mukarba Chowk, Delhi (bs-001 in bundled MoRTH JSON)
  const spots = await queryBlackspotsNearWaypoints(
    [{ lat: 28.7245, lng: 77.1612 }],
    10
  );
  assert.ok(spots.length >= 1);
  assert.ok(spots[0].distanceKm <= 10);
  assert.ok(spots[0].h3_r5);
});

test('Overpass divided-highway width fix and uncached road analysis', async () => {
  const dividedWay = wayToRoadMeta({
    id: 9001,
    tags: {
      highway: 'motorway',
      oneway: 'yes',
      lanes: '2',
      lit: 'no',
      railway: 'level_crossing',
    },
  });
  assert.equal(dividedWay.divided, true);
  assert.equal(dividedWay.totalLanes, 4);
  assert.ok(dividedWay.width >= 11);
  assert.equal(dividedWay.lit, 'no');
  assert.equal(dividedWay.levelCrossing, true);

  const inferredMotorway = inferRoad(10, [
    { startKm: 0, endKm: 50, name: 'Samruddhi Expy', isMotorway: true },
  ]);
  assert.equal(inferredMotorway.totalLanes, 6);
  assert.equal(inferredMotorway.divided, true);
  assert.equal(inferredMotorway.source, 'class_estimated');

  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount++;
    return {
      ok: true,
      json: async () => ({
        elements: [
          {
            type: 'way',
            id: 77,
            tags: { highway: 'trunk', oneway: 'yes', lanes: '2' },
            geometry: [{ lat: 19.076, lon: 72.8777 }],
          },
        ],
      }),
    };
  };

  try {
    const before = cacheStats();
    const first = await analyzeRoads([{ lat: 19.076, lng: 72.8777, distanceKm: 0 }]);
    const second = await analyzeRoads([{ lat: 19.076, lng: 72.8777, distanceKm: 0 }]);
    const after = cacheStats();

    assert.equal(first[0].source, 'osm');
    assert.equal(second[0].source, 'osm');
    // Uncached: both calls hit Overpass directly and do not increment cache stats
    assert.equal(fetchCount, 2);
    assert.equal(after.hits, before.hits);
    assert.equal(after.misses, before.misses);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Pan-India METAR queries all 12 airports and caches under bloom:metar:india', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = '';
  const nowIso = new Date().toISOString();

  globalThis.fetch = async (url) => {
    requestedUrl = String(url);
    return {
      ok: true,
      json: async () => [
        { icaoId: 'VABB', visib: 4, reportTime: nowIso },
        { icaoId: 'VOBL', visib: 6, reportTime: nowIso },
        { icaoId: 'VEGT', visib: 2, reportTime: nowIso },
      ],
    };
  };

  try {
    const reports = await metarReports();
    for (const icao of [
      'VIDP',
      'VABB',
      'VOBL',
      'VOMM',
      'VECC',
      'VOHS',
      'VEGT',
      'VAAH',
      'VOCI',
      'VICG',
      'VILK',
      'VIJP',
    ]) {
      assert.ok(requestedUrl.includes(icao), `Expected ${icao} in METAR URL`);
    }
    assert.equal(reports.length, 3);
    const cached = await get('bloom:metar:india');
    assert.ok(Array.isArray(cached) && cached.length === 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('All 11 Pan-India languages are supported for Bedrock briefs', () => {
  assert.deepEqual(
    Object.keys(SUPPORTED_LANGUAGES).sort(),
    ['as', 'bn', 'en', 'gu', 'hi', 'kn', 'ml', 'mr', 'pa', 'ta', 'te']
  );
});
