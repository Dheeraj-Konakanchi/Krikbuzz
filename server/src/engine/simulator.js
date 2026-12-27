// Decides what happens on the next ball. Pure: (match, state, random) -> delivery.
// It never touches the database or the clock, so tests can play thousands of games.
import {
  MAX_WICKETS, OVERS_PER_INNINGS, chase, currentInnings, isGameOver,
} from '../../../shared/scorecard.js';

const MAX_OVERS_PER_BOWLER = OVERS_PER_INNINGS / 5;
const BOWLING_OPTIONS = 6; // the last six names in a squad can bowl
const REGIONS = {
  0: ['the covers', 'mid-off', 'point', 'mid-on'],
  1: ['long-on', 'deep square leg', 'point', 'mid-wicket', 'third man'],
  2: ['deep mid-wicket', 'long-off', 'deep cover'],
  3: ['deep extra cover', 'deep mid-wicket'],
  4: ['cover', 'fine leg', 'square leg', 'third man', 'long-off'],
  6: ['long-on', 'deep mid-wicket', 'long-off', 'deep square leg'],
};
const SHOTS = {
  0: ['defended', 'pushed', 'left alone'],
  1: ['nudged', 'worked', 'driven'],
  2: ['clipped', 'driven', 'pulled'],
  3: ['driven', 'whipped'],
  4: ['driven', 'cut', 'pulled', 'swept', 'flicked'],
  6: ['lofted', 'pulled', 'slog-swept', 'launched'],
};
const LENGTHS = ['good length', 'full', 'short', 'yorker length', 'back of a length'];

const pick = (list, random) => list[Math.floor(random() * list.length)];

function weighted(weights, random) {
  const entries = Object.entries(weights);
  let roll = random() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [key, weight] of entries) {
    roll -= weight;
    if (roll < 0) return key;
  }
  return entries.at(-1)[0];
}

/** Any bowler may not bowl two overs running, nor more than four in all. */
export function chooseBowler(team, innings, random) {
  const last = innings?.overs.at(-1)?.bowler;
  const left = team.players.slice(-BOWLING_OPTIONS).map((name) => ({
    name,
    overs: MAX_OVERS_PER_BOWLER - (innings?.overs.filter((o) => o.bowler === name).length ?? 0),
  }));
  const options = left.filter((b) => b.name !== last && b.overs > 0);
  // Preferring whoever has most overs left means we can never be stuck in the last over.
  const most = Math.max(...options.map((b) => b.overs));
  return pick(options.filter((b) => b.overs === most), random).name;
}

function outcomeWeights(position, innings, required) {
  const skill = Math.max(0.35, 1 - position * 0.065); // openers 1.0, number eleven 0.35
  const over = innings ? Math.floor(innings.legalBalls / 6) : 0;
  let intent = over < 6 ? 1.1 : over >= 15 ? 1.4 : 0.9;
  if (required) intent = Math.min(1.9, Math.max(0.75, required / 8));
  return {
    dot: 34 / intent,
    1: 36,
    2: 7,
    3: 0.6,
    4: 11 * intent * skill,
    6: 5 * intent * skill,
    wicket: (4.6 * intent) / Math.sqrt(skill),
    wide: 3.2,
    noball: 0.6,
    bye: 0.6,
    legbye: 1.2,
  };
}

