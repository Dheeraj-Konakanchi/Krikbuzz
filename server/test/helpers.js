import { createServer } from 'node:http';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import WebSocket from 'ws';

/** A stand-in for the LLM: `reply(system, data)` returns the object to send, or throws to fail. */
export async function startLlmStub(reply) {
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const [system, user] = JSON.parse(raw).messages;
    try {
      const content = JSON.stringify(await reply(system.content, JSON.parse(user.content)));
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    } catch {
      res.statusCode = 500;
      res.end();
    }
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  process.env.LLM_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.LLM_API_KEY = 'stub';
  process.env.LLM_MODEL = 'stub';
  return server;
}

export async function startApp() {
  for (const name of ['GROQ_API_KEY', 'GEMINI_API_KEY', 'OPENROUTER_API_KEY']) delete process.env[name];
  const { startServer } = await import('../src/server.js');
  const mongo = await MongoMemoryServer.create();
  const app = await startServer({ port: 0, mongoUri: mongo.getUri('test') }).catch(async (error) => { await mongo.stop(); throw error; });
  const base = `http://127.0.0.1:${app.port}`;
  const call = async (method, path, { body, token } = {}) => {
    const response = await fetch(base + path, {
      method,
      headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
  };
  let count = 0;
  const newFan = async (name = 'Fan') => {
    count += 1;
    const { body } = await call('POST', '/api/auth/signup', { body: { email: `fan${count}@test.dev`, password: 'password123', name } });
    return body;
  };
  const admin = async () => (await call('POST', '/api/auth/login', { body: { email: 'admin@krikbuzz.live', password: 'Admin@12345' } })).body.token;
  const stop = async () => { await app.close(); await mongo.stop(); };
  return { ...app, base, wsBase: base.replace('http', 'ws'), call, newFan, admin, stop };
}

/** Opens a socket and records every message with its arrival time. */
export function listen(url) {
  const ws = new WebSocket(url);
  const messages = [];
  ws.on('message', (raw) => messages.push({ at: Date.now(), ...JSON.parse(raw) }));
  return {
    ws,
    messages,
    balls: () => messages.filter((m) => m.type === 'ball'),
    opened: new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); }),
    until: async (test, ms = 8000) => {
      const deadline = Date.now() + ms;
      while (Date.now() < deadline) {
        const found = messages.find(test);
        if (found) return found;
        await sleep(10);
      }
      throw new Error('timed out waiting for a message');
    },
    close: () => new Promise((resolve) => { ws.on('close', resolve); ws.close(); }),
  };
}

export const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
