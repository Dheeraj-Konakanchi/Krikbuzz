import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { BUCKETS } from '../../../shared/predictions.js';
import { askTheMatch } from '../ai/ask.js';
import { moderate } from '../ai/moderation.js';
import { parseSince } from '../engine/hub.js';
import { leaderboard } from '../engine/predictions.js';
import { isPushEndpoint, pushPublicKey } from '../engine/push.js';
import { requireAdmin, requireUser } from '../lib/auth.js';
import { HttpError, isDuplicateKey, parse } from '../lib/errors.js';
import { takeChatAllowance } from '../lib/chatAllowance.js';
import { Ball, ChatMessage, Match, Prediction, PushSubscription, Summary } from '../models.js';

const CHAT_LIMIT = 5;
const CHAT_WINDOW_MS = 10_000;
const ALERT_HOURS = 6;

const text = (max, message) => z.string(message).trim().min(1, message).max(max, `Keep it under ${max} characters`);
const bucket = z.string('Choose a runs bucket').transform((b) => b.replace(/[\u2013\u2014]/g, '-').replace(/\s/g, ''))
  .pipe(z.enum(BUCKETS, `bucket must be one of ${BUCKETS.join(', ')}`));
const chatView = (m) => ({ id: String(m._id), userId: String(m.userId), name: m.userName, text: m.text, createdAt: m.createdAt });
const predictionView = (p) => ({
  id: String(p._id), game: p.game, innings: p.innings, over: p.over, bucket: p.bucket,
  status: p.status, actualRuns: p.actualRuns, points: p.points, createdAt: p.createdAt,
});

