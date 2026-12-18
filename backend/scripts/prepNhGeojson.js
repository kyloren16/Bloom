import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { latLngToCell } from 'h3-js';
import { distanceKm } from '../geo.js';

const defaultOutput = fileURLToPath(new URL('../data/nh-national.geojson', import.meta.url));
const maxSegmentKm = 35;

function property(properties, ...names) {
  const normalized = Object.fromEntries(Object.entries(properties || {}).map(([key, value]) => [key.toLowerCase().replace(/[^a-z0-9]/g, ''), value]));
  return names.map(name => normalized[name.toLowerCase().replace(/[^a-z0-9]/g, '')]).find(value => value != null && String(value).trim());
}

function splitLine(coords, maxKm = maxSegmentKm) {
  const chunks = [];
  let current = [coords[0]];
  let length = 0;
  for (let i = 1; i < coords.length; i++) {
    let from = coords[i - 1];
    const to = coords[i];
    let remaining = distanceKm({ lat: from[1], lng: from[0] }, { lat: to[1], lng: to[0] });
    while (remaining > 0 && length + remaining >= maxKm) {
      const fraction = (maxKm - length) / remaining;
      const cut = [from[0] + (to[0] - from[0]) * fraction, from[1] + (to[1] - from[1]) * fraction];
      current.push(cut);
      chunks.push(current);
      current = [cut];
      from = cut;
      remaining = distanceKm({ lat: from[1], lng: from[0] }, { lat: to[1], lng: to[0] });
      length = 0;
    }
    current.push(to);
    length += remaining;
  }
  if (current.length > 1) chunks.push(current);
  return chunks;
}

function simplify(coords) {
  if (coords.length <= 2) return coords;
  const kept = [coords[0]];
  for (let i = 1; i < coords.length - 1; i++) {
    const last = kept.at(-1);
    if (distanceKm({ lat: last[1], lng: last[0] }, { lat: coords[i][1], lng: coords[i][0] }) >= 0.06) kept.push(coords[i]);
  }
  kept.push(coords.at(-1));
  return kept.map(([lng, lat]) => [Number(lng.toFixed(5)), Number(lat.toFixed(5))]);
}

async function* inputFeatures(path) {
  if (path.toLowerCase().endsWith('.geojsonl') || path.toLowerCase().endsWith('.jsonl')) {
    const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
    for await (const line of lines) if (line.trim()) yield JSON.parse(line);
  } else {
    const data = JSON.parse(await readFile(path, 'utf8'));
    if (data.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new Error('Expected GeoJSON FeatureCollection');
    yield* data.features;
  }
}

export async function prepareNhGeojson(inputPath, outputPath = defaultOutput, sourceUrl = '') {
  const features = [];
  const seenGeometry = new Set();
  let duplicateSegments = 0;
  let skipped = 0;
  let inputCount = 0;
  for await (const source of inputFeatures(resolve(inputPath))) {
    inputCount++;
    const props = source.properties || {};
    const roadName = String(property(props, 'road_name') || '').trim();
    const routeInName = /^(NH|NE)\s*-?\s*(\d+[A-Z]{0,2})(?:\s+([A-Z]{1,2})$|\b)/i.exec(roadName);
    const nh = String(property(props, 'nh_number', 'nh_no', 'nhno', 'nh', 'route_no', 'road_number')
      || (routeInName ? `${routeInName[1]}-${routeInName[2]}${routeInName[3] || ''}`.toUpperCase() : '')).trim();
    const isUnopened = ['status', 'road_type', 'category'].some(field =>
      /proposed|praposed|planned|under construction/i.test(String(property(props, field) || '')));
    if (!nh || isUnopened) { skipped++; continue; }
    const lines = source.geometry?.type === 'LineString' ? [source.geometry.coordinates]
      : source.geometry?.type === 'MultiLineString' ? source.geometry.coordinates : [];
    for (const [lineIndex, coords] of lines.entries()) {
      if (!Array.isArray(coords) || coords.length < 2 || coords.some(([lng, lat]) => !Number.isFinite(lat) || !Number.isFinite(lng))) { skipped++; continue; }
      for (const [partIndex, part] of splitLine(coords).entries()) {
        const geometry = simplify(part);
        const geometryKey = createHash('sha256').update(nh).update(JSON.stringify(geometry)).digest('hex');
        if (seenGeometry.has(geometryKey)) {
          duplicateSegments++;
          continue;
        }
        seenGeometry.add(geometryKey);
        const mid = geometry[Math.floor(geometry.length / 2)];
        const midLng = Number(mid[0].toFixed(5));
        const midLat = Number(mid[1].toFixed(5));
        const id = createHash('sha1').update(`${source.id ?? property(props, 'id') ?? inputCount}:${lineIndex}:${partIndex}:${nh}`).digest('hex').slice(0, 16);
        const laneLabel = String(property(props, 'lanes', 'lane_status', 'lane_statu') || '').trim();
        const rawLanes = /^\d+\s*L?$/i.test(laneLabel) ? parseInt(laneLabel, 10) : NaN;
        const totalLanes = Number.isFinite(rawLanes) && rawLanes >= 2 ? rawLanes : 4;
        const divided = totalLanes >= 4;
        const width = Number(property(props, 'width', 'carriageway_width')) || (divided ? 7 : 7.5);
        features.push({ type: 'Feature', properties: {
          id, nh, name: String(property(props, 'name', 'road_name') || nh),
          lanes: Math.ceil(totalLanes / 2),
          totalLanes, width, divided,
          maxspeed: Number(property(props, 'maxspeed', 'speed_limit')) || 90,
          surface: String(property(props, 'surface') || 'asphalt'),
          smoothness: String(property(props, 'smoothness') || 'good'),
          midLat, midLng, h3Res4: latLngToCell(midLat, midLng, 4),
          geometrySource: 'official_import',
          roadAttributesSource: Number.isFinite(rawLanes) && rawLanes >= 2 ? 'source' : 'inferred',
        }, geometry: { type: 'LineString', coordinates: geometry } });
      }
    }
  }
  if (!features.length) throw new Error('No usable NH LineString features; check the source property names and coordinates');
  const collection = { type: 'FeatureCollection', metadata: {
    sourceUrl, sourceFile: basename(inputPath), inputCount, skipped, duplicateSegments, segmentCount: features.length,
    generatedAt: new Date().toISOString(), coverage: 'imported',
  }, features };
  await mkdir(dirname(resolve(outputPath)), { recursive: true });
  await writeFile(resolve(outputPath), JSON.stringify(collection));
  return collection.metadata;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [input, output = defaultOutput, sourceUrl = ''] = process.argv.slice(2);
  if (!input) throw new Error('Usage: npm run prep:nh -- <official-export.geojson|geojsonl> [output] [sourceUrl]');
  console.log(await prepareNhGeojson(input, output, sourceUrl));
}
