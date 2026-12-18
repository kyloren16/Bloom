import {
  BedrockRuntimeClient,
  ConverseCommand,
} from '@aws-sdk/client-bedrock-runtime';
import { config } from '../config.js';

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

const client = new BedrockRuntimeClient({ region: config.awsRegion });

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

function buildLocalFallbackBrief(telemetry, languageCode) {
  const languageLabel = SUPPORTED_LANGUAGES[languageCode];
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
    `[Local Fallback Brief — ${languageLabel}]`,
    `Corridor: ${origin} -> ${destination} (${distanceKm}).`,
    `Minimum fused visibility: ${minVis}. Peak danger score: ${maxDanger}.`,
    safeSpeed
      ? `Estimated speed ceiling in worst segment: ${safeSpeed}.`
      : 'Drive within visible stopping distance and use low-beam headlamps in reduced visibility.',
  ].join(' ');
}

/**
 * Generate an uncached Pan-India regional driving brief via Amazon Bedrock.
 * Every request invokes Bedrock fresh without Valkey caching.
 */
export async function generateRegionalBrief(telemetry, languageCode = 'en') {
  const lang = String(languageCode || 'en').toLowerCase();
  if (!SUPPORTED_LANGUAGES[lang]) {
    const err = new Error(
      `Unsupported language '${languageCode}'. Supported: ${Object.keys(SUPPORTED_LANGUAGES).join(', ')}`
    );
    err.status = 400;
    throw err;
  }

  const systemPrompt = buildSystemPrompt(lang);
  const userMessage = `Generate a Pan-India driver safety brief strictly from this live route telemetry JSON:\n${JSON.stringify(telemetry)}`;

  try {
    const response = await client.send(
      new ConverseCommand({
        modelId: config.bedrockModelId,
        system: [{ text: systemPrompt }],
        messages: [
          {
            role: 'user',
            content: [{ text: userMessage }],
          },
        ],
        inferenceConfig: {
          maxTokens: 600,
          temperature: 0.2,
        },
      })
    );

    const text = (response.output?.message?.content || [])
      .map((block) => block.text)
      .filter(Boolean)
      .join('\n')
      .trim();

    if (!text) {
      throw new Error('Bedrock returned an empty brief');
    }

    return {
      brief: text,
      language: lang,
      languageName: SUPPORTED_LANGUAGES[lang],
      modelId: config.bedrockModelId,
      source: 'bedrock',
      cached: false,
      generatedAt: new Date().toISOString(),
    };
  } catch (error) {
    if (config.requireAwsServices) {
      const err = new Error(`Bedrock brief failed: ${error.message}`);
      err.status = 503;
      throw err;
    }
    console.warn('Bedrock unavailable locally, using fallback brief:', error.message);
    return {
      brief: buildLocalFallbackBrief(telemetry, lang),
      language: lang,
      languageName: SUPPORTED_LANGUAGES[lang],
      modelId: config.bedrockModelId,
      source: 'local_fallback',
      cached: false,
      generatedAt: new Date().toISOString(),
    };
  }
}
