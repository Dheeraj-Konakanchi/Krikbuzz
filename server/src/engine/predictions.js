import { pointsFor, sameOver } from '../../../shared/predictions.js';
import { Ball, Prediction } from '../models.js';

export async function leaderboard(matchId, limit = 20) {
  const rows = await Prediction.aggregate([
    { $match: { matchId, status: 'settled' } },
    { $sort: { _id: 1 } },
    {
      $group: {
        _id: '$userId',
        name: { $last: '$userName' },
        points: { $sum: '$points' },
        predictions: { $sum: 1 },
        exact: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } },
      },
    },
    { $sort: { points: -1, exact: -1, predictions: 1, _id: 1 } },
    { $limit: limit },
  ]);
  return rows.map(({ _id, ...row }, index) => ({ rank: index + 1, userId: String(_id), ...row }));
}

const overKey = (engine, { game, innings, over }) => ({ matchId: engine.id, game, innings, over, status: 'pending' });

/** Scores one finished over. Only pending rows change, so running it twice is harmless. */
export async function settleOver(engine, finished) {
  const pending = await Prediction.find(overKey(engine, finished)).lean();
  if (pending.length) {
    await Prediction.bulkWrite(pending.map((p) => ({
      updateOne: {
        filter: { _id: p._id, status: 'pending' },
        update: { $set: { status: 'settled', actualRuns: finished.runs, points: pointsFor(p.bucket, finished.runs) } },
      },
    })));
  }
  const board = pending.length ? { leaderboard: await leaderboard(engine.id) } : {};
  engine.hub.broadcast(engine.id, { type: 'over_settled', ...finished, ...board });
}

/** An innings can end before a predicted over is bowled. Those predictions score nothing. */
export async function voidInnings(engine, { game, innings }) {
  await Prediction.updateMany({ matchId: engine.id, game, innings, status: 'pending' }, { $set: { status: 'void' } });
}

/** After a restart: settle anything that finished while no server was running. */
export async function settleBacklog(engine) {
  const pending = await Prediction.aggregate([
    { $match: { matchId: engine.id, status: 'pending' } },
    { $group: { _id: { game: '$game', innings: '$innings', over: '$over' } } },
  ]);
  const inPlay = engine.state.innings.at(-1)?.overs.at(-1);
  for (const { _id: key } of pending) {
    const current = engine.lastBall && sameOver(key, engine.lastBall) && !inPlay?.complete;
    if (current || (engine.openOver && sameOver(key, engine.openOver))) continue;
    const [sum] = await Ball.aggregate([
      { $match: { matchId: engine.id, game: key.game, innings: key.innings, over: key.over } },
      { $group: { _id: null, runs: { $sum: '$runs' } } },
    ]);
    if (sum) await settleOver(engine, { ...key, runs: sum.runs });
    else await Prediction.updateMany(overKey(engine, key), { $set: { status: 'void' } });
  }
}
