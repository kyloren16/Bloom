import { Router } from 'express';
import { corridors, config } from '../config.js';
import { get, set } from '../cache.js';
import { computeRoute } from './route.js';
import { analyzeAtmosphere } from './atmosphere.js';
import { analyzeRoads } from './roads.js';

export const router = Router();

let pending = null;

/** Refresh four corridor summaries. */
export async function refreshCorridors() {
  if (pending) return pending;

  pending = (async () => {
    const summaries = [];
    for (const c of corridors) {
      try {
        const route = await computeRoute(c);
        const points = route.samples.filter(
          (_, i) => i % 4 === 0 || i === route.samples.length - 1
        );
        const [atmosphere, roads] = await Promise.all([
          analyzeAtmosphere(points),
          analyzeRoads(points, route.stepHints),
        ]);

        summaries.push({
          id: c.id,
          name: c.name,
          highway: c.highway,
          status: 'ok',
          distanceKm: route.distanceKm,
          minVisibilityM: Math.min(
            ...atmosphere.map((x) => x.current.effectiveVisibilityM)
          ),
          maxDangerScore: Math.max(...atmosphere.map((x) => x.dangerScore)),
          unlitSegments: roads.filter((r) => r.lit === 'no').length,
          analyzedAt: new Date().toISOString(),
        });
      } catch (e) {
        summaries.push({
          id: c.id,
          name: c.name,
          highway: c.highway,
          status: 'unavailable',
          reason: e.message,
          analyzedAt: new Date().toISOString(),
        });
      }
    }

    await set('bloom:corridors:live', summaries, config.ttl.corridors);
    return summaries;
  })().finally(() => {
    pending = null;
  });

  return pending;
}

/** GET /api/corridors/live -> pre-warmed status cards. */
router.get('/live', async (req, res) => {
  const cached = await get('bloom:corridors:live');
  res.json({
    corridors: cached || (await refreshCorridors()),
    cached: !!cached,
  });
});
