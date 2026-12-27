// Sliding window, "5 messages in any 10 seconds", kept in MongoDB so that it holds across
// server instances. One atomic update, so simultaneous requests cannot slip through.
import { ChatAllowance } from '../models.js';
import { isDuplicateKey } from './errors.js';

/** Records a message and returns 0, or returns the ms to wait when over the limit. */
export async function takeChatAllowance(key, limit, windowMs, retry = true) {
  const now = Date.now();
  const recent = { $filter: { input: { $ifNull: ['$hits', []] }, cond: { $gt: ['$$this', now - windowMs] } } };
  try {
    const { hits, allowed } = await ChatAllowance.collection.findOneAndUpdate(
      { _id: key },
      [
        { $set: { hits: recent } },
        { $set: { allowed: { $lt: [{ $size: '$hits' }, limit] } } },
        { $set: { hits: { $cond: ['$allowed', { $concatArrays: ['$hits', [now]] }, '$hits'] }, expiresAt: new Date(now + windowMs) } },
      ],
      { upsert: true, returnDocument: 'after' },
    );
    return allowed ? 0 : Math.max(1, hits[0] + windowMs - now);
  } catch (error) {
    // Two first messages at once can both try to create the row; the loser simply tries again.
    if (retry && isDuplicateKey(error)) return takeChatAllowance(key, limit, windowMs, false);
    throw error;
  }
}
