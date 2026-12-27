// The brief's realtime test, for any deployment:
//   npm run test:load -- https://your-app.example [clients] [seconds]
import WebSocket from 'ws';

const [base = 'http://localhost:4000', clientCount = '50', seconds = '30'] = process.argv.slice(2);
const url = `${base.replace(/^http/, 'ws').replace(/\/$/, '')}/ws?matchId=demo`;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function connect(address) {
  const client = { balls: [], failed: null };
  client.ws = new WebSocket(address);
  client.ws.on('error', (error) => { client.failed = error.message; });
  client.ws.on('message', (raw) => {
    const message = JSON.parse(raw);
    if (message.type === 'ball') client.balls.push({ seq: message.seq, at: performance.now() });
  });
  client.open = new Promise((resolve) => { client.ws.on('open', resolve); client.ws.on('error', resolve); });
  return client;
}
const gapless = (balls) => balls.every((b, i) => i === 0 || b.seq === balls[i - 1].seq + 1);

const clients = Array.from({ length: Number(clientCount) }, () => connect(url));
await Promise.all(clients.map((c) => c.open));
await sleep(500);
const from = Math.max(...clients.map((c) => c.balls.at(-1)?.seq ?? 0));
await sleep(Number(seconds) * 1000);
clients.forEach((c) => c.ws.close());

// Clocks differ between machines, so the measure is first arrival to last arrival of each ball.
const arrivals = new Map();
for (const c of clients) for (const b of c.balls) if (b.seq > from) arrivals.set(b.seq, [...(arrivals.get(b.seq) ?? []), b.at]);
const seqs = [...arrivals.keys()].sort((a, b) => a - b).slice(0, -1); // the last may be cut off by closing
const spread = seqs.map((s) => Math.max(...arrivals.get(s)) - Math.min(...arrivals.get(s)));
const first = seqs.map((s) => Math.min(...arrivals.get(s)));
const gaps = first.slice(1).map((at, i) => at - first[i]);

// Reconnect: drop out, miss some balls, come back with the last seq.
const before = connect(url);
await before.open;
while (!before.balls.length) await sleep(50);
before.ws.close();
const lastSeen = before.balls.at(-1).seq;
await sleep(8000);
const returned = connect(`${url}&since=${lastSeen}`);
await returned.open;
await sleep(4000);
returned.ws.close();

const checks = {
  'all clients connected': clients.every((c) => !c.failed),
  'every ball reached every client': seqs.length > 0 && seqs.every((s) => arrivals.get(s).length === clients.length),
  'no gaps or duplicates': clients.every((c) => gapless(c.balls)),
  'spread across clients under 1 s': Math.max(...spread) < 1000,
  'a ball at least every 3 s': Math.max(...gaps) <= 3000,
  'reconnect replays missed balls in order': returned.balls[0]?.seq === lastSeen + 1 && returned.balls.length >= 3 && gapless(returned.balls),
};
console.log(`${clients.length} clients, ${seqs.length} balls. Worst spread ${Math.max(...spread).toFixed(0)} ms, longest gap between balls ${Math.max(...gaps).toFixed(0)} ms.`);
for (const [name, ok] of Object.entries(checks)) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
