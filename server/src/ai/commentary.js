// Commentary in two steps, so the feed never waits for a model:
//  1. every ball is published at once with a line built from its own fields;
//  2. recent balls are sent to the LLM in small batches and the better line replaces it.
import { config } from '../config.js';
import { Ball } from '../models.js';
import { aiConfigured, askForJson } from './llm.js';
import { isGrounded } from './grounding.js';

const MAX_BATCH = 10;
const DAILY_CALLS = 700; // leaves free-tier quota for moderation and questions

const choose = (seq, ...lines) => lines[seq % lines.length];

/** Step 1: a line written from the ball data alone. */
export function describe(ball) {
  const { striker, bowler, seq, region } = ball;
  const lead = `${bowler} to ${striker}`;
  if (ball.wicket) {
    const { kind, fielder } = ball.wicket;
    const how = {
      bowled: choose(seq, 'through the gate and into the stumps', 'beaten and bowled, the bails are off'),
      lbw: choose(seq, 'trapped in front, and up goes the finger', 'struck on the pad and given leg before'),
      caught: fielder === bowler ? 'straight back, and the bowler holds on' : `in the air and safely taken by ${fielder}`,
      stumped: `drawn forward, and ${fielder} whips off the bails`,
      runout: `a mix-up between the wickets, and ${fielder} runs ${striker} out`,
    }[kind];
    return `${lead}: OUT! ${how[0].toUpperCase()}${how.slice(1)}.`;
  }
  if (ball.extraType === 'wide') return `${lead}: too wide to reach, the umpire stretches out both arms.`;
  if (ball.extraType === 'noball') {
    return ball.runsBat
      ? `${lead}: overstepped, and ${ball.runsBat} off the bat as well. Free hit to come.`
      : `${lead}: overstepped. No-ball, and a free hit to come.`;
  }
  if (ball.extraType) {
    return `${lead}: ${ball.extraType === 'bye' ? 'past everyone' : 'off the pads'}, they collect ${ball.runsExtra} ${ball.extraType === 'bye' ? 'bye' : 'leg-bye'}${ball.runsExtra > 1 ? 's' : ''}.`;
  }
  switch (ball.runsBat) {
    case 6: return `${lead}: SIX! ${choose(seq, `${ball.shot} over ${region}, and it keeps going`, `${ball.shot} high over ${region}, no need to run`)}.`;
    case 4: return `${lead}: FOUR! ${choose(seq, `${ball.shot} past ${region}, and that races away`, `${ball.shot} through ${region} to the rope`)}.`;
    case 0: return region
      ? `${lead}: ${ball.length}, ${ball.shot} to ${region}. ${choose(seq, 'No run', 'Dot ball', 'Nothing doing')}.`
      : `${lead}: ${ball.length}, left alone.`;
    default: return `${lead}: ${ball.length}, ${ball.shot} towards ${region} for ${ball.runsBat}.`;
  }
}

const SYSTEM = `You are a lively cricket commentator. You receive {"balls":[...]}, each with a "seq".
Reply only with JSON: {"lines":[{"seq":<same seq>,"text":"..."}]}, one entry per ball.
Each text is ONE sentence of at most 22 words, in natural Indian-English broadcast style.
Use only facts present in that ball's object. Never add a number, name, milestone, record, weather,
crowd or match situation that is not there. Do not say a wicket fell unless "wicket" is set.`;

/** The only data the model sees for a ball. */
function factsFor(ball) {
  return {
    seq: ball.seq,
    over: `${ball.over - 1}.${ball.ball}`,
    batter: ball.striker,
    bowler: ball.bowler,
    runsOffBat: ball.runsBat,
    ...(ball.extraType && { extra: ball.extraType, extraRuns: ball.runsExtra }),
    ...(ball.wicket && { wicket: ball.wicket.kind, fielder: ball.wicket.fielder }),
    ...(ball.freeHit && { freeHit: true }),
    length: ball.length,
    ...(ball.shot && { shot: ball.shot, region: ball.region }),
  };
}

/** Step 2's gate: one line, no invented numbers, and no event the ball does not contain. */
export function acceptable(text, ball) {
  if (typeof text !== 'string') return false;
  const line = text.trim();
  if (line.length < 8 || line.length > 220 || line.includes('\n')) return false;
  const { seq, ...facts } = factsFor(ball);
  if (!isGrounded(line, facts)) return false;
  if (!ball.wicket && /\b(out!|wicket falls|dismissed|departs|gone!|bowled him|run out|stumped)\b/i.test(line)) return false;
  if (ball.runsBat < 4 && /\b(boundary|maximum)\b/i.test(line)) return false;
  return true;
}

export class Commentator {
  constructor(engine) {
    this.engine = engine;
    this.queue = [];
    this.busy = false;
    this.lastCall = 0;
    this.day = '';
    this.calls = 0;
  }

  add(ball) {
    if (!aiConfigured()) return;
    this.queue.push(ball);
    if (this.queue.length > MAX_BATCH) this.queue.shift();
  }

  /** Called every second. Spends quota only while somebody is watching. */
  async tick() {
    if (this.busy || !this.queue.length || !this.engine.viewers()) return;
    if (Date.now() - this.lastCall < config.commentaryIntervalMs) return;
    const today = new Date().toISOString().slice(0, 10);
    if (today !== this.day) Object.assign(this, { day: today, calls: 0 });
    if (this.calls >= DAILY_CALLS) return;

    this.busy = true;
    this.lastCall = Date.now();
    this.calls += 1;
    const batch = this.queue.splice(0);
    try {
      const reply = await askForJson({
        system: SYSTEM, data: { balls: batch.map(factsFor) }, timeoutMs: 10_000, maxTokens: 1800,
      });
      const lines = [];
      for (const item of Array.isArray(reply?.lines) ? reply.lines : []) {
        const ball = batch.find((b) => b.seq === item?.seq);
        if (ball && acceptable(item.text, ball)) lines.push({ seq: ball.seq, text: item.text.trim() });
      }
      if (!lines.length) return;
      await Ball.bulkWrite(lines.map((line) => ({
        updateOne: {
          filter: { matchId: this.engine.id, seq: line.seq },
          update: { $set: { commentary: line.text, commentaryBy: 'ai' } },
        },
      })));
      this.engine.replaceCommentary(lines);
    } catch (error) {
      console.warn('[ai] commentary:', error.message);
    } finally {
      this.busy = false;
    }
  }
}
