export async function generateGeminiBrief({ apiKey, modelId, systemPrompt, userMessage, signal }) {
  const model = encodeURIComponent(modelId);
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        generationConfig: {
          maxOutputTokens: 1024,
        },
      }),
      signal,
    },
  );
  if (!response.ok) throw new Error(`Gemini HTTP ${response.status}`);

  const result = await response.json();
  const candidate = result.candidates?.[0];
  const text = candidate?.content?.parts
    ?.filter((part) => !part.thought && typeof part.text === 'string')
    .map((part) => part.text)
    .join('')
    .trim();
  if (candidate?.finishReason !== 'STOP' || !text) {
    throw new Error('Gemini did not return a complete brief');
  }
  return text;
}
