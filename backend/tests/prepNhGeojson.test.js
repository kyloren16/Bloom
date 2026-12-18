import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getResolution } from 'h3-js';
import { distanceKm } from '../geo.js';
import { prepareNhGeojson } from '../scripts/prepNhGeojson.js';

test('NH importer splits long official lines into bounded H3-tagged segments', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dyaus-prep-'));
  const input = join(dir, 'source.geojson');
  const output = join(dir, 'prepared.geojson');
  try {
    await writeFile(input, JSON.stringify({ type: 'FeatureCollection', features: [{
      type: 'Feature', id: 'nh44', properties: { NH_Number: 'NH-44', lanes: 4 },
      geometry: { type: 'LineString', coordinates: [[77.2, 28.6], [77.2, 29.5]] },
    }] }));
    const metadata = await prepareNhGeojson(input, output, 'https://official.example/source');
    assert.equal(metadata.segmentCount, 3);
    const collection = JSON.parse(await readFile(output, 'utf8'));
    assert.equal(new Set(collection.features.map(feature => feature.properties.id)).size, 3);
    for (const feature of collection.features) {
      assert.equal(getResolution(feature.properties.h3Res4), 4);
      const [a, b] = [feature.geometry.coordinates[0], feature.geometry.coordinates.at(-1)];
      assert.ok(distanceKm({ lat: a[1], lng: a[0] }, { lat: b[1], lng: b[0] }) <= 35.1);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
