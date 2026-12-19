import {
  BedrockRuntimeClient,
  ConverseCommand,
} from '@aws-sdk/client-bedrock-runtime';
import { config } from '../config.js';
import { generateGeminiBrief } from './gemini.js';

export const SUPPORTED_LANGUAGES = {
  en: 'English',
  hi: 'Hindi (हिन्दी)',
  bn: 'Bengali (বাংলা)',
  mr: 'Marathi (मराठी)',
  ta: 'Tamil (தமிழ்)',
  te: 'Telugu (తెలుగు)',
  kn: 'Kannada (ಕನ್ನಡ)',
  gu: 'Gujarati (ગુજરાતી)',
  pa: 'Punjabi (ਪੰਜਾਬੀ)',
  ml: 'Malayalam (മലയാളം)',
  as: 'Assamese (অসমীয়া)',
};

const client = new BedrockRuntimeClient({ region: config.awsRegion, maxAttempts: 1 });

function buildSystemPrompt(languageCode) {
  const languageLabel = SUPPORTED_LANGUAGES[languageCode];
  return [
    'You are Bloom, an All-India highway visibility and road-safety telemetry assistant.',
    `Write your entire response in ${languageLabel} (ISO code: ${languageCode}).`,
    'Adapt your driving safety brief dynamically to the route telemetry provided:',
    '- Indo-Gangetic Plains winter fog and PM2.5 smog inversions',
    '- Western Ghats and Northeast hill orographic mist, steep grades, and blind curves',
    '- Monsoon precipitation visibility drops and wet-pavement stopping distances',
    '- Arid western desert dust haze, coarse PM10 plumes, and crosswinds',
    'Rules:',
    '1. Ground every metric, location, visibility distance, speed recommendation, and hazard strictly in the supplied telemetry JSON. Never invent blackspots, weather values, or road features.',
    '2. Keep the brief concise and structured. Describe supplied speed ceilings as model estimates and never round them up.',
  ].join('\n');
}

function buildLocalFallbackBrief(telemetry) {
  const origin = telemetry.originLabel || telemetry.origin?.label || 'Origin';
  const destination =
    telemetry.destinationLabel || telemetry.destination?.label || 'Destination';
  const distanceKm = Number.isFinite(telemetry.distanceKm)
    ? `${telemetry.distanceKm.toFixed(1)} km`
    : 'route';
  const minVis = Number.isFinite(telemetry.minVisibilityM)
    ? `${Math.round(telemetry.minVisibilityM)} m`
    : 'N/A';
  const maxDanger = Number.isFinite(telemetry.maxDangerScore)
    ? `${Math.round(telemetry.maxDangerScore)}/100`
    : 'N/A';
  const safeSpeed = Number.isFinite(telemetry.recommendedSafeSpeedKmh)
    ? `${Math.floor(telemetry.recommendedSafeSpeedKmh)} km/h`
    : null;

  return [
    '[Local summary in English]',
    `Corridor: ${origin} -> ${destination} (${distanceKm}).`,
    `Minimum fused visibility: ${minVis}. Peak danger score: ${maxDanger}.`,
    safeSpeed
      ? `Estimated speed ceiling in worst segment: ${safeSpeed}.`
      : 'Drive within visible stopping distance and use low-beam headlamps in reduced visibility.',
  ].join(' ');
}

// Bound the wait even if AWS credential resolution has not reached the HTTP request.
async function withProviderTimeout(ms, generate) {
  const signal = AbortSignal.timeout(ms);
  let onAbort;
  const deadline = new Promise((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([generate(signal), deadline]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

/** Generate an uncached brief with Bedrock, optional Gemini, or a local summary. */
export async function generateRegionalBrief(telemetry, languageCode = 'en') {
  const lang = String(languageCode || 'en').toLowerCase();
  if (!Object.hasOwn(SUPPORTED_LANGUAGES, lang)) {
    const err = new Error(
      `Unsupported language '${languageCode}'. Supported: ${Object.keys(SUPPORTED_LANGUAGES).join(', ')}`
    );
    err.status = 400;
    throw err;
  }

  const systemPrompt = buildSystemPrompt(lang);
  const userMessage = `Generate a concise Pan-India driver safety brief from this route telemetry JSON:\n${JSON.stringify(telemetry)}`;
  const result = (brief, source, modelId, language = lang) => ({
    brief,
    language,
    languageName: SUPPORTED_LANGUAGES[language],
    modelId,
    source,
    cached: false,
    generatedAt: new Date().toISOString(),
  });

  try {
    // The browser allows 25 seconds. Reserve time for Gemini and the response.
    const response = await withProviderTimeout(8_000, (abortSignal) =>
      client.send(
        new ConverseCommand({
          modelId: config.bedrockModelId,
          system: [{ text: systemPrompt }],
          messages: [{ role: 'user', content: [{ text: userMessage }] }],
          inferenceConfig: { maxTokens: 600, temperature: 0.2 },
        }),
        { abortSignal },
      ),
    );
    const text = (response.output?.message?.content || [])
      .map((block) => block.text)
      .filter(Boolean)
      .join('\n')
      .trim();
    if (response.stopReason !== 'end_turn' || !text) {
      throw new Error('Bedrock did not return a complete brief');
    }
    return result(text, 'bedrock', config.bedrockModelId);
  } catch (error) {
    console.warn('Bedrock brief unavailable:', error.name);
  }

  if (config.geminiApiKey) {
    try {
      const text = await withProviderTimeout(12_000, (signal) =>
        generateGeminiBrief({
          apiKey: config.geminiApiKey,
          modelId: config.geminiModelId,
          systemPrompt,
          userMessage,
          signal,
        }),
      );
      return result(text, 'gemini', config.geminiModelId);
    } catch (error) {
      console.warn('Gemini brief unavailable:', error.message);
    }
  }

  return result(buildLocalFallbackBrief(telemetry), 'local_fallback', null, 'en');
}
