import assert from 'node:assert/strict';
import test from 'node:test';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { config } from '../config.js';
import { generateRegionalBrief } from '../services/bedrock.js';

test('regional brief tries Bedrock, then configured Gemini, then an English summary', async (t) => {
  const previousKey = config.geminiApiKey;
  t.after(() => { config.geminiApiKey = previousKey; });
  config.geminiApiKey = 'test-key';
  const telemetry = { originLabel: 'Delhi', destinationLabel: 'Agra' };
  let bedrockResult = {
    stopReason: 'end_turn',
    output: { message: { content: [{ text: 'Bedrock brief' }] } },
  };
  t.mock.method(BedrockRuntimeClient.prototype, 'send', async () => {
    if (!bedrockResult) throw new Error('Unavailable');
    return bedrockResult;
  });
  let geminiResult = {
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Gemini brief' }] } }],
  };
  const gemini = t.mock.method(globalThis, 'fetch', async (_url, request) => {
    assert.equal(request.headers['x-goog-api-key'], 'test-key');
    const body = JSON.parse(request.body);
    assert.match(body.systemInstruction.parts[0].text, /Hindi/);
    assert.match(body.contents[0].parts[0].text, /Delhi/);
    return Response.json(geminiResult);
  });

  assert.equal((await generateRegionalBrief(telemetry, 'hi')).source, 'bedrock');
  assert.equal(gemini.mock.callCount(), 0);

  bedrockResult = null;
  const backup = await generateRegionalBrief(telemetry, 'hi');
  assert.equal(backup.source, 'gemini');
  assert.equal(backup.brief, 'Gemini brief');
  assert.equal(backup.language, 'hi');
  assert.equal(gemini.mock.callCount(), 1);

  geminiResult = { candidates: [{ finishReason: 'MAX_TOKENS' }] };
  const local = await generateRegionalBrief(telemetry, 'hi');
  assert.equal(local.source, 'local_fallback');
  assert.equal(local.language, 'en');
  assert.equal(local.modelId, null);

  config.geminiApiKey = '';
  assert.equal((await generateRegionalBrief(telemetry, 'hi')).source, 'local_fallback');
  assert.equal(gemini.mock.callCount(), 2);
});
