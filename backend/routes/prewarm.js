import { Router } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { refreshCorridors } from './corridors.js';
import { refreshNhGrid } from './command.js';

export const router = Router();

function requirePrewarmSecret(req, res, next) {
  const supplied = req.get('x-prewarm-secret') || '';
  const expected = config.prewarmSecret;
  if (
    !expected ||
    Buffer.byteLength(supplied) !== Buffer.byteLength(expected) ||
    !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))
  ) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
}

router.use(requirePrewarmSecret);

/** EventBridge-triggered refreshes, usually delivered through a small relay Lambda. */
router.post('/prewarm', async (_req, res) =>
  res.json({ corridors: await refreshCorridors() })
);

router.post('/refresh-nh-grid', async (_req, res) =>
  res.json({ pipeline: (await refreshNhGrid(true)).pipeline })
);
