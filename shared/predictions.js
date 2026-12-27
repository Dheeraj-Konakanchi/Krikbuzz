import { OVERS_PER_INNINGS, currentInnings, isGameOver } from './scorecard.js';

export const BUCKETS = ['0-5', '6-10', '11-15', '16+'];
export const POINTS_EXACT = 10;
export const POINTS_ADJACENT = 3;

export function bucketFor(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  if (runs <= 15) return '11-15';
  return '16+';
}

/** 10 for the right bucket, 3 for the one next to it, otherwise 0. */
export function pointsFor(bucket, runs) {
  const distance = Math.abs(BUCKETS.indexOf(bucket) - BUCKETS.indexOf(bucketFor(runs)));
  if (distance === 0) return POINTS_EXACT;
  return distance === 1 ? POINTS_ADJACENT : 0;
}

/**
 * The one over fans can predict now: the next over that has not started.
 * It moves on the instant the first ball of that over is applied, which is what locks it.
 */
export function openOver(state) {
  if (isGameOver(state)) return { game: state.game + 1, innings: 1, over: 1 };
  const innings = currentInnings(state);
  const next = (innings.overs.at(-1)?.over ?? 0) + 1;
  if (!innings.ended && next <= OVERS_PER_INNINGS) {
    return { game: state.game, innings: innings.number, over: next };
  }
  return innings.number === 1
    ? { game: state.game, innings: 2, over: 1 }
    : { game: state.game + 1, innings: 1, over: 1 };
}

export const sameOver = (a, b) => a.game === b.game && a.innings === b.innings && a.over === b.over;
