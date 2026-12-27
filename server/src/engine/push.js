import * as webpush from 'web-push';
import { formatOvers } from '../../../shared/scorecard.js';
import { config } from '../config.js';
import { PushSubscription, Setting } from '../models.js';

let publicKey = null;
export const pushPublicKey = () => publicKey;

/** Keys are created once and kept in MongoDB, so push needs no setup when deploying. */
export async function setUpPush() {
  let keys = (await Setting.findById('vapid').lean())?.value;
  if (!keys) {
    await Setting.updateOne({ _id: 'vapid' }, { $setOnInsert: { value: webpush.generateVAPIDKeys() } }, { upsert: true });
    keys = (await Setting.findById('vapid').lean()).value;
  }
  webpush.setVapidDetails(config.publicUrl.startsWith('https') ? config.publicUrl : 'https://krikbuzz.example', keys.publicKey, keys.privateKey);
  publicKey = keys.publicKey;
}

// The server calls whatever endpoint it is given, so only real push services are accepted.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /\.push\.apple\.com$/];
export function isPushEndpoint(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

export async function pushWicket(match, ball, innings) {
  const subscriptions = await PushSubscription.find({ matchId: match._id, expiresAt: { $gt: new Date() } }).lean();
  if (!subscriptions.length) return;
  const payload = JSON.stringify({
    title: `WICKET! ${ball.wicket.batter} is out`,
    body: `${innings.battingTeam} ${innings.runs}/${innings.wickets} (${formatOvers(innings.legalBalls)} ov). ${ball.commentary}`,
    url: `/match/${match._id}`,
    tag: `wicket-${match._id}`, // replaces the previous alert instead of stacking up
  });
  await Promise.allSettled(subscriptions.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, payload, { TTL: 60, urgency: 'high', timeout: 8000 });
    } catch (error) {
      if ([404, 410].includes(error.statusCode)) await PushSubscription.deleteOne({ _id: s._id });
      else throw error;
    }
  }));
}
