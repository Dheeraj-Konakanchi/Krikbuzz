// The scorecard is a pure fold over stored deliveries: state = balls.reduce(applyBall).
// Server and browser import this same file, so both always show the same score.

export const OVERS_PER_INNINGS = 20;
export const MAX_WICKETS = 10;

export const emptyState = () => ({ game: 0, seq: 0, innings: [], result: null });

export const isGameOver = (state) => state.innings.length === 0 || Boolean(state.result);
export const currentInnings = (state) => state.innings.at(-1) ?? null;

/** 17 legal balls -> "2.5" */
export const formatOvers = (legalBalls) => `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

/** Runs per six legal balls, or 0 before the first legal ball. */
export const rate = (runs, legalBalls) => (legalBalls ? (runs * 6) / legalBalls : 0);

/** Short label for the over strip: "4", "W", "wd", "nb+2", "lb1" ... */
export function ballLabel(ball) {
  if (ball.wicket) return ball.runs ? `W+${ball.runs}` : 'W';
  switch (ball.extraType) {
    case 'wide': return ball.runsExtra > 1 ? `wd+${ball.runsExtra - 1}` : 'wd';
    case 'noball': return ball.runsBat ? `nb+${ball.runsBat}` : 'nb';
    case 'bye': return `b${ball.runsExtra}`;
    case 'legbye': return `lb${ball.runsExtra}`;
    default: return String(ball.runsBat);
  }
}

function newInnings(ball, target) {
  return {
    number: ball.innings,
    battingTeam: ball.battingTeam,
    bowlingTeam: ball.bowlingTeam,
    target,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wide: 0, noball: 0, bye: 0, legbye: 0 },
    batters: [],
    bowlers: [],
    overs: [],
    fallOfWickets: [],
    partnership: { runs: 0, balls: 0 },
    striker: ball.striker,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    freeHit: false,
    ended: null,
  };
}

function batterRow(innings, name) {
  let row = innings.batters.find((b) => b.name === name);
  if (!row) {
    row = { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null };
    innings.batters.push(row);
  }
  return row;
}

function bowlerRow(innings, name) {
  let row = innings.bowlers.find((b) => b.name === name);
  if (!row) {
    row = { name, balls: 0, maidens: 0, runs: 0, wickets: 0, dots: 0 };
    innings.bowlers.push(row);
  }
  return row;
}

function dismissalText(wicket, bowler) {
  switch (wicket.kind) {
    case 'bowled': return `b ${bowler}`;
    case 'lbw': return `lbw b ${bowler}`;
    case 'caught': return wicket.fielder === bowler ? `c & b ${bowler}` : `c ${wicket.fielder} b ${bowler}`;
    case 'stumped': return `st ${wicket.fielder} b ${bowler}`;
    default: return `run out (${wicket.fielder})`;
  }
}

/** Applies one delivery to the state in place and returns the state. */
export function applyBall(state, ball) {
  // A ball from a later game means the match looped: start a fresh scorecard.
  if (ball.game !== state.game) {
    state.game = ball.game;
    state.innings = [];
    state.result = null;
  }
  let innings = state.innings.find((i) => i.number === ball.innings);
  if (!innings) {
    const target = ball.innings === 2 && state.innings[0] ? state.innings[0].runs + 1 : null;
    innings = newInnings(ball, target);
    state.innings.push(innings);
  }

  innings.striker = ball.striker;
  innings.nonStriker = ball.nonStriker;
  innings.bowler = ball.bowler;

  const batter = batterRow(innings, ball.striker);
  batterRow(innings, ball.nonStriker);
  const bowler = bowlerRow(innings, ball.bowler);

  let over = innings.overs.at(-1);
  if (!over || over.over !== ball.over) {
    over = { over: ball.over, bowler: ball.bowler, runs: 0, wickets: 0, conceded: 0, balls: [], complete: false };
    innings.overs.push(over);
  }

  // Runs. Byes and leg-byes are not charged to the bowler.
  innings.runs += ball.runs;
  over.runs += ball.runs;
  if (ball.extraType) innings.extras[ball.extraType] += ball.runsExtra;
  const conceded = ball.runsBat + (['wide', 'noball'].includes(ball.extraType) ? ball.runsExtra : 0);
  bowler.runs += conceded;
  over.conceded += conceded;

  // Balls. Only legal deliveries count towards the over; a batter also "faces" a no-ball.
  if (ball.extraType !== 'wide') batter.balls += 1;
  if (ball.legal) {
    innings.legalBalls += 1;
    bowler.balls += 1;
    if (conceded === 0) bowler.dots += 1;
  }
  batter.runs += ball.runsBat;
  if (ball.runsBat === 4) batter.fours += 1;
  if (ball.runsBat === 6) batter.sixes += 1;
  innings.partnership.runs += ball.runs;
  if (ball.legal) innings.partnership.balls += 1;
  over.balls.push(ballLabel(ball));
  // A free hit carries over a wide or another no-ball until a legal ball is bowled.
  innings.freeHit = ball.extraType === 'noball' || (innings.freeHit && !ball.legal);

  if (ball.wicket) {
    innings.wickets += 1;
    over.wickets += 1;
    if (ball.wicket.kind !== 'runout') bowler.wickets += 1;
    batterRow(innings, ball.wicket.batter).out = dismissalText(ball.wicket, ball.bowler);
    innings.fallOfWickets.push({
      wicket: innings.wickets,
      runs: innings.runs,
      overs: formatOvers(innings.legalBalls),
      batter: ball.wicket.batter,
    });
    innings.partnership = { runs: 0, balls: 0 };
    innings.striker = ball.wicket.nextBatter;
    if (ball.wicket.nextBatter) batterRow(innings, ball.wicket.nextBatter);
  }

  // Strike rotation: physical runs (a wide/no-ball penalty is not run), then the end change.
  const penalty = ['wide', 'noball'].includes(ball.extraType) ? 1 : 0;
  if ((ball.runs - penalty) % 2 === 1) swapStrike(innings);
  if (ball.legal && innings.legalBalls % 6 === 0) {
    over.complete = true;
    if (over.conceded === 0) bowler.maidens += 1;
    swapStrike(innings);
  }

  if (ball.inningsEnd) {
    innings.ended = ball.inningsEnd;
    over.complete = true;
  }
  if (ball.result) state.result = ball.result;
  state.seq = ball.seq;
  return state;
}

function swapStrike(innings) {
  [innings.striker, innings.nonStriker] = [innings.nonStriker, innings.striker];
}

/** What the chasing side still needs, or null in the first innings. */
export function chase(innings) {
  if (!innings?.target) return null;
  const runs = Math.max(0, innings.target - innings.runs);
  const balls = OVERS_PER_INNINGS * 6 - innings.legalBalls;
  return { runs, balls, requiredRate: balls ? (runs * 6) / balls : 0 };
}

/**
 * Estimated chance (0-100) that the side batting now wins. A simple logistic model:
 * first innings compares the projected total with par, second innings compares the
 * required rate with what a side with this many wickets in hand usually manages.
 * The constants were fitted to 2,500 simulated games (a 69% estimate wins about 69% of the time).
 */
export function winChance(state) {
  const innings = currentInnings(state);
  if (!innings) return 50;
  if (state.result) {
    if (state.result.winner === null) return 50;
    return state.result.winner === innings.battingTeam ? 100 : 0;
  }
  const inHand = MAX_WICKETS - innings.wickets;
  const ballsLeft = OVERS_PER_INNINGS * 6 - innings.legalBalls;
  const sustainable = 3 + 0.5 * inHand; // runs an over this side can keep up
  let edge;
  if (innings.target) {
    const { runs } = chase(innings);
    const expected = (sustainable * ballsLeft) / 6;
    edge = (expected - runs) / (4 + 0.16 * ballsLeft);
  } else {
    const projected = innings.runs + (sustainable * 0.92 * ballsLeft) / 6;
    edge = (projected - 141) / 28;
  }
  return Math.round(Math.min(99, Math.max(1, 100 / (1 + Math.exp(-edge)))));
}
