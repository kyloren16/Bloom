import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getResolution } from 'h3-js';
import { distanceKm } from '../geo.js';
import { prepareNhGeojson } from '../scripts/prepNhGeojson.js';

test('NH importer splits long official lines into bounded H3-tagged segments', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bloom-prep-'));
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

test('GatiShakti export keeps numbered, existing routes and deduplicates repeated geometry', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bloom-gatishakti-'));
  const input = join(dir, 'source.geojson');
  const output = join(dir, 'prepared.geojson');
  const row = (id, road_name, status, lane_statu) => ({
    type: 'Feature',
    properties: { id, road_name, status, lane_statu, road_type: 'National Highway' },
    geometry: { type: 'LineString', coordinates: [[77.2, 28.6], [77.2, 28.7]] },
  });
  try {
    await writeFile(input, JSON.stringify({ type: 'FeatureCollection', features: [
      row('1', 'NH-130 CD', 'EXISTING', '2L'),
      row('2', 'NH-130 CD', 'EXISTING', '2L'),
      row('3', 'NH-44', 'PRAPOSED', '6L'),
      row('4', 'NE4', 'UNDER CONSTRUCTION', '6L'),
      row('5', 'Delete', 'EXISTING', null),
    ] }));
    const metadata = await prepareNhGeojson(input, output);
    assert.equal(metadata.segmentCount, 1);
    assert.equal(metadata.duplicateSegments, 1);
    assert.equal(metadata.skipped, 3);
    const { features } = JSON.parse(await readFile(output, 'utf8'));
    assert.equal(features[0].properties.nh, 'NH-130CD');
    assert.equal(features[0].properties.totalLanes, 2);
    assert.equal(features[0].properties.roadAttributesSource, 'source');
    assert.equal(features[0].properties.divided, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
