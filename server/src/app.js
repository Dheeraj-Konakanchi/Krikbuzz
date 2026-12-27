import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { aiConfigured } from './ai/llm.js';
import { HttpError } from './lib/errors.js';
import { authRouter } from './routes/auth.js';
import { matchesRouter } from './routes/matches.js';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist');

export function createApp(manager, hub) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // one proxy in front (Render, Railway), so req.ip is the fan's
  app.use(helmet({
    contentSecurityPolicy: {
      directives: { 'connect-src': ["'self'", 'ws:', 'wss:'], 'upgrade-insecure-requests': null },
    },
  }));
  app.use(cors()); // safe to open: auth is a Bearer header, never a cookie
  app.use(compression());
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.get('/api/health/details', (req, res) => res.json({
    status: 'ok',
    ai: aiConfigured() ? 'configured' : 'fallback only',
    bowling: manager.leading,
    uptimeSeconds: Math.round(process.uptime()),
    matches: [...manager.engines.values()].map((e) => ({ id: e.id, status: e.status, lastSeq: e.lastSeq, viewers: e.viewers() })),
  }));
  app.use('/api/auth', authRouter);
  app.use('/api/matches', matchesRouter(manager, hub));
  app.use('/api', () => { throw new HttpError(404, 'not_found', 'No such endpoint'); });

  // The built React app. Hashed assets are cached forever, everything else is revalidated.
  app.use(express.static(DIST, {
    setHeaders: (res, file) => {
      res.setHeader('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  }));
  app.use((req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) || path.extname(req.path)) throw new HttpError(404, 'not_found', 'Not found');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(DIST, 'index.html'), (error) => error && next(new HttpError(404, 'not_built', 'Run npm run build first')));
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message, code: error.code });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON', code: 'invalid_json' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'The request body is too large', code: 'too_large' });
    console.error(error);
    return res.status(500).json({ error: 'Something went wrong on our side. Try again', code: 'internal' });
  });
  return app;
}
