import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('official GeoJSON import feeds the grid and the protected refresh endpoint', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bloom-nh-'));
  const input = join(dir, 'official.geojson');
  const output = join(dir, 'prepared.geojson');
  await writeFile(input, JSON.stringify({ type: 'FeatureCollection', features: [
    { type: 'Feature', id: 'north', properties: { NH_Number: 'NH-44', lanes: 4 }, geometry: { type: 'LineString', coordinates: [[77.2, 28.6], [77.21, 28.61]] } },
    { type: 'Feature', id: 'south', properties: { NH_Number: 'NH-16', lanes: 4 }, geometry: { type: 'LineString', coordinates: [[80.2, 19.6], [80.21, 19.61]] } },
  ] }));
  process.env.NH_GEOJSON_PATH = output;
  process.env.NH_GRID_SNAPSHOT_PATH = join(dir, 'grid.json');
  process.env.NH_SOURCE_REQUIRED = 'true';
  process.env.NH_MIN_SEGMENTS = '2';
  process.env.NH_MIN_CELLS = '2';
  process.env.NODE_ENV = 'test';
  process.env.PREWARM_SECRET = 'test-secret';
  const { prepareNhGeojson } = await import('../scripts/prepNhGeojson.js');
  const metadata = await prepareNhGeojson(input, output, 'https://official.example/nh');
  assert.equal(metadata.segmentCount, 2);
  const prepared = JSON.parse(await readFile(output, 'utf8'));
  assert.equal(prepared.features[0].properties.roadAttributesSource, 'source');

  const originalFetch = globalThis.fetch;
  const now = Math.round(Date.now() / 3_600_000) * 3600;
  let rateLimited = false;
  let currentRequests = 0;
  let weatherRequests = 0;
  let airRequests = 0;
  let pauseWeather;
  let weatherStarted;
  globalThis.fetch = async (url, options) => {
    const address = String(url);
    if (address.startsWith('http://127.0.0.1:')) return originalFetch(url, options);
    if (address.includes('aviationweather')) return { ok: true, json: async () => [] };
    const air = address.includes('air-quality');
    if (address.includes('&current=')) {
      currentRequests++;
      if (air) airRequests++;
      else weatherRequests++;
      if (!air && pauseWeather) {
        weatherStarted();
        await pauseWeather;
      }
      if (rateLimited) return { ok: false, status: 429, headers: new Headers({ 'Retry-After': '120' }) };
      if (!air && weatherRequests === 1) throw new DOMException('provider timed out', 'TimeoutError');
      if (!air && weatherRequests === 3) return { ok: false, status: 503 };
      const current = air
        ? { time: now, pm2_5: 90, pm10: 120, us_aqi: 120 }
        : { time: now, visibility: 30, relative_humidity_2m: 95, precipitation: 0, temperature_2m: 20, weather_code: 0 };
      return { ok: true, json: async () => [{ current }, { current }] };
    }
    const hourly = { time: Array.from({ length: 48 }, (_, i) => now + i * 3600) };
    for (const key of air ? ['pm2_5', 'pm10', 'us_aqi'] : ['visibility', 'relative_humidity_2m', 'dew_point_2m', 'precipitation', 'temperature_2m', 'weather_code']) {
      hourly[key] = Array(48).fill(key === 'visibility' ? 8000 : key === 'relative_humidity_2m' ? 75 : key === 'pm2_5' ? 90 : key === 'pm10' ? 120 : 0);
    }
    return { ok: true, json: async () => [{ hourly }, { hourly }] };
  };
  const { app } = await import('../server.js');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const gridResponse = await originalFetch(`${base}/api/command/nh-grid`);
    assert.equal(gridResponse.status, 200);
    assert.equal(weatherRequests, 2);
    assert.equal(airRequests, 1);
    assert.match(gridResponse.headers.get('x-cache-stats'), /^hits=0;misses=/);
    const grid = await gridResponse.json();
    assert.equal(grid.pipeline.coverage, 'imported');
    assert.equal(grid.pipeline.segmentCount, 2);
    assert.equal(Object.keys(grid.cells).length, 2);
    for (const cell of Object.values(grid.cells)) {
      assert.ok(cell.safeSpeedKmh >= 11 && cell.safeSpeedKmh <= 12);
      const speedMs = cell.safeSpeedKmh / 3.6;
      assert.ok(speedMs * 1.8 + speedMs ** 2 / (2 * cell.mu * 0.75 * 9.81) <= 8);
    }
    assert.equal(grid.alerts.length, 2);
    for (const alert of grid.alerts) {
      assert.equal(alert.safeSpeedKmh, grid.cells[alert.h3Res4].safeSpeedKmh);
    }
    assert.deepEqual(grid.segmentH3Map, {});
    const snapshotPath = process.env.NH_GRID_SNAPSHOT_PATH;
    const originalSnapshot = await readFile(snapshotPath, 'utf8');
    assert.deepEqual(JSON.parse(originalSnapshot).payload.cells, grid.cells);
    const cachedResponse = await originalFetch(`${base}/api/command/nh-grid`);
    assert.match(cachedResponse.headers.get('x-cache-stats'), /^hits=1;misses=0;/);

    const denied = await originalFetch(`${base}/internal/refresh-nh-grid`, { method: 'POST' });
    assert.equal(denied.status, 403);
    let releaseWeather;
    const started = new Promise(resolve => { weatherStarted = resolve; });
    pauseWeather = new Promise(resolve => { releaseWeather = resolve; });
    const refreshPending = originalFetch(`${base}/internal/refresh-nh-grid`, { method: 'POST', headers: { 'x-prewarm-secret': 'test-secret' } });
    await started;
    try {
      const duringRefresh = await originalFetch(`${base}/api/command/nh-grid`);
      assert.equal((await duringRefresh.json()).pipeline.syncedAt, grid.pipeline.syncedAt);
      const progress = await (await originalFetch(`${base}/api/command/nh-grid/status`)).json();
      assert.equal(progress.phase, 'refreshing');
      assert.deepEqual(progress.progress, { completedCells: 0, totalCells: 2 });
      assert.equal(progress.syncedAt, grid.pipeline.syncedAt);
      assert.equal(await readFile(snapshotPath, 'utf8'), originalSnapshot);
    } finally {
      pauseWeather = null;
      releaseWeather();
    }
    const refreshed = await refreshPending;
    assert.equal(refreshed.status, 200);
    assert.equal(weatherRequests, 4);
    assert.equal(airRequests, 2);
    const newGrid = await refreshed.json();
    assert.equal(newGrid.pipeline.coverage, 'imported');
    const updatedSnapshot = await readFile(snapshotPath, 'utf8');
    assert.equal(JSON.parse(updatedSnapshot).payload.pipeline.syncedAt, newGrid.pipeline.syncedAt);
    assert.notEqual(updatedSnapshot, originalSnapshot);
    assert.equal((await originalFetch(`${base}/api/health/ready`)).status, 200);
    const status = await (await originalFetch(`${base}/api/command/nh-grid/status`)).json();
    assert.equal(status.phase, 'ready');
    assert.equal(status.cellCount, 2);
    assert.equal(status.syncedAt, newGrid.pipeline.syncedAt);
    assert.equal((await originalFetch(`${base}/api/command/trend`)).status, 400);
    const trend = await (await originalFetch(`${base}/api/command/trend?corridorId=NH-44`)).json();
    assert.deepEqual(trend, { status: 'history_unavailable', trend: [] });

    rateLimited = true;
    const refresh = () => originalFetch(`${base}/internal/refresh-nh-grid`, {
      method: 'POST', headers: { 'x-prewarm-secret': 'test-secret' },
    });
    assert.equal((await refresh()).status, 503);
    const requestsAfterLimit = currentRequests;
    assert.equal((await refresh()).status, 503);
    assert.equal(currentRequests, requestsAfterLimit);
    assert.equal(await readFile(snapshotPath, 'utf8'), updatedSnapshot);
    assert.equal((await originalFetch(`${base}/api/command/nh-grid`)).status, 200);

    const commandModule = new URL('../routes/command.js', import.meta.url).href;
    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
      globalThis.fetch = () => { throw new Error('Unexpected network request'); };
      const { refreshNhGrid } = await import(${JSON.stringify(commandModule)});
      const recovered = await refreshNhGrid();
      console.log(recovered.pipeline.syncedAt);
    `]);
    assert.equal(stdout.trim(), newGrid.pipeline.syncedAt);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});
