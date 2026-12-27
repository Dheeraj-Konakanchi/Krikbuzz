import { randomBytes } from 'node:crypto';

const env = process.env;
const production = env.NODE_ENV === 'production';
const int = (name, fallback) => {
  const value = Number.parseInt(env[name] ?? '', 10);
  return Number.isFinite(value) ? value : fallback;
};

if (production) {
  for (const name of ['MONGODB_URI', 'JWT_SECRET']) {
    if (!env[name]) throw new Error(`${name} must be set in production`);
  }
}

export const config = {
  production,
  port: int('PORT', 4000),
  mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/krikbuzz',
  jwtSecret: env.JWT_SECRET || randomBytes(32).toString('hex'),
  redisUrl: env.REDIS_URL || '', // only needed to run more than one instance
  // The brief asks for a ball at least every 3 s; 2.5 s leaves room for a slow database write.
  ballIntervalMs: Math.min(3000, int('BALL_INTERVAL_MS', 2500)),
  ballRetentionHours: int('BALL_RETENTION_HOURS', 6),
  commentaryIntervalMs: int('AI_COMMENTARY_INTERVAL_MS', 12000),
  publicUrl: env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '',
  // Tried in this order; a provider that errors or is rate limited is skipped for a while.
  llmProviders: [
    {
      name: 'groq',
      key: env.GROQ_API_KEY,
      url: 'https://api.groq.com/openai/v1',
      model: env.GROQ_MODEL || 'openai/gpt-oss-20b',
      extra: { reasoning_effort: 'low' },
    },
    {
      name: 'gemini',
      key: env.GEMINI_API_KEY,
      url: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: env.GEMINI_MODEL || 'gemini-flash-lite-latest',
    },
    {
      name: 'openrouter',
      key: env.OPENROUTER_API_KEY,
      url: 'https://openrouter.ai/api/v1',
      model: env.OPENROUTER_MODEL || 'openai/gpt-oss-20b',
    },
    {
      name: 'custom', // any OpenAI-compatible endpoint; the tests point this at a stub
      key: env.LLM_API_KEY,
      url: env.LLM_BASE_URL,
      model: env.LLM_MODEL,
    },
  ].filter((p) => p.key && p.url && p.model),
};
