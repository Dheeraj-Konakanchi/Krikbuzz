// Minimal client for any OpenAI-compatible chat API, with failover between providers.
import { config } from '../config.js';

const COOL_DOWN_MS = 60_000;
const restingUntil = new Map(); // provider name -> epoch ms

export const aiConfigured = () => config.llmProviders.length > 0;

function parseJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no JSON in reply');
  return JSON.parse(text.slice(start, end + 1));
}

/**
 * Asks the first healthy provider for a JSON object. Returns null when none can answer in
 * time, so every caller must have a non-AI path. Never throws.
 */
export async function askForJson({ system, data, timeoutMs = 4000, maxTokens = 800 }) {
  const deadline = Date.now() + timeoutMs;
  for (const provider of config.llmProviders) {
    const remaining = deadline - Date.now();
    if (remaining < 300) break;
    if ((restingUntil.get(provider.name) ?? 0) > Date.now()) continue;
    try {
      const response = await fetch(`${provider.url}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${provider.key}` },
        body: JSON.stringify({
          model: provider.model,
          temperature: 0.4,
          max_tokens: maxTokens,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            // User text always travels as a JSON value, never inside the instructions.
            { role: 'user', content: JSON.stringify(data) },
          ],
          ...provider.extra,
        }),
        signal: AbortSignal.timeout(remaining),
      });
      if (!response.ok) {
        const wait = Number(response.headers.get('retry-after')) * 1000 || COOL_DOWN_MS;
        restingUntil.set(provider.name, Date.now() + wait);
        throw new Error(`HTTP ${response.status}`);
      }
      const body = await response.json();
      return parseJson(body.choices[0].message.content);
    } catch (error) {
      console.warn(`[ai] ${provider.name}: ${error.message}`);
    }
  }
  return null;
}
