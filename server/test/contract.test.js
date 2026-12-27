// The brief's contract, checked over real HTTP and WebSocket against a real MongoDB.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { bucketFor, pointsFor } from '../../shared/predictions.js';
import { listen, sleep, startApp, startLlmStub } from './helpers.js';

process.env.BALL_INTERVAL_MS = '200';
process.env.AI_COMMENTARY_INTERVAL_MS = '300';
let app;
let stub;
let llmMode = 'normal';

before(async () => {
  stub = await startLlmStub((system, data) => {
    if (llmMode === 'down') throw new Error('down');
    if (system.startsWith('You moderate')) return { block: data.message.includes('sneaky insult'), reason: 'abuse' };
    if (system.startsWith('You are a lively')) return { lines: data.balls.map((b) => ({ seq: b.seq, text: `Fresh from the box: ${b.bowler} bowls to ${b.batter}.` })) };
    if (system.startsWith('You route')) {
      if (data.question.includes('blasting')) return { query: 'top_scorer', player: null, team: null, innings: null, over: null };
      if (data.question.includes('Kohli')) return { query: 'player', player: 'Virat Kohli' };
      return { query: 'none' };
    }
    return { summary: 'A fine innings.', highlights: ['Someone made 9999.', 'b', 'c'] }; // ungrounded on purpose
  });
  app = await startApp();
}, { timeout: 90_000 });
after(async () => { await app?.stop(); stub?.close(); });

test('GET /api/health', async () => {
  const { status, body } = await app.call('GET', '/api/health');
  assert.equal(status, 200);
  assert.deepEqual(body, { status: 'ok' });
});

test('signup and login return a token and user; roles cannot be claimed', async () => {
  const credentials = { email: 'New.Fan@Test.dev', password: 'password123' };
  const signup = await app.call('POST', '/api/auth/signup', { body: { ...credentials, name: 'New Fan', role: 'admin' } });
  assert.equal(signup.status, 201);
  assert.equal(typeof signup.body.token, 'string');
  assert.equal(signup.body.user.role, 'fan');
  assert.ok(!JSON.stringify(signup.body).includes('$2'), 'no password hash');
  const login = await app.call('POST', '/api/auth/login', { body: credentials });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.id, signup.body.user.id);
  assert.equal((await app.call('POST', '/api/auth/signup', { body: { ...credentials, name: 'x' } })).status, 409);
  assert.equal((await app.call('POST', '/api/auth/login', { body: { ...credentials, password: 'wrong-one' } })).status, 401);
  assert.equal((await app.call('POST', '/api/auth/login', { body: { email: { $gt: '' }, password: { $gt: '' } } })).status, 400);
  assert.equal((await app.call('POST', '/api/auth/signup', { body: { email: 'bad', password: 'password123', name: 'x' } })).status, 400);
  assert.equal((await app.call('GET', '/api/auth/me', { token: `${login.body.token}x` })).status, 401);
});

test('GET /api/matches lists the always-live demo', async () => {
  const { body } = await app.call('GET', '/api/matches');
  assert.equal(body.matches.find((m) => m.id === 'demo').status, 'live');
  assert.equal(body.matches.find((m) => m.id === 'opener').status, 'completed');
});

test('GET /balls?since returns every later ball in order', async () => {
  const all = (await app.call('GET', '/api/matches/opener/balls?since=0')).body.balls;
  assert.deepEqual(all.map((b) => b.seq), all.map((_, i) => i + 1));
  const later = (await app.call('GET', '/api/matches/opener/balls?since=100')).body.balls;
  assert.equal(later[0].seq, 101);
  assert.equal(later.length, all.length - 100);
  assert.ok(later.every((b) => b.type === 'ball' && b.commentary));
  assert.equal((await app.call('GET', '/api/matches/opener/balls?since=99999')).body.balls.length, 0);
  assert.equal((await app.call('GET', '/api/matches/nope/balls')).status, 404);
});

