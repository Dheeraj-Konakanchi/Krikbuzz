// One engine per match. It owns the in-memory scorecard. Only the leading instance bowls on
// a timer; every instance keeps the same scorecard and serves its own fans.
import {
  applyBall, chase, currentInnings, emptyState, isGameOver, winChance,
} from '../../../shared/scorecard.js';
import { openOver, sameOver } from '../../../shared/predictions.js';
import { config } from '../config.js';
import { isDuplicateKey } from '../lib/errors.js';
import { Ball, Match, Summary } from '../models.js';
import { Commentator, describe } from '../ai/commentary.js';
import { summarise } from '../ai/summary.js';
import { settleOver, voidInnings } from './predictions.js';
import { pushWicket } from './push.js';
import { nextBall } from './simulator.js';

const RECENT_LIMIT = 3000; // frames kept in memory for replay; older ones come from MongoDB
const SNAPSHOT_BALLS = 40;

const frameOf = (ball) => ({ seq: ball.seq, json: JSON.stringify({ type: 'ball', ...ball }) });

export class MatchEngine {
  constructor(match, hub) {
    this.id = match._id;
    this.match = match;
    this.hub = hub;
    this.state = emptyState();
    this.lastBall = null;
    this.frames = [];
    this.oldestSeq = 1;
    this.lockedOver = null;
    this.timer = null;
    this.changedAt = 0; // when this instance last changed match.running
    this.queue = Promise.resolve();
    this.commentator = new Commentator(this);
  }

  get running() { return this.timer !== null; }
  get lastSeq() { return this.state.seq; }
  viewers() { return this.hub.viewers(this.id); }

  /** Rebuilds everything from stored balls, so a restart continues the same over. */
  async load() {
    const recent = await Ball.find({ matchId: this.id }, { _id: 0 }).sort({ seq: -1 }).limit(RECENT_LIMIT).lean();
    recent.reverse();
    const oldest = await Ball.findOne({ matchId: this.id }, { seq: 1 }).sort({ seq: 1 }).lean();
    this.oldestSeq = oldest?.seq ?? 1;
    this.frames = recent.map(frameOf);
    this.lastBall = recent.at(-1) ?? null;
    this.state = emptyState();
    if (this.lastBall) {
      for (const ball of recent) if (ball.game === this.lastBall.game) applyBall(this.state, ball);
    }
  }