export function nextBall(match, state, random = Math.random) {
  const teamNamed = (name) => match.teams.find((t) => t.name === name);
  let game = state.game;
  let innings = currentInnings(state);
  let batting;
  let bowling;
  let number;

  if (isGameOver(state)) {
    game += 1;
    number = 1;
    innings = null;
    batting = random() < 0.5 ? match.teams[0] : match.teams[1];
    bowling = match.teams.find((t) => t.name !== batting.name);
  } else if (innings.ended) {
    number = 2;
    batting = teamNamed(innings.bowlingTeam);
    bowling = teamNamed(innings.battingTeam);
    innings = null;
  } else {
    number = innings.number;
    batting = teamNamed(innings.battingTeam);
    bowling = teamNamed(innings.bowlingTeam);
  }

  const legalBefore = innings?.legalBalls ?? 0;
  const currentOver = innings?.overs.at(-1);
  const newOver = !currentOver || currentOver.complete;
  const striker = innings?.striker ?? batting.players[0];
  const nonStriker = innings?.nonStriker ?? batting.players[1];
  const bowler = newOver ? chooseBowler(bowling, innings, random) : innings.bowler;
  const freeHit = innings?.freeHit ?? false;
  const target = number === 2 ? state.innings[0].runs + 1 : null;
  const required = innings ? chase(innings)?.requiredRate : target && target / OVERS_PER_INNINGS;

  const delivery = {
    game,
    innings: number,
    over: newOver ? (currentOver?.over ?? 0) + 1 : currentOver.over,
    ball: (legalBefore % 6) + 1,
    battingTeam: batting.name,
    bowlingTeam: bowling.name,
    striker,
    nonStriker,
    bowler,
    runs: 0,
    runsBat: 0,
    runsExtra: 0,
    extraType: null,
    legal: true,
    freeHit,
    wicket: null,
    length: pick(LENGTHS, random),
    shot: null,
    region: null,
    inningsEnd: null,
    result: null,
  };

  let outcome = weighted(outcomeWeights(batting.players.indexOf(striker), innings, required), random);
  if (outcome === 'wicket' && freeHit) outcome = 'dot';

  if (outcome === 'wicket') {
    const wicketsAfter = (innings?.wickets ?? 0) + 1;
    const kind = weighted({ caught: 58, bowled: 20, lbw: 11, runout: 7, stumped: 4 }, random);
    const keeper = bowling.players[2];
    delivery.wicket = {
      kind,
      batter: striker,
      fielder: ['caught', 'runout'].includes(kind) ? pick(bowling.players, random) : kind === 'stumped' ? keeper : null,
      nextBatter: wicketsAfter < MAX_WICKETS ? batting.players[wicketsAfter + 1] : null,
    };
  } else if (outcome === 'wide') {
    delivery.extraType = 'wide';
    delivery.legal = false;
    delivery.runsExtra = random() < 0.1 ? 2 : 1;
  } else if (outcome === 'noball') {
    delivery.extraType = 'noball';
    delivery.legal = false;
    delivery.runsExtra = 1;
    delivery.runsBat = Number(weighted({ 0: 4, 1: 4, 4: 2, 6: 1 }, random));
  } else if (outcome === 'bye' || outcome === 'legbye') {
    delivery.extraType = outcome;
    delivery.runsExtra = Number(weighted({ 1: 8, 2: 1, 4: 1 }, random));
  } else {
    delivery.runsBat = outcome === 'dot' ? 0 : Number(outcome);
  }
  delivery.runs = delivery.runsBat + delivery.runsExtra;
  if (!delivery.wicket && (!delivery.extraType || delivery.runsBat)) {
    delivery.shot = pick(SHOTS[delivery.runsBat], random);
    delivery.region = delivery.shot === 'left alone' ? null : pick(REGIONS[delivery.runsBat], random);
  }

  // Work out here whether this ball ends the innings or the game, so the stored ball says so.
  const runs = (innings?.runs ?? 0) + delivery.runs;
  const wickets = (innings?.wickets ?? 0) + (delivery.wicket ? 1 : 0);
  const legal = legalBefore + (delivery.legal ? 1 : 0);
  if (target && runs >= target) delivery.inningsEnd = 'target';
  else if (wickets === MAX_WICKETS) delivery.inningsEnd = 'all_out';
  else if (legal === OVERS_PER_INNINGS * 6) delivery.inningsEnd = 'overs';

  if (number === 2 && delivery.inningsEnd) {
    if (runs >= target) {
      const left = MAX_WICKETS - wickets;
      delivery.result = { winner: batting.name, text: `${batting.name} won by ${left} wicket${left === 1 ? '' : 's'}` };
    } else if (runs === target - 1) {
      delivery.result = { winner: null, text: 'Match tied' };
    } else {
      const margin = target - 1 - runs;
      delivery.result = { winner: bowling.name, text: `${bowling.name} won by ${margin} run${margin === 1 ? '' : 's'}` };
    }
  }
  return delivery;
}