test('POST /simulate is admin only', async () => {
  const fan = await app.newFan();
  assert.equal((await app.call('POST', '/api/matches/derby/simulate')).status, 401);
  assert.equal((await app.call('POST', '/api/matches/derby/simulate', { token: fan.token })).status, 403);
  const reply = await app.call('POST', '/api/matches/derby/simulate', { token: await app.admin(), body: { balls: 1 } });
  assert.equal(reply.status, 200);
  assert.equal(reply.body.bowled, 1);
  assert.equal((await app.call('POST', '/api/matches/demo/simulate', { token: await app.admin(), body: { action: 'pause' } })).status, 409);
});

test('predictions: next over only, once per fan, locked, scored, on the leaderboard', async () => {
  const admin = await app.admin();
  const bowl = (balls) => app.call('POST', '/api/matches/derby/simulate', { token: admin, body: { balls } });
  const path = '/api/matches/derby/predictions';
  const fan = await app.newFan('Scorer');
  const { openOver } = (await app.call('GET', '/api/matches/derby')).body;
  const pick = { innings: openOver.innings, over: openOver.over, bucket: '6-10' };

  assert.equal((await app.call('POST', path, { body: pick })).status, 401);
  assert.equal((await app.call('POST', path, { token: fan.token, body: { ...pick, bucket: '7-8' } })).status, 400);
  const other = await app.newFan('Big Over');
  assert.equal((await app.call('POST', path, { token: other.token, body: { ...pick, bucket: '11+' } })).status, 201);
  assert.equal((await app.call('POST', path, { token: fan.token, body: { ...pick, over: openOver.over + 1 } })).status, 409);

  // Ten simultaneous requests: exactly one may win.
  const burst = await Promise.all(Array.from({ length: 10 }, () => app.call('POST', path, { token: fan.token, body: pick })));
  assert.deepEqual(burst.map((r) => r.status).sort(), [201, ...Array(9).fill(409)]);

  const socket = listen(`${app.wsBase}/ws?matchId=derby`);
  await socket.opened;
  const engine = app.manager.engine('derby');
  while (engine.lastBall.over !== openOver.over) await bowl(1);
  const late = await app.newFan('Late');
  const locked = await app.call('POST', path, { token: late.token, body: pick });
  assert.equal(locked.status, 409);
  assert.equal(locked.body.code, 'over_locked');

  while (!engine.state.innings[0].overs.find((o) => o.over === openOver.over).complete) await bowl(1);
  const settled = await socket.until((m) => m.type === 'over_settled' && m.over === openOver.over);
  const { runs } = engine.state.innings[0].overs.find((o) => o.over === openOver.over);
  assert.equal(settled.runs, runs);
  assert.deepEqual(settled.leaderboard.map((row) => row.name).sort(), ['Big Over', 'Scorer']);
  const mine = (await app.call('GET', path, { token: fan.token })).body.predictions[0];
  assert.equal(mine.status, 'settled');
  assert.equal(mine.points, pointsFor('6-10', runs));
  assert.equal(mine.points === 10, bucketFor(runs) === '6-10');
  const board = (await app.call('GET', '/api/matches/derby/leaderboard')).body.leaderboard;
  assert.equal(board.find((row) => row.name === 'Scorer').points, mine.points);
  assert.equal(board.find((row) => row.name === 'Big Over').points, pointsFor('11+', runs));
  assert.ok(board[0].points >= board[1].points);
  await socket.close();
});

