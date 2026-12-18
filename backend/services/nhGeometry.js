import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { latLngToCell, isValidCell, getResolution } from 'h3-js';
import { config } from '../config.js';

const preparedPath = fileURLToPath(new URL('../data/nh-national.geojson', import.meta.url));
const samplePath = fileURLToPath(new URL('../../src/data/national_highways.json', import.meta.url));
let loaded = null;

function fromPrepared(collection) {
  if (collection.type !== 'FeatureCollection' || !Array.isArray(collection.features)) throw new Error('Invalid NH GeoJSON');
  const segments = collection.features.map(feature => {
    const props = feature.properties || {};
    const midpoint = feature.geometry?.coordinates?.[Math.floor(feature.geometry.coordinates.length / 2)];
    const lat = Number(props.midLat ?? midpoint?.[1]);
    const lng = Number(props.midLng ?? midpoint?.[0]);
    if (!props.id || !props.nh || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('NH feature is missing valid id, NH number, or midpoint');
    const h3Res4 = props.h3Res4 || latLngToCell(lat, lng, 4);
    if (!isValidCell(h3Res4) || getResolution(h3Res4) !== 4) throw new Error('NH feature contains invalid H3 resolution-4 cell');
    return {
      id: String(props.id), nh: String(props.nh), name: String(props.name || props.nh), lat, lng,
      h3Res4,
      maxspeed: Number(props.maxspeed) || 90,
      lanes: Number(props.lanes) || 2,
      width: Number(props.width) || 7.5,
      divided: Boolean(props.divided),
      surface: props.surface || 'asphalt', smoothness: props.smoothness || 'good',
    };
  });
  if (!segments.length) throw new Error('Prepared NH GeoJSON contains no segments');
  return { segments, coverage: 'imported', sourceUrl: collection.metadata?.sourceUrl || '' };
}

function fromSample(raw) {
  const segments = [];
  for (const corridor of raw.corridors || []) {
    for (let i = 0; i < corridor.points.length - 1; i++) {
      const [lat1, lng1] = corridor.points[i];
      const [lat2, lng2] = corridor.points[i + 1];
      const lat = Number(((lat1 + lat2) / 2).toFixed(4));
      const lng = Number(((lng1 + lng2) / 2).toFixed(4));
      segments.push({
        id: `${corridor.nh.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${i}`,
        nh: corridor.nh, name: corridor.name, lat, lng,
        h3Res4: latLngToCell(lat, lng, 4), maxspeed: corridor.maxspeed,
        lanes: corridor.lanes, width: corridor.width || 7.5, divided: corridor.divided,
        surface: corridor.surface || 'asphalt', smoothness: corridor.smoothness || 'good',
      });
    }
  }
  return { segments, coverage: 'sample_corridors', sourceUrl: '' };
}

export async function loadNhSegments() {
  if (loaded) return loaded;
  try {
    let collection;
    if (config.nhGeojsonUrl) {
      const response = await fetch(config.nhGeojsonUrl, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`NH GeoJSON HTTP ${response.status}`);
      collection = await response.json();
    } else {
      collection = JSON.parse(await readFile(config.nhGeojsonPath || preparedPath, 'utf8'));
    }
    const prepared = fromPrepared(collection);
    if (config.requireNationwide) {
      const cells = new Set(prepared.segments.map(segment => segment.h3Res4)).size;
      if (prepared.segments.length < config.nhMinSegments || cells < config.nhMinCells) {
        throw new Error(`NH coverage too small: ${prepared.segments.length} segments in ${cells} H3 cells`);
      }
    }
    loaded = prepared;
  } catch (error) {
    if (config.requireNationwide || config.nhGeojsonUrl || config.nhGeojsonPath) {
      const unavailable = new Error(`Nationwide NH geometry unavailable: ${error.message}`);
      unavailable.status = 503;
      throw unavailable;
    }
    loaded = fromSample(JSON.parse(await readFile(samplePath, 'utf8')));
  }
  return loaded;
}
