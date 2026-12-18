import { Router } from 'express';
import { config } from '../config.js';
import { validPoint } from '../geo.js';
import { queryBlackspotsNearWaypoints } from '../services/dynamodb.js';

export const router = Router();

/** POST /api/blackspots {waypoints:[{lat,lng}]} -> nearby MoRTH accident blackspots via DynamoDB H3 or local fallback. */
router.post('/', async (req, res) => {
  const points = req.body?.waypoints;
  if (
    !Array.isArray(points) ||
    !points.length ||
    points.length > 500 ||
    !points.every(validPoint)
  ) {
    const e = new Error('Expected 1–500 valid waypoints');
    e.status = 400;
    throw e;
  }

  const hits = await queryBlackspotsNearWaypoints(points, 10);
  res.json({
    blackspots: hits.map(({ distanceKm, ...spot }) => ({
      spot,
      distanceKm,
    })),
    locationAccuracy: config.dynamodbTablePrefix
      ? hits[0]?.locationAccuracy || 'source_coordinate'
      : 'approximate_centroid',
  });
});
