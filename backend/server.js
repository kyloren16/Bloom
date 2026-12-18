import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { rateLimit } from 'express-rate-limit';
import pinoHttp from 'pino-http';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import {
  cacheStats,
  cacheRequestContext,
  requestCacheStats,
  closeCache,
} from './cache.js';
import { closeEvents } from './services/events.js';
import { router as health } from './routes/health.js';
import { router as anchor } from './routes/anchor.js';
import { router as places } from './routes/places.js';
import { router as route } from './routes/route.js';
import { router as atmosphere } from './routes/atmosphere.js';
import { router as roads } from './routes/roads.js';
import { router as blackspots } from './routes/blackspots.js';
import { router as corridors } from './routes/corridors.js';
import { router as prewarm } from './routes/prewarm.js';
import { router as command, startNhGridSchedule } from './routes/command.js';
import { router as brief } from './routes/brief.js';

export const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet());
app.use(
  cors({
    origin: (origin, cb) =>
      cb(null, !origin || config.allowedOrigins.includes(origin)),
  })
);
app.use(compression());
app.use(express.json({ limit: '1mb' }));
app.use(
  pinoHttp({
    name: 'bloom-api',
    redact: ['req.headers.x-prewarm-secret', 'req.headers.authorization'],
    autoLogging: process.env.NODE_ENV !== 'test',
  })
);
app.use(
  '/api',
  rateLimit({
    windowMs: 60000,
    limit: 120,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  })
);

app.use((req, res, next) =>
  cacheRequestContext.run({ hits: 0, misses: 0 }, next)
);

app.use((req, res, next) => {
  const start = performance.now();
  const send = res.json.bind(res);
  res.json = (body) => {
    if (req.originalUrl.startsWith('/api/')) {
      const s = requestCacheStats();
      const latencyMs = Math.round(performance.now() - start);
      const hitRate = Math.round(
        (100 * s.hits) / Math.max(1, s.hits + s.misses)
      );
      res.set(
        'X-Cache-Stats',
        `hits=${s.hits};misses=${s.misses};hitRate=${hitRate}%;backend=${cacheStats().backend};latencyMs=${latencyMs}`
      );
      res.set('X-Response-Time', `${latencyMs}ms`);
    }
    return send(body);
  };
  next();
});

app.use('/api/health', health);
app.use('/api/anchor', anchor);
app.use('/api/places', places);
app.use('/api/route', route);
app.use('/api/atmosphere', atmosphere);
app.use('/api/roads', roads);
app.use('/api/blackspots', blackspots);
app.use('/api/corridors', corridors);
app.use('/internal', prewarm);
app.use('/api/command', command);
app.use('/api/brief', brief);

app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  req.log?.error({ err }, 'request failed');
  res
    .status(err.status || 500)
    .json({ error: err.status ? err.message : 'Internal server error' });
});

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === process.argv[1]
) {
  const server = app.listen(config.port, () =>
    console.log(`Bloom API listening on ${config.port}`)
  );
  const stopNhGridSchedule = startNhGridSchedule();
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    stopNhGridSchedule();
    server.close();
    await Promise.allSettled([closeEvents(), closeCache()]);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
