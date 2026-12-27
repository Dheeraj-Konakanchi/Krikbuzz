import { createServer } from 'node:http';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { config } from './config.js';
import { Bus } from './engine/bus.js';
import { Hub } from './engine/hub.js';
import { MatchManager } from './engine/manager.js';
import { setUpPush } from './engine/push.js';
import { allModels } from './models.js';
import { seed } from './seed.js';

/** Starts everything and returns { port, manager, close }. The tests use this too. */
export async function startServer({ port = config.port, mongoUri = config.mongoUri } = {}) {
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 15_000 });
  await Promise.all(allModels.map((m) => m.init())); // unique indexes exist before any write
  await seed();
  await setUpPush();

  const hub = new Hub(new Bus(config.redisUrl));
  const manager = new MatchManager(hub);
  await manager.start();
  const server = createServer(createApp(manager, hub));
  hub.attach(server, manager);
  await new Promise((resolve) => { server.listen(port, resolve); });

  const close = async () => {
    await manager.close(); // stops bowling and releases the lease, so the next instance takes over
    hub.close();
    server.close();
    server.closeAllConnections();
    await mongoose.disconnect();
  };
  return { port: server.address().port, manager, hub, close };
}
