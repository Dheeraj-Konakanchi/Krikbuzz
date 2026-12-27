// Local MongoDB for development: no install needed. Data is kept in .data/db between runs.
import { mkdirSync } from 'node:fs';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

mkdirSync('.data/db', { recursive: true });
const db = await MongoMemoryServer.create({
  instance: { port: 27017, dbPath: '.data/db', storageEngine: 'wiredTiger' },
});
console.log(`MongoDB ready at ${db.getUri()}`);
const stop = async () => { await db.stop({ doCleanup: false }); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
