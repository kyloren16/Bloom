import { distanceKm } from '../geo.js';

const mirrors = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const MIRROR_TIMEOUT_MS = 2000;
export const ROAD_BUDGET_MS = 6500;
let mirrorIndex = 0;
let openUntil = 0;

export function inferRoad(distanceKmAlong, hints = []) {
  const hint = hints.find(item => distanceKmAlong >= item.startKm && distanceKmAlong <= item.endKm) || hints.at(-1) || {};
  const text = `${hint.name || ''} ${hint.ref || ''}`;
  const motorway = hint.isMotorway || /expressway|expy/i.test(text);
  const trunk = !motorway && (/NH[- ]?\d+|highway/i.test(text) || hint.speedKmh >= 56);
  return {
    lanes: motorway ? 3 : trunk ? 2 : 1,
    totalLanes: motorway ? 6 : trunk ? 4 : 2,
    width: motorway ? 10.5 : 7,
    surface: 'asphalt', smoothness: 'good',
    highwayType: motorway ? 'motorway' : trunk ? 'trunk' : 'primary',
    name: hint.name || '', ref: hint.ref || '', maxspeed: motorway ? 100 : trunk ? 80 : 60,
    divided: motorway || trunk, osmWayId: null, lit: null, hazard: null,
    levelCrossing: false, source: 'class_estimated',
  };
}

export function wayToRoadMeta(way) {
  const tags = way.tags || {};
  const cls = tags.highway || 'primary';
  const divided = tags.oneway === 'yes' || ['motorway', 'trunk'].includes(cls);
  const lanes = Math.max(1, parseInt(tags.lanes, 10) || (cls === 'motorway' ? 3 : 2));
  return {
    lanes: divided ? lanes : Math.ceil(lanes / 2),
    totalLanes: divided ? lanes * 2 : lanes,
    width: parseFloat(tags.width) || lanes * 3.5,
    surface: tags.surface || 'asphalt', smoothness: tags.smoothness || 'good',
    highwayType: cls, name: tags.name || '', ref: tags.ref || '',
    maxspeed: parseInt(tags.maxspeed, 10) || 80,
    divided, osmWayId: way.id, lit: tags.lit ?? null,
    hazard: tags.hazard ?? null,
    levelCrossing: tags.railway === 'level_crossing', source: 'osm',
  };
}

async function query(chunk, budgetSignal) {
  const ql = `[out:json][timeout:20];(${chunk.map(point =>
    `way(around:120,${point.lat.toFixed(5)},${point.lng.toFixed(5)})[highway];` +
    `node(around:120,${point.lat.toFixed(5)},${point.lng.toFixed(5)})[railway=level_crossing];`,
  ).join('')});out tags geom;`;
  let lastError;
  for (let attempt = 0; attempt < mirrors.length; attempt++) {
    if (budgetSignal.aborted) throw budgetSignal.reason;
    const index = (mirrorIndex + attempt) % mirrors.length;
    try {
      const response = await fetch(mirrors[index], {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(ql)}`,
        signal: AbortSignal.any([budgetSignal, AbortSignal.timeout(MIRROR_TIMEOUT_MS)]),
      });
      if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
      const json = await response.json();
      mirrorIndex = index;
      return json.elements || [];
    } catch (error) {
      lastError = error;
      if (budgetSignal.aborted || /429|504/.test(error.message)) break;
    }
  }
  openUntil = Date.now() + 60_000;
  throw lastError || new Error('Overpass unavailable');
}

/** Bound all Overpass chunks together; infer remaining road geometry from route hints. */
export async function roadBatch(points, hints = [], budgetMs = ROAD_BUDGET_MS) {
  const out = new Array(points.length).fill(null);
  const budgetSignal = AbortSignal.timeout(budgetMs);
  if (Date.now() >= openUntil) for (let start = 0; start < points.length; start += 20) {
    if (budgetSignal.aborted) break;
    const chunk = points.slice(start, start + 20);
    try {
      const elements = await query(chunk, budgetSignal);
      const ways = elements.filter(element => element.type === 'way' && element.geometry?.length);
      const crossings = elements.filter(element => element.tags?.railway === 'level_crossing');
      for (let i = 0; i < chunk.length; i++) {
        const point = chunk[i];
        let best = null;
        let bestDist = 0.18;
        for (const way of ways) for (const coordinate of way.geometry) {
          const distance = distanceKm(point, { lat: coordinate.lat, lng: coordinate.lon });
          if (distance < bestDist) { bestDist = distance; best = way; }
        }
        if (best) {
          const meta = wayToRoadMeta(best);
          if (crossings.some(item => distanceKm(point, { lat: item.lat, lng: item.lon }) < 0.12)) meta.levelCrossing = true;
          out[start + i] = meta;
        }
      }
    } catch {
      break;
    }
  }
  return out.map((road, i) => road || (() => {
    for (let radius = 1; radius <= 3; radius++) {
      const neighbour = out[i - radius] || out[i + radius];
      if (neighbour) return { ...neighbour, source: 'interpolated' };
    }
    return inferRoad(points[i].distanceKm || 0, hints);
  })());
}
