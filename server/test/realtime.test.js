import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { applyBall, emptyState } from '../../shared/scorecard.js';
import { listen, sleep, startApp } from './helpers.js';

process.env.BALL_INTERVAL_MS = '60'; // about 40 times faster than live, to provoke races
let app;
before(async () => { app = await startApp(); }, { timeout: 90_000 });
after(() => app?.stop());

const assertGapless = (seqs, from) => seqs.forEach((seq, i) => assert.equal(seq, from + i));

test('50 clients receive every ball, in order, within a second', async () => {
  const clients = Array.from({ length: 50 }, () => listen(`${app.wsBase}/ws?matchId=demo`));
  await Promise.all(clients.map((c) => c.opened));
  await sleep(4000);
  let worst = 0;
  const last = Math.min(...clients.map((c) => c.balls().at(-1).seq));
  for (const client of clients) {
    const balls = client.balls();
    assertGapless(balls.map((b) => b.seq), balls[0].seq);
    assert.ok(balls.length > 30 && balls.at(-1).seq >= last);
    worst = Math.max(worst, ...balls.map((b) => b.at - b.ts));
  }
  console.log(`worst delivery time to any of 50 clients: ${worst} ms`);
  assert.ok(worst < 1000);
  await Promise.all(clients.map((c) => c.close()));
});

test('a reconnecting client gets every missed ball, in order, before live ones', async () => {
  const seen = [];
  let since = app.manager.engine('demo').lastSeq;
  const first = since + 1;
  for (let round = 0; round < 25; round += 1) {
    const client = listen(`${app.wsBase}/ws?matchId=demo&since=${since}`);
    await client.opened;
    await sleep(Math.random() * 200);
    await client.close();
    seen.push(...client.balls().map((b) => b.seq));
    since = seen.at(-1) ?? since;
    await sleep(Math.random() * 200);
  }
  assert.ok(seen.length > 40);
  assertGapless(seen, first);
});

test('replay from 0 rebuilds exactly the score the server has', async () => {
  const client = listen(`${app.wsBase}/ws?matchId=demo&since=0`);
  await client.opened;
  const target = app.manager.engine('demo').lastSeq + 5;
  await client.until((m) => m.type === 'ball' && m.seq === target);
  await client.close();
  const balls = client.balls();
  assertGapless(balls.map((b) => b.seq), 1);
  const state = emptyState();
  balls.forEach((b) => applyBall(state, b));
  const { balls: stored } = (await app.call('GET', '/api/matches/demo/balls?since=0')).body;
  const rebuilt = emptyState();
  stored.filter((b) => b.seq <= state.seq).forEach((b) => applyBall(rebuilt, b));
  assert.deepEqual(state, rebuilt);
});

test('the engine rebuilt from MongoDB matches the running one', async () => {
  const { MatchEngine } = await import('../src/engine/matchEngine.js');
  const live = app.manager.engine('opener');
  const copy = new MatchEngine(live.match, app.hub);
  await copy.load();
  assert.deepEqual(copy.state, live.state);
});

test('an unknown match closes with 4404', async () => {
  const client = listen(`${app.wsBase}/ws?matchId=nope`);
  const code = await new Promise((resolve) => { client.ws.on('close', resolve); });
  assert.equal(code, 4404);
});
