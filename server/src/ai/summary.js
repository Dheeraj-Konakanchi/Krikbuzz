import { formatOvers, rate } from '../../../shared/scorecard.js';
import { askForJson } from './llm.js';
import { isGrounded } from './grounding.js';

/** Everything the summary may mention, taken from the scorecard. */
export function summaryFacts(state, innings) {
  const batters = [...innings.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls).slice(0, 3);
  const bowlers = [...innings.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, 2);
  const bestOver = [...innings.overs].sort((a, b) => b.runs - a.runs)[0];
  return {
    innings: innings.number,
    battingTeam: innings.battingTeam,
    bowlingTeam: innings.bowlingTeam,
    runs: innings.runs,
    wickets: innings.wickets,
    overs: formatOvers(innings.legalBalls),
    runRate: rate(innings.runs, innings.legalBalls).toFixed(2),
    target: innings.target,
    topBatters: batters.map(({ name, runs, balls, fours, sixes }) => ({ name, runs, balls, fours, sixes })),
    topBowlers: bowlers.map((b) => ({ name: b.name, wickets: b.wickets, runs: b.runs, overs: formatOvers(b.balls) })),
    bestOver: { over: bestOver.over, runs: bestOver.runs },
    extras: Object.values(innings.extras).reduce((a, b) => a + b, 0),
    result: state.result?.text ?? null,
  };
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function plainSummary(f) {
  const [bat] = f.topBatters;
  const [bowl] = f.topBowlers;
  return {
    summary: `${f.battingTeam} made ${f.runs}/${f.wickets} in ${f.overs} overs at ${f.runRate} an over. ${f.result ?? `${f.bowlingTeam} need ${f.runs + 1} to win`}.`,
    highlights: [
      `${bat.name} led the batting with ${bat.runs} off ${plural(bat.balls, 'ball')}.`,
      `${bowl.name} finished with ${bowl.wickets}/${bowl.runs} from ${bowl.overs} overs.`,
      `Over ${f.bestOver.over} was the most expensive, going for ${plural(f.bestOver.runs, 'run')}.`,
    ],
  };
}

const SYSTEM = `You summarise a cricket innings for fans. You receive the innings facts as JSON.
Reply only with JSON: {"summary":"two or three sentences","highlights":["...","...","..."]} with exactly 3 highlights.
Use only the facts given. Copy numbers exactly; never calculate, round or invent a number, name or event.`;

export async function summarise(state, innings) {
  const facts = summaryFacts(state, innings);
  const reply = await askForJson({ system: SYSTEM, data: facts, timeoutMs: 12_000, maxTokens: 1200 });
  const texts = [reply?.summary, ...(Array.isArray(reply?.highlights) ? reply.highlights : [])];
  const valid = texts.length === 4
    && texts.every((t) => typeof t === 'string' && t.trim() && t.length < 600 && isGrounded(t, facts));
  return valid
    ? { summary: reply.summary, highlights: reply.highlights, by: 'ai' }
    : { ...plainSummary(facts), by: 'auto' };
}
