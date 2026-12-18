import { Router } from 'express';
import { analyzeAtmosphere } from './atmosphere.js';

export const router = Router();

/** GET /api/anchor -> live fused Yamuna Expressway landing snapshot. */
router.get('/', async (req, res) => {
  const a = (await analyzeAtmosphere([{ lat: 28.4595, lng: 77.502 }]))[0];
  res.json({
    status: 'ok',
    lat: a.lat,
    lng: a.lng,
    visibility: a.current.effectiveVisibilityM,
    drivingSightRangeM: a.current.drivingSightRangeM,
    rawModelVisibilityM: a.current.rawModelVisibilityM,
    smogVisibilityM: a.current.smogVisibilityM,
    humidity: a.current.humidity,
    temperature: a.current.temperature,
    pm2_5: a.current.pm2_5,
    pm10: a.current.pm10,
    pm25Source: a.current.pm25Source,
    rawCamsPm25: a.current.rawCamsPm25,
    airSource: a.current.airSource,
    visSource: a.current.visSource,
    observedAt: new Date(a.current.timestampMs).toISOString(),
  });
});
