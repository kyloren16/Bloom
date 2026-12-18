import { Router } from 'express';
import { cell, validPoint } from '../geo.js';
import { roadBatch } from '../services/overpass.js';
import { publish } from '../services/events.js';

export const router = Router();

/** POST /api/roads {waypoints:[{lat,lng,distanceKm}],stepHints:[]} -> uncached live OSM road metadata. */
export async function analyzeRoads(waypoints, hints = []) {
  if (
    !Array.isArray(waypoints) ||
    !waypoints.length ||
    waypoints.length > 500 ||
    !waypoints.every(validPoint)
  ) {
    const e = new Error('Expected 1–500 valid waypoints');
    e.status = 400;
    throw e;
  }

  const roads = await roadBatch(waypoints, hints);

  waypoints.forEach((p, i) => {
    const road = roads[i];
    if (
      road.source === 'osm' &&
      (road.hazard || road.levelCrossing || road.lit === 'no')
    ) {
      publish('incidents.verified.live', {
        lat: p.lat,
        lng: p.lng,
        h3: cell(p),
        timestamp: new Date().toISOString(),
        source: 'OSM',
        hazard: road.hazard,
        levelCrossing: road.levelCrossing,
        unlit: road.lit === 'no',
        osmWayId: road.osmWayId,
      });
    }
  });

  return roads;
}

router.post('/', async (req, res) =>
  res.json({
    roads: await analyzeRoads(req.body?.waypoints, req.body?.stepHints),
  })
);
