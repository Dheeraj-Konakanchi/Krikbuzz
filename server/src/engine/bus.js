// Redis pub/sub between server instances. Without REDIS_URL the bus stays silent and one
// instance works alone; if Redis drops, instances fall back to reading balls from MongoDB.
import { randomUUID } from 'node:crypto';
import { createClient } from 'redis';

const CHANNEL = 'krikbuzz:live';

export class Bus {
  constructor(url) {
    this.url = url;
    this.id = randomUUID();
    this.pub = null;
    this.sub = null;
  }

  get ready() { return Boolean(this.pub?.isReady && this.sub?.isReady); }

  async start(onMessage) {
    if (!this.url) return;
    // Commands fail at once while disconnected: a queued ball would arrive late and out of date.
    this.pub = createClient({ url: this.url, RESP: 2, disableOfflineQueue: true });
    this.sub = createClient({ url: this.url, RESP: 2 });
    let lastError = '';
    for (const client of [this.pub, this.sub]) {
      client.on('error', (error) => { // the client reconnects by itself; log each new problem once
        if (error.message !== lastError) console.warn('[redis]', error.message);
        lastError = error.message;
      });
      client.on('ready', () => { lastError = ''; });
    }
    const connected = Promise.all([this.pub.connect(), this.sub.connect()])
      .then(() => this.sub.subscribe(CHANNEL, (raw) => {
        const message = JSON.parse(raw);
        if (message.from !== this.id) onMessage(message); // Redis also echoes our own messages
      }))
      .then(() => console.log('[redis] connected'))
      .catch((error) => console.warn('[redis]', error.message));
    // A missing Redis must not stop the match from starting.
    await Promise.race([connected, new Promise((resolve) => { setTimeout(resolve, 3000); })]);
  }

  publish(message) {
    if (!this.pub?.isReady) return;
    this.pub.publish(CHANNEL, JSON.stringify({ from: this.id, ...message })).catch(() => {});
  }

  close() {
    for (const client of [this.pub, this.sub]) if (client?.isOpen) client.destroy();
  }
}
