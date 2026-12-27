import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBall, chase, emptyState, formatOvers, rate } from '../../shared/scorecard.js';
import { BUCKETS, bucketFor, openOver, pointsFor } from '../../shared/predictions.js';
import { nextBall } from '../src/engine/simulator.js';

const players = (prefix) => Array.from({ length: 11 }, (_, i) => `${prefix}${i + 1}`);
const match = { teams: [{ name: 'A', short: 'A', players: players('a') }, { name: 'B', short: 'B', players: players('b') }] };

/** Builds a delivery by hand; the scorecard decides who is on strike next. */
function bowl(state, change = {}) {
  const innings = state.innings.at(-1);
  const legal = innings?.legalBalls ?? 0;
  const runsBat = change.runsBat ?? 0;
  const runsExtra = change.runsExtra ?? 0;
  return applyBall(state, {
    seq: state.seq + 1, game: 1, innings: 1, over: Math.floor(legal / 6) + 1, ball: (legal % 6) + 1,
    battingTeam: 'A', bowlingTeam: 'B', striker: innings?.striker ?? 'a1', nonStriker: innings?.nonStriker ?? 'a2',
    bowler: 'b11', extraType: null, legal: true, wicket: null, inningsEnd: null, result: null,
    ...change, runsBat, runsExtra, runs: runsBat + runsExtra,
  });
}

test('overs count legal balls only; wides and no-balls add runs', () => {
  const state = emptyState();
  bowl(state, { runsBat: 4 });
  bowl(state, { extraType: 'wide', runsExtra: 1, legal: false });
  bowl(state, { extraType: 'noball', runsExtra: 1, runsBat: 6, legal: false });
  bowl(state, { extraType: 'legbye', runsExtra: 1 });
  const [i] = state.innings;
  assert.equal(i.runs, 13);
  assert.equal(formatOvers(i.legalBalls), '0.2');
  assert.equal(rate(i.runs, i.legalBalls), 39);
  assert.deepEqual(i.extras, { wide: 1, noball: 1, bye: 0, legbye: 1 });
  const a1 = i.batters.find((b) => b.name === 'a1');
  assert.deepEqual([a1.runs, a1.balls, a1.fours, a1.sixes], [10, 3, 1, 1]); // wide not faced, no-ball faced
  assert.equal(i.bowlers[0].runs, 12); // the leg-bye is not the bowler's
});

test('strike changes on odd runs and at the end of an over', () => {
  const state = emptyState();
  bowl(state, { runsBat: 1 });
  assert.equal(state.innings[0].striker, 'a2');
  bowl(state, { extraType: 'wide', runsExtra: 1, legal: false });
  assert.equal(state.innings[0].striker, 'a2', 'a plain wide does not change the strike');
  for (let n = 0; n < 5; n += 1) bowl(state);
  assert.equal(state.innings[0].striker, 'a1', 'ends change after six legal balls');
});

test('maiden overs, wickets and run outs are credited correctly', () => {
  const state = emptyState();
  bowl(state, { wicket: { kind: 'bowled', batter: 'a1', fielder: null, nextBatter: 'a3' } });
  bowl(state, { wicket: { kind: 'runout', batter: 'a3', fielder: 'b1', nextBatter: 'a4' } });
  for (let n = 0; n < 4; n += 1) bowl(state);
  const [i] = state.innings;
  assert.equal(i.wickets, 2);
  assert.equal(i.bowlers[0].wickets, 1);
  assert.equal(i.bowlers[0].maidens, 1);
  assert.equal(i.batters.find((b) => b.name === 'a3').out, 'run out (b1)');
  assert.equal(i.fallOfWickets.length, 2);
});

test('500 simulated games obey the laws and the scorecard adds up', () => {
  for (let g = 0; g < 500; g += 1) {
    const state = emptyState();
    const balls = [];
    while (!state.result) {
      const ball = { seq: state.seq + 1, ...nextBall(match, state) };
      const before = state.innings.at(-1);
      if (before?.freeHit && !before.ended) assert.ok(!ball.wicket, 'no wicket on a free hit');
      applyBall(state, ball);
      balls.push(ball);
      assert.ok(balls.length < 400);
    }
    assert.equal(state.innings.length, 2);
    for (const i of state.innings) {
      const own = balls.filter((b) => b.innings === i.number);
      assert.equal(i.runs, own.reduce((n, b) => n + b.runs, 0));
      assert.equal(i.legalBalls, own.filter((b) => b.legal).length);
      const extras = Object.values(i.extras).reduce((a, b) => a + b, 0);
      assert.equal(i.batters.reduce((n, b) => n + b.runs, 0) + extras, i.runs);
      assert.equal(i.bowlers.reduce((n, b) => n + b.runs, 0) + i.extras.bye + i.extras.legbye, i.runs);
      assert.equal(i.batters.filter((b) => b.out).length, i.wickets);
      assert.ok(i.legalBalls <= 120 && i.wickets <= 10);
      assert.ok(i.bowlers.every((b) => b.balls <= 24), 'at most four overs each');
      i.overs.forEach((o, n) => {
        assert.equal(o.over, n + 1);
        if (n) assert.notEqual(o.bowler, i.overs[n - 1].bowler, 'no consecutive overs');
      });
    }
    const [first, second] = state.innings;
    if (state.result.winner === second.battingTeam) assert.ok(second.runs >= first.runs + 1);
    else if (state.result.winner) assert.ok(second.runs < first.runs);
    else assert.equal(second.runs, first.runs);
    assert.equal(chase(second).runs, Math.max(0, first.runs + 1 - second.runs));
  }
});

test('prediction buckets and points', () => {
  assert.deepEqual([0, 5, 6, 10, 11, 36].map(bucketFor), ['0-5', '0-5', '6-10', '6-10', '11+', '11+']);
  assert.equal(pointsFor('6-10', 8), 10);
  assert.equal(pointsFor('0-5', 8), 3);
  assert.equal(pointsFor('11+', 8), 3);
  assert.equal(pointsFor('11+', 3), 0);
  assert.equal(pointsFor('0-5', 14), 0);
  assert.deepEqual(BUCKETS, ['0-5', '6-10', '11+']);
});

test('the open over is always the next one that has not started', () => {
  const state = emptyState();
  assert.deepEqual(openOver(state), { game: 1, innings: 1, over: 1 });
  bowl(state);
  assert.equal(openOver(state).over, 2);
  for (let n = 0; n < 5; n += 1) bowl(state);
  assert.equal(openOver(state).over, 2, 'still open between overs');
  bowl(state);
  assert.equal(openOver(state).over, 3);
  bowl(state, { inningsEnd: 'all_out' });
  assert.deepEqual(openOver(state), { game: 1, innings: 2, over: 1 });
});
