import test from 'node:test';
import assert from 'node:assert/strict';
import { roadBatch } from '../services/overpass.js';

test('backend Overpass uses live tags when fast and inferred metadata when stalled', async () => {
  const originalFetch = globalThis.fetch;
  const point = { lat: 28.6, lng: 77.2, distanceKm: 0 };
  const hints = [{ startKm: 0, endKm: 5, name: 'NH 44', ref: 'NH 44', speedKmh: 70 }];
  try {
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ elements: [
      { type: 'way', id: 42, tags: { highway: 'trunk', lit: 'no' }, geometry: [{ lat: 28.6, lon: 77.2 }] },
    ] }) });
    const live = await roadBatch([point], hints, 100);
    assert.equal(live[0].source, 'osm');
    assert.equal(live[0].lit, 'no');

    globalThis.fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    const started = performance.now();
    const inferred = await roadBatch([point], hints, 40);
    assert.ok(performance.now() - started < 1000);
    assert.equal(inferred[0].source, 'class_estimated');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
