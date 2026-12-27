// Holds one engine per match and makes sure exactly one server instance is bowling.
import { randomUUID } from 'node:crypto';
import { isDuplicateKey } from '../lib/errors.js';
import { Lease, Match } from '../models.js';
import { MatchEngine } from './matchEngine.js';
import { settleBacklog } from './predictions.js';

const LEASE_MS = 10_000;
const RENEW_MS = 2_000;
const FOLLOW_MS = 400;
const PRUNE_MS = 30 * 60_000;

export class MatchManager {
  constructor(hub) {
    this.hub = hub;
    this.engines = new Map();
    this.owner = randomUUID();
    this.leading = false;
    this.timers = [];
  }

  engine(id) { return this.engines.get(id) ?? null; }

  async start() {
    for (const match of await Match.find().sort({ createdAt: 1 }).lean()) {
      const engine = new MatchEngine(match, this.hub);
      await engine.load();
      this.engines.set(match._id, engine);
    }
    await this.compete();
    this.repeat(() => this.compete(), RENEW_MS);
    this.repeat(() => this.follow(), FOLLOW_MS);
    this.repeat(() => this.leading && this.each((e) => e.commentator.tick()), 1000);
    this.repeat(() => this.leading && this.each((e) => e.prune()), PRUNE_MS);
  }

  /** Runs a job on a timer, never overlapping itself. */
  repeat(job, ms) {
    let busy = false;
    this.timers.push(setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        await job();
      } catch (error) {
        console.error('[manager]', error.message);
      } finally {
        busy = false;
      }
    }, ms));
  }

  each(job) { return Promise.all([...this.engines.values()].map(job)); }

  /** Takes or renews the lease. During a deploy two instances overlap; only the holder bowls. */
  async compete() {
    let won = true;
    try {
      const now = new Date();
      await Lease.updateOne(
        { _id: 'simulator', $or: [{ owner: this.owner }, { expiresAt: { $lt: now } }] },
        { $set: { owner: this.owner, expiresAt: new Date(now.getTime() + LEASE_MS) } },
        { upsert: true },
      );
    } catch (error) {
      if (!isDuplicateKey(error)) throw error; // duplicate key: somebody else holds it
      won = false;
    }
    if (won === this.leading) return;
    this.leading = won;
    console.log(won ? '[manager] this instance is bowling' : '[manager] following another instance');
    for (const engine of this.engines.values()) {
      if (!won) {
        engine.stop();
        continue;
      }
      await engine.catchUp();
      await settleBacklog(engine);
      engine.match.running = (await Match.findById(engine.id).lean()).running;
      if (engine.match.running) engine.start();
    }
  }

  /** Followers read new balls from MongoDB so their own fans still get them within a second. */
  async follow() {
    if (!this.leading) await this.each((engine) => engine.catchUp());
  }

  async close() {
    this.timers.forEach(clearInterval);
    for (const engine of this.engines.values()) engine.stop();
    await this.each((engine) => engine.queue);
    if (this.leading) await Lease.deleteOne({ _id: 'simulator', owner: this.owner });
  }
}
