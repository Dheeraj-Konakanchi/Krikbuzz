// G1: two separate server processes share one match through Redis pub/sub.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { listen, sleep } from './helpers.js';
import { startRedisStub } from './redisStub.js';

const PORTS = [4711, 4712];
const [A, B] = PORTS.map((port) => `127.0.0.1:${port}`);
const servers = [];
let mongo;
let redis;

async function call(host, method, path, { body, token } = {}) {
  const response = await fetch(`http://${host}/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function startInstance(port) {
  const child = spawn(process.execPath, ['server/src/index.js'], {
    env: {
      ...process.env, NODE_ENV: 'production', PORT: port, MONGODB_URI: mongo.getUri('scale'), JWT_SECRET: 'same-on-both',
      REDIS_URL: redis.url, BALL_INTERVAL_MS: 250, GROQ_API_KEY: '', GEMINI_API_KEY: '', OPENROUTER_API_KEY: '', LLM_API_KEY: '', PUBLIC_URL: '', RENDER_EXTERNAL_URL: '',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  servers.push(child);
  for (let i = 0; i < 150; i += 1) {
    if (await call(`127.0.0.1:${port}`, 'GET', '/health').then((r) => r.status === 200, () => false)) return;
    await sleep(100);
  }
  throw new Error('instance did not start');
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  redis = process.env.TEST_REDIS_URL ? { url: process.env.TEST_REDIS_URL, close() {} } : await startRedisStub();
  await startInstance(PORTS[0]); // first in, so A bowls and B follows
  await startInstance(PORTS[1]);
}, { timeout: 90_000 });
after(async () => {
  servers.forEach((s) => s.kill());
  redis?.close();
  await mongo?.stop();
});

const seqs = (client) => client.balls().map((b) => b.seq);
const assertGapless = (list) => list.forEach((seq, i) => assert.equal(seq, list[0] + i));

test('fans on both instances get every ball within a second, with one simulator bowling', async () => {
  const leading = await Promise.all([A, B].map(async (h) => (await call(h, 'GET', '/health/details')).body.bowling));
  assert.deepEqual(leading, [true, false]);
  const clients = Array.from({ length: 50 }, (_, i) => listen(`ws://${i % 2 ? B : A}/ws?matchId=demo`));
  await Promise.all(clients.map((c) => c.opened));
  await sleep(4000);
  let worst = 0;
  const onB = [];
  for (const client of clients) {
    assertGapless(seqs(client));
    assert.ok(client.balls().length >= 12);
    const delays = client.balls().map((b) => b.at - b.ts);
    worst = Math.max(worst, ...delays);
    if (client.ws.url.includes(B)) onB.push(...delays);
  }
  console.log(`worst delivery across two instances: ${worst} ms`);
  assert.ok(worst < 1000);
  const typical = onB.sort((x, y) => x - y)[Math.floor(onB.length / 2)];
  assert.ok(typical < 100, `${typical} ms: far quicker than the 400 ms MongoDB fallback, so balls came through Redis`);
  const watching = await clients[0].until((m) => m.type === 'viewers' && m.count === 50);
  assert.equal(watching.count, 50, 'viewers are counted across instances');
  await Promise.all(clients.map((c) => c.close()));
});

test('a fan can drop from one instance and resume on the other', async () => {
  const first = listen(`ws://${A}/ws?matchId=demo`);
  await first.until((m) => m.type === 'ball');
  await first.close();
  const last = seqs(first).at(-1);
  await sleep(900);
  const second = listen(`ws://${B}/ws?matchId=demo&since=${last}`);
  await second.opened;
  await sleep(900);
  await second.close();
  assert.equal(seqs(second)[0], last + 1);
  assertGapless(seqs(second));
});

test('chat, its rate limit, predictions and admin control work across instances', async () => {
  const fan = (await call(A, 'POST', '/auth/signup', { body: { email: 'two@test.dev', password: 'password123', name: 'Two' } })).body;
  const onB = listen(`ws://${B}/ws?matchId=derby`);
  await onB.opened;
  const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => call(i % 2 ? A : B, 'POST', '/matches/derby/chat', { token: fan.token, body: { text: `hello ${i}` } })));
  assert.deepEqual(burst.map((r) => r.status).sort(), [201, 201, 201, 201, 201, 429, 429, 429]);
  await sleep(200);
  assert.equal(onB.messages.filter((m) => m.type === 'chat').length, 5);

  const pick = { innings: 1, over: 1, bucket: '11+' };
  const both = await Promise.all([A, B].map((h) => call(h, 'POST', '/matches/derby/predictions', { token: fan.token, body: pick })));
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409], 'one prediction, even on two servers');

  const { token } = (await call(B, 'POST', '/auth/login', { body: { email: 'admin@krikbuzz.live', password: 'Admin@12345' } })).body;
  const stepped = await call(B, 'POST', '/matches/derby/simulate', { token, body: { balls: 12 } });
  assert.equal(stepped.body.bowled, 12);
  const settled = await onB.until((m) => m.type === 'over_settled' && m.over === 1);
  assert.equal(settled.leaderboard[0].predictions, 1);
  await sleep(100);
  const [a, b] = await Promise.all([A, B].map((h) => call(h, 'GET', '/matches/derby')));
  assert.deepEqual(a.body.state, b.body.state, 'the same scorecard everywhere');

  await call(B, 'POST', '/matches/derby/simulate', { token }); // started on B, bowled by A
  await onB.until((m) => m.type === 'ball' && m.seq === stepped.body.lastSeq + 3);
  assertGapless(seqs(onB));
  await onB.close();
});

test('when the bowling instance dies the other takes over without losing a ball', async () => {
  const fan = listen(`ws://${B}/ws?matchId=demo`);
  await fan.until((m) => m.type === 'ball');
  servers[0].kill('SIGKILL');
  await sleep(500);
  const at = seqs(fan).at(-1);
  await fan.until((m) => m.type === 'ball' && m.seq === at + 3, 16_000);
  assertGapless(seqs(fan));
  await fan.close();
});
