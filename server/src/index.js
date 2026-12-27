import { config } from './config.js';
import { startServer } from './server.js';

const app = await startServer();
console.log(`Krikbuzz Live on http://localhost:${app.port} (AI: ${config.llmProviders.map((p) => p.name).join(', ') || 'no key, using fallbacks'})`);

// Free hosts put an idle service to sleep. A public request every 10 minutes keeps the match live.
if (config.production && config.publicUrl) {
  setInterval(() => fetch(`${config.publicUrl}/api/health`).catch(() => {}), 10 * 60_000).unref();
}

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(1), 8000).unref();
    await app.close();
    process.exit(0);
  });
}