  /** Bowls continuously. The schedule is fixed, so database time does not add to the gap. */
  start() {
    if (this.running) return;
    const loop = async () => {
      const startedAt = Date.now();
      try {
        await this.bowl();
      } catch (error) {
        console.error(`[${this.id}] ball failed, retrying:`, error.message);
      }
      if (this.timer === null) return;
      if (isGameOver(this.state) && !this.match.loops) {
        this.timer = null;
        this.setRunning(false);
        await Match.updateOne({ _id: this.id }, { running: false }).catch(() => {});
        this.hub.broadcast(this.id, { type: 'status', status: this.status });
        return;
      }
      this.timer = setTimeout(loop, Math.max(0, config.ballIntervalMs - (Date.now() - startedAt)));
    };
    this.timer = setTimeout(loop, 0);
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  setRunning(running) {
    this.match.running = running;
    this.changedAt = Date.now();
  }

  /** Bowls one ball. Calls are queued, so the timer and an admin can never overlap. */
  bowl() {
    const run = this.queue.then(() => this.bowlNow());
    this.queue = run.catch(() => {});
    return run;
  }

  async bowlNow() {
    const delivery = nextBall(this.match, this.state);
    const ball = { matchId: this.id, seq: this.state.seq + 1, ts: Date.now(), ...delivery, commentaryBy: 'auto' };
    ball.commentary = describe(ball);
    this.lockedOver = ball; // predictions for this over close before the ball exists anywhere
    try {
      await Ball.collection.insertOne({ ...ball }); // stored first, so a replay can never miss it
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      await this.catchUp(); // another instance bowled this seq
      return null;
    }
    this.receive(ball);
    this.hub.bus.publish({ kind: 'ball', matchId: this.id, ball });
    this.afterBall(ball).catch((error) => console.error(`[${this.id}] after ball:`, error.message));
    return ball;
  }

  /** Adds a stored ball to the scorecard and sends it to every connected fan. */
  receive(ball) {
    if (ball.seq !== this.state.seq + 1) return; // already have it, or a gap that catchUp will fill
    applyBall(this.state, ball);
    this.commentator.add(ball);
    this.lastBall = ball;
    const frame = frameOf(ball);
    this.frames.push(frame);
    if (this.frames.length > RECENT_LIMIT) this.frames.shift();
    this.hub.broadcastBall(this.id, frame);
  }

  /** Slow work that must never hold up the next ball. */
  async afterBall(ball) {
    const state = this.state;
    const innings = state.innings.find((i) => i.number === ball.innings);
    const over = innings.overs.find((o) => o.over === ball.over);
    const finished = over.complete ? { game: ball.game, innings: ball.innings, over: over.over, runs: over.runs } : null;
    if (ball.wicket) pushWicket(this.match, ball, innings).catch((e) => console.warn('[push]', e.message));
    if (ball.inningsEnd) this.summariseInnings(structuredClone(state), ball.innings);
    if (finished) await settleOver(this, finished);
    if (ball.inningsEnd) await voidInnings(this, ball);
  }

  async summariseInnings(state, number) {
    try {
      const innings = state.innings.find((i) => i.number === number);
      const text = await summarise(state, innings);
      const key = { matchId: this.id, game: state.game, innings: number };
      const doc = { ...key, battingTeam: innings.battingTeam, score: `${innings.runs}/${innings.wickets}`, ...text };
      await Summary.updateOne(key, { $set: doc }, { upsert: true });
      this.hub.broadcast(this.id, { type: 'summary', summary: doc });
    } catch (error) {
      console.error(`[${this.id}] summary:`, error.message);
    }
  }

  /** A ball bowled by another instance, received through Redis. */
  async receiveRemote(ball) {
    if (ball.seq > this.state.seq + 1) await this.catchUp(); // one was missed: read it from MongoDB
    else this.receive(ball);
  }

  /** Reads balls written by another instance. */
  async catchUp() {
    const balls = await Ball.find({ matchId: this.id, seq: { $gt: this.state.seq } }, { _id: 0 }).sort({ seq: 1 }).lean();
    for (const ball of balls) this.receive(ball);
  }

  replaceCommentary(lines) {
    this.applyCommentary(lines);
    this.hub.bus.publish({ kind: 'commentary', matchId: this.id, lines });
  }

  applyCommentary(lines) {
    for (const line of lines) {
      const frame = this.frames.find((f) => f.seq === line.seq);
      if (frame) frame.json = JSON.stringify({ ...JSON.parse(frame.json), commentary: line.text, commentaryBy: 'ai' });
    }
    this.hub.deliver(this.id, { type: 'commentary', lines });
  }

  /** Balls after `seq`, oldest first: from memory when possible, else from MongoDB. */
  async framesAfter(seq, limit = 0) {
    const first = this.frames[0]?.seq;
    if (seq >= this.state.seq) return [];
    if (first !== undefined && seq >= first - 1) {
      const from = Math.max(0, seq - first + 1); // seq is gapless, so position is arithmetic
      return this.frames.slice(from, limit ? from + limit : undefined);
    }
    const balls = await Ball.find({ matchId: this.id, seq: { $gt: seq } }, { _id: 0 }).sort({ seq: 1 }).limit(limit).lean();
    return balls.map(frameOf);
  }

  /** The over open for predictions, or null for the instant in which it is being locked. */
  get openOver() {
    const open = openOver(this.state);
    return this.lockedOver && sameOver(open, this.lockedOver) ? null : open;
  }

  get status() {
    if (this.match.running) return 'live';
    if (!this.state.innings.length) return 'upcoming';
    return this.state.result ? 'completed' : 'paused';
  }

  snapshot({ full, viewers }) {
    return {
      type: 'snapshot',
      matchId: this.id,
      status: this.status,
      lastSeq: this.state.seq,
      oldestSeq: this.oldestSeq,
      viewers,
      full,
      ...(full && { state: this.state, balls: this.frames.slice(-SNAPSHOT_BALLS).map((f) => JSON.parse(f.json)) }),
    };
  }

  overview() {
    const innings = currentInnings(this.state);
    return {
      id: this.id,
      title: this.match.title,
      venue: this.match.venue,
      status: this.status,
      loops: this.match.loops,
      teams: this.match.teams.map(({ name, short, colour }) => ({ name, short, colour })),
      lastSeq: this.state.seq,
      innings: this.state.innings.map((i) => ({
        number: i.number, battingTeam: i.battingTeam, runs: i.runs, wickets: i.wickets, legalBalls: i.legalBalls, target: i.target,
      })),
      chase: this.state.result ? null : chase(innings),
      result: this.state.result,
      winChance: innings ? { team: innings.battingTeam, percent: winChance(this.state) } : null,
    };
  }

  async prune() {
    if (!this.match.loops) return;
    const before = Date.now() - config.ballRetentionHours * 3600_000;
    await Ball.deleteMany({ matchId: this.id, game: { $lt: this.state.game }, ts: { $lt: before } });
    const oldest = await Ball.findOne({ matchId: this.id }, { seq: 1 }).sort({ seq: 1 }).lean();
    this.oldestSeq = oldest?.seq ?? 1;
    if (this.frames[0]?.seq < this.oldestSeq) this.frames = this.frames.filter((f) => f.seq >= this.oldestSeq);
  }
}