test('chat: realtime, five per ten seconds, abuse gets 422', async () => {
  const path = '/api/matches/demo/chat';
  const socket = listen(`${app.wsBase}/ws?matchId=demo`);
  await socket.opened;
  const fan = await app.newFan('Chatty');
  assert.equal((await app.call('POST', path, { body: { text: 'hi' } })).status, 401);
  assert.equal((await app.call('POST', path, { token: fan.token, body: { text: '  ' } })).status, 400);
  const sent = await app.call('POST', path, { token: fan.token, body: { text: 'What a catch!' } });
  assert.equal(sent.status, 201);
  const received = await socket.until((m) => m.type === 'chat' && m.message.text === 'What a catch!');
  assert.equal(received.message.name, 'Chatty');

  assert.equal((await app.call('POST', path, { token: fan.token, body: { text: 'you are an idiot' } })).status, 422);
  assert.equal((await app.call('POST', path, { token: fan.token, body: { text: 'a sneaky insult' } })).status, 422, 'caught by the AI layer');
  const spammer = await app.newFan('Spammer');
  const burst = await Promise.all(Array.from({ length: 7 }, (_, i) => app.call('POST', path, { token: spammer.token, body: { text: `msg ${i}` } })));
  assert.deepEqual(burst.map((r) => r.status).sort(), [201, 201, 201, 201, 201, 429, 429]);
  assert.ok(Number(burst.find((r) => r.status === 429).headers.get('retry-after')) > 0);
  const history = (await app.call('GET', path)).body.messages;
  assert.ok(!history.some((m) => /idiot|sneaky/.test(m.text)), 'blocked messages are never stored');
  await socket.close();
});

test('ask: AI chooses the query, data gives the answer, unknown people are refused', async () => {
  const ask = (question) => app.call('POST', '/api/matches/opener/ask', { body: { question } });
  const direct = (await ask('who is the top scorer?')).body;
  const viaAi = (await ask("who's been blasting it around the park?")).body;
  assert.equal(viaAi.answer, direct.answer);
  assert.equal(viaAi.by, 'ai+data');
  const kohli = (await ask('How many runs did Kohli get?')).body;
  assert.equal(kohli.answerable, false);
  assert.doesNotMatch(kohli.answer, /\d/);
  assert.equal((await ask('')).status, 400);
});

test('commentary: a line on every ball, upgraded by AI, unaffected when the AI is down', async () => {
  const socket = listen(`${app.wsBase}/ws?matchId=demo`);
  const upgrade = await socket.until((m) => m.type === 'commentary');
  const { seq, text } = upgrade.lines[0];
  assert.match(text, /^Fresh from the box/);
  const stored = (await app.call('GET', `/api/matches/demo/balls?since=${seq - 1}`)).body.balls[0];
  assert.equal(stored.commentary, text, 'a replay includes the AI line');
  llmMode = 'down';
  const count = socket.balls().length;
  await sleep(1500);
  llmMode = 'normal';
  assert.ok(socket.balls().length >= count + 5, 'the feed keeps its pace');
  assert.ok(socket.balls().every((b) => b.commentary.length > 5));
  await socket.close();
});

test('an innings end stores a summary with 3 highlights and never invented numbers', async () => {
  const admin = await app.admin();
  const socket = listen(`${app.wsBase}/ws?matchId=derby`);
  await socket.opened;
  const engine = app.manager.engine('derby');
  while (!engine.state.innings[0].ended) await app.call('POST', '/api/matches/derby/simulate', { token: admin, body: { balls: 10 } });
  const { summary } = await socket.until((m) => m.type === 'summary');
  assert.equal(summary.highlights.length, 3);
  assert.equal(summary.by, 'auto', 'the stub invented 9999, so its text was thrown away');
  assert.ok((await app.call('GET', '/api/matches/derby/summaries')).body.summaries.length >= 1);
  await socket.close();
});

test('push subscriptions only accept real push services', async () => {
  const fan = await app.newFan();
  const keys = { p256dh: 'x', auth: 'y' };
  const send = (endpoint) => app.call('POST', '/api/matches/demo/push', { token: fan.token, body: { endpoint, keys } });
  assert.equal((await send('https://169.254.169.254/latest')).status, 400);
  assert.equal((await send('https://fcm.googleapis.com.evil.test/x')).status, 400);
  assert.equal((await send('https://fcm.googleapis.com/fcm/send/abc')).status, 201);
  assert.ok((await app.call('GET', '/api/matches/demo/push')).body.publicKey);
});
