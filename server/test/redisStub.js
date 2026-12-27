// A tiny Redis that speaks the real wire protocol for PUBLISH and SUBSCRIBE, so the scaling
// test runs on machines without Redis. Set TEST_REDIS_URL to use a real one (CI does).
import { createServer } from 'node:net';

const bulk = (text) => `$${Buffer.byteLength(text)}\r\n${text}\r\n`;

export async function startRedisStub() {
  const subscribers = new Map(); // socket -> Set of channels
  let published = 0;
  const server = createServer((socket) => {
    let buffer = Buffer.alloc(0);
    subscribers.set(socket, new Set());
    socket.on('error', () => {});
    socket.on('close', () => subscribers.delete(socket));
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (let command = read(); command; command = read()) answer(command);
    });
    function read() { // *<count>\r\n then $<bytes>\r\n<value>\r\n for each argument
      let at = 0;
      const line = () => {
        const end = buffer.indexOf('\r\n', at);
        if (end < 0) return null;
        const text = buffer.toString('utf8', at, end);
        at = end + 2;
        return text;
      };
      const head = line();
      if (!head) return null;
      const args = [];
      for (let i = 0; i < Number(head.slice(1)); i += 1) {
        const size = line();
        if (size === null || buffer.length < at + Number(size.slice(1)) + 2) return null;
        args.push(buffer.toString('utf8', at, at + Number(size.slice(1))));
        at += Number(size.slice(1)) + 2;
      }
      buffer = buffer.subarray(at);
      return args;
    }
    function answer([name, channel, message]) {
      switch (name.toUpperCase()) {
        case 'SUBSCRIBE':
          subscribers.get(socket).add(channel);
          socket.write(`*3\r\n${bulk('subscribe')}${bulk(channel)}:1\r\n`);
          break;
        case 'PUBLISH': {
          const targets = [...subscribers].filter(([, channels]) => channels.has(channel));
          published += 1;
          for (const [target] of targets) target.write(`*3\r\n${bulk('message')}${bulk(channel)}${bulk(message)}`);
          socket.write(`:${targets.length}\r\n`);
          break;
        }
        case 'PING': socket.write('+PONG\r\n'); break;
        default: socket.write('+OK\r\n');
      }
    }
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return {
    url: `redis://127.0.0.1:${server.address().port}`,
    published: () => published,
    close: () => { for (const socket of subscribers.keys()) socket.destroy(); server.close(); },
  };
}