export function matchesRouter(manager, hub) {
  const router = Router();
  const askLimit = rateLimit({
    windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many questions. Wait a minute and ask again', code: 'rate_limited' },
  });

  router.param('id', (req, res, next, id) => {
    req.engine = manager.engine(id);
    if (!req.engine) throw new HttpError(404, 'match_not_found', 'No such match');
    next();
  });

  router.get('/', (req, res) => res.json({ matches: [...manager.engines.values()].map((e) => e.overview()) }));

  router.get('/:id', (req, res) => {
    const { engine } = req;
    res.json({
      match: { ...engine.overview(), squads: engine.match.teams.map(({ name, players }) => ({ name, players })) },
      state: engine.state,
      lastSeq: engine.lastSeq,
      openOver: engine.openOver,
      viewers: engine.viewers(),
    });
  });

  // Every ball after `since`, in order. The stored JSON is sent as it is, without re-encoding.
  router.get('/:id/balls', async (req, res) => {
    const { engine } = req;
    const frames = await engine.framesAfter(parseSince(req.query.since) ?? 0);
    res.type('json').send(`{"balls":[${frames.map((f) => f.json).join(',')}],"lastSeq":${engine.lastSeq},"oldestSeq":${engine.oldestSeq}}`);
  });

  // ---- Predictions ----
  const predictBody = z.object({
    over: z.coerce.number().int().min(1).max(20).optional(),
    innings: z.coerce.number().int().min(1).max(2).optional(),
    bucket,
  });

  const predict = async (req, res) => {
    const { engine, user } = req;
    const { over, innings, bucket: choice } = parse(predictBody, req.body);
    const open = engine.openOver;
    // Another instance may have bowled the first ball a moment ago, so ask the stored balls too.
    const started = open && !manager.leading && await Ball.exists({ matchId: engine.id, ...open });
    if (!open || started || (engine.state.result && !engine.match.loops)) {
      throw new HttpError(409, 'over_locked', 'That over has started, so predictions are closed');
    }
    if ((over && over !== open.over) || (innings && innings !== open.innings)) {
      throw new HttpError(409, 'over_locked', `Over ${over ?? open.over} is not open. You can predict over ${open.over} of innings ${open.innings}`);
    }
    try {
      const prediction = await Prediction.create({ matchId: engine.id, userId: user._id, userName: user.name, ...open, bucket: choice });
      res.status(201).json({ prediction: predictionView(prediction) });
    } catch (error) {
      if (isDuplicateKey(error)) throw new HttpError(409, 'already_predicted', `You already predicted over ${open.over}`);
      throw error;
    }
  };
  router.post(['/:id/predictions', '/:id/predict'], requireUser, predict);

  router.get('/:id/predictions', requireUser, async (req, res) => {
    const rows = await Prediction.find({ matchId: req.engine.id, userId: req.user._id }).sort({ _id: -1 }).limit(20).lean();
    res.json({ predictions: rows.map(predictionView), openOver: req.engine.openOver, buckets: BUCKETS });
  });

  router.get('/:id/leaderboard', async (req, res) => res.json({ leaderboard: await leaderboard(req.engine.id) }));

  // ---- Chat ----
  router.get(['/:id/chat', '/:id/messages'], async (req, res) => {
    const rows = await ChatMessage.find({ matchId: req.engine.id }).sort({ _id: -1 }).limit(50).lean();
    res.json({ messages: rows.reverse().map(chatView) });
  });

  router.post(['/:id/chat', '/:id/messages'], requireUser, async (req, res) => {
    const { engine, user } = req;
    const message = parse(text(300, 'Write a message first'), req.body?.text ?? req.body?.message);
    // Counted before moderation, so blocked messages use up the allowance too.
    const waitMs = await takeChatAllowance(`${engine.id}:${user._id}`, CHAT_LIMIT, CHAT_WINDOW_MS);
    if (waitMs) {
      const seconds = Math.ceil(waitMs / 1000);
      res.set('Retry-After', String(seconds));
      throw new HttpError(429, 'rate_limited', `Slow down: 5 messages every 10 seconds. Try again in ${seconds} s`);
    }
    const { blocked } = await moderate(message);
    if (blocked) throw new HttpError(422, 'message_blocked', 'That message was blocked because it looks abusive');
    const saved = await ChatMessage.create({ matchId: engine.id, userId: user._id, userName: user.name, text: message });
    const view = chatView(saved);
    hub.broadcast(engine.id, { type: 'chat', message: view });
    res.status(201).json({ message: view });
  });

  // ---- AI ----
  router.post('/:id/ask', askLimit, async (req, res) => {
    const { engine } = req;
    const question = parse(text(300, 'Ask a question first'), req.body?.question ?? req.body?.q);
    res.json(await askTheMatch(question, { state: engine.state, match: engine.match, lastBall: engine.lastBall }));
  });

  router.get('/:id/summaries', async (req, res) => {
    const rows = await Summary.find({ matchId: req.engine.id }, { _id: 0 }).sort({ game: -1, innings: -1 }).limit(4).lean();
    res.json({ summaries: rows });
  });

  // ---- Wicket alerts ----
  router.get('/:id/push', (req, res) => res.json({ publicKey: pushPublicKey() }));

  const subscription = z.object({
    endpoint: z.string().max(1000).refine(isPushEndpoint, 'Unknown push service'),
    keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
  });
  router.post('/:id/push', requireUser, async (req, res) => {
    const { endpoint, keys } = parse(subscription, req.body);
    const expiresAt = new Date(Date.now() + ALERT_HOURS * 3600_000);
    await PushSubscription.updateOne({ endpoint }, { $set: { keys, matchId: req.engine.id, userId: req.user._id, expiresAt } }, { upsert: true });
    res.status(201).json({ expiresAt });
  });
  router.delete('/:id/push', requireUser, async (req, res) => {
    const { endpoint } = parse(z.object({ endpoint: z.string() }), req.body);
    await PushSubscription.deleteOne({ endpoint, userId: req.user._id });
    res.status(204).end();
  });

  // ---- Admin ----
  const simulateBody = z.object({
    action: z.enum(['start', 'pause']).optional(),
    balls: z.coerce.number().int().min(1).max(60).optional(),
  });
  router.post('/:id/simulate', requireAdmin, async (req, res) => {
    const { engine } = req;
    const { action, balls } = parse(simulateBody, req.body);
    if (action === 'pause' && engine.match.loops) throw new HttpError(409, 'always_live', 'The demo match is always live and cannot be paused');
    let bowled = 0;
    for (; bowled < (balls ?? 0); bowled += 1) {
      if (bowled && engine.state.result && !engine.match.loops) break;
      // null: another instance bowled that ball first, and it has now been read. Try once more.
      if (!await engine.bowl()) await engine.bowl();
    }
    if (action === 'pause' || action === 'start' || !balls) {
      const running = action !== 'pause';
      await Match.updateOne({ _id: engine.id }, { running });
      engine.setRunning(running);
      if (!running) engine.stop();
      else if (manager.leading) engine.start(); // otherwise the leader sees the change within 2 s
    }
    hub.broadcast(engine.id, { type: 'status', status: engine.status });
    res.json({ matchId: engine.id, status: engine.status, running: engine.match.running, bowled, lastSeq: engine.lastSeq });
  });

  return router;
}
