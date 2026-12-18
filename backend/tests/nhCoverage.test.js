import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('strict nationwide mode rejects undersized geometry on every attempt', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dyaus-nh-coverage-'));
  const path = join(dir, 'tiny.geojson');
  await writeFile(path, JSON.stringify({ type: 'FeatureCollection', features: [{
    type: 'Feature', properties: { id: 'one', nh: 'NH-1', midLat: 28.6, midLng: 77.2 },
    geometry: { type: 'LineString', coordinates: [[77.2, 28.6], [77.21, 28.61]] },
  }] }));
  process.env.NH_GEOJSON_PATH = path;
  process.env.NH_SOURCE_REQUIRED = 'true';
  process.env.NH_MIN_SEGMENTS = '1000';
  process.env.NH_MIN_CELLS = '250';
  try {
    const { loadNhSegments } = await import('../services/nhGeometry.js');
    await assert.rejects(loadNhSegments(), /coverage too small/);
    await assert.rejects(loadNhSegments(), /coverage too small/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
