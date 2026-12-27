// WebSocket fan-out: /ws?matchId=<id>&since=<seq>
import { WebSocketServer } from 'ws';

const HEARTBEAT_MS = 25_000;
const MAX_BUFFERED = 1024 * 1024; // a socket this far behind is cut; it reconnects and replays
const REPLAY_PAGE = 200;

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export function parseSince(value) {
  if (value === null || value === undefined || value === '') return null;
  const seq = Number(value);
  return Number.isInteger(seq) && seq >= 0 ? seq : 0;
}

export class Hub {
  constructor() {
    this.rooms = new Map(); // matchId -> Set of clients
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
    this.heartbeat = setInterval(() => this.beat(), HEARTBEAT_MS);
    this.counter = setInterval(() => this.sendViewerCounts(), 4000);
  }

  attach(server, manager) {
    server.on('upgrade', (request, socket, head) => {
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname !== '/ws') {
        socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        return;
      }
      this.wss.handleUpgrade(request, socket, head, (ws) => {
        const engine = manager.engine(url.searchParams.get('matchId') ?? 'demo');
        ws.on('error', () => ws.terminate());
        if (!engine) {
          ws.send(JSON.stringify({ type: 'error', code: 'match_not_found', error: 'No such match' }));
          ws.close(4404, 'match not found');
          return;
        }
        this.join(ws, engine, parseSince(url.searchParams.get('since')));
      });
    });
  }

  room(matchId) {
    if (!this.rooms.has(matchId)) this.rooms.set(matchId, new Set());
    return this.rooms.get(matchId);
  }

  viewers(matchId) {
    return this.rooms.get(matchId)?.size ?? 0;
  }

  join(ws, engine, since) {
    // cursor: last ball sent on this socket. live: caught up, so broadcasts may reach it.
    const client = { ws, engine, cursor: 0, live: false, replaying: false, alive: true };
    this.room(engine.id).add(client);
    ws.on('pong', () => { client.alive = true; });
    ws.on('close', () => this.room(engine.id).delete(client));
    ws.on('message', (raw) => {
      try {
        const message = JSON.parse(raw);
        if (message.type === 'resume') this.resume(client, parseSince(message.since) ?? 0);
      } catch { /* not ours: ignore */ }
    });

    // Without `since`, or when it lies outside what we keep, start from a full snapshot.
    const canReplay = since !== null && since <= engine.state.seq && since >= engine.oldestSeq - 1;
    ws.send(JSON.stringify(engine.snapshot({ full: !canReplay, viewers: this.viewers(engine.id) })));
    this.resume(client, since === null || since > engine.state.seq ? engine.state.seq : since);
  }

  resume(client, seq) {
    client.cursor = Math.min(seq, client.engine.state.seq);
    client.live = false;
    this.replay(client).catch((error) => {
      console.error('[ws] replay failed:', error.message);
      client.ws.close(1011, 'replay failed');
    });
  }

  /**
   * Sends every ball after the client's cursor, oldest first, then marks it live. The final
   * check and `live = true` run in one synchronous step, so no ball can slip in between:
   * a ball arriving during the replay is simply picked up by the next loop.
   */
  async replay(client) {
    if (client.replaying) return;
    client.replaying = true;
    try {
      while (client.ws.readyState === client.ws.OPEN) {
        if (client.cursor >= client.engine.state.seq) {
          client.live = true;
          return;
        }
        const frames = await client.engine.framesAfter(client.cursor, REPLAY_PAGE);
        if (!frames.length) {
          client.cursor = client.engine.state.seq;
          continue;
        }
        for (const frame of frames) {
          if (frame.seq <= client.cursor) continue;
          client.ws.send(frame.json);
          client.cursor = frame.seq;
        }
        while (client.ws.bufferedAmount > MAX_BUFFERED / 2 && client.ws.readyState === client.ws.OPEN) await wait(25);
      }
    } finally {
      client.replaying = false;
    }
  }

  /** The JSON is built once and the same string goes to every fan. */
  broadcastBall(matchId, frame) {
    for (const client of this.room(matchId)) {
      if (!client.live || frame.seq <= client.cursor) continue;
      if (client.ws.bufferedAmount > MAX_BUFFERED) {
        client.ws.terminate();
        continue;
      }
      client.ws.send(frame.json);
      client.cursor = frame.seq;
    }
  }

  broadcast(matchId, message) {
    const json = JSON.stringify({ matchId, ...message });
    for (const { ws } of this.room(matchId)) {
      if (ws.readyState === ws.OPEN && ws.bufferedAmount < MAX_BUFFERED) ws.send(json);
    }
  }

  beat() {
    for (const room of this.rooms.values()) {
      for (const client of room) {
        if (!client.alive) client.ws.terminate();
        else {
          client.alive = false;
          client.ws.ping();
        }
      }
    }
  }

  sendViewerCounts() {
    for (const [matchId, room] of this.rooms) {
      if (room.size && room.lastCount !== room.size) {
        room.lastCount = room.size;
        this.broadcast(matchId, { type: 'viewers', count: room.size });
      }
    }
  }

  close() {
    clearInterval(this.heartbeat);
    clearInterval(this.counter);
    for (const ws of this.wss.clients) ws.close(1012, 'server restarting');
    this.wss.close();
  }
}
