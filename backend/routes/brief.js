import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  generateRegionalBrief,
  SUPPORTED_LANGUAGES,
} from '../services/bedrock.js';

export const router = Router();

/** Dedicated 15 req/min per-IP limiter on uncached Bedrock brief calls. */
const briefLimiter = rateLimit({
  windowMs: 60_000,
  limit: 15,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    error: 'Rate limit exceeded for /api/brief (max 15 requests per minute).',
  },
});

/** POST /api/brief { telemetry, language } -> uncached Pan-India Amazon Bedrock brief. */
router.post('/', briefLimiter, async (req, res) => {
  const body = req.body || {};
  const language = String(body.language ?? body.lang ?? 'en')
    .trim()
    .toLowerCase();

  if (!SUPPORTED_LANGUAGES[language]) {
    return res.status(400).json({
      error: `Unsupported language '${language}'. Supported: ${Object.keys(SUPPORTED_LANGUAGES).join(', ')}`,
      supportedLanguages: Object.keys(SUPPORTED_LANGUAGES),
    });
  }

  const telemetry =
    body.telemetry && typeof body.telemetry === 'object'
      ? body.telemetry
      : body;

  const hasTelemetryKeys =
    telemetry &&
    typeof telemetry === 'object' &&
    !Array.isArray(telemetry) &&
    Object.keys(telemetry).some((k) => k !== 'language' && k !== 'lang');

  if (!hasTelemetryKeys) {
    return res.status(400).json({
      error: 'Expected route telemetry object in request body',
    });
  }

  const result = await generateRegionalBrief(telemetry, language);
  res.json(result);
});
