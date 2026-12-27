// Drives a real headless Chrome or Edge with a temporary profile, for the browser checks.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

export const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export async function openBrowser(port) {
  const program = process.env.BROWSER_PATH ?? [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find(existsSync);
  if (!program) throw new Error('Chrome or Edge not found. Set BROWSER_PATH');
  const child = spawn(program, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(path.join(tmpdir(), 'krikbuzz-'))}`, 'about:blank'], { stdio: 'ignore' });

  let page;
  for (let i = 0; i < 40 && !page; i += 1) {
    await sleep(250);
    page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => null);
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve) => { socket.on('open', resolve); });
  let id = 0;
  const send = (method, params = {}) => new Promise((resolve) => {
    id += 1;
    const mine = id;
    const listener = (raw) => {
      const message = JSON.parse(raw);
      if (message.id === mine) { socket.off('message', listener); resolve(message.result ?? message); }
    };
    socket.on('message', listener);
    socket.send(JSON.stringify({ id: mine, method, params }));
  });
  /** Evaluates an expression in the page and returns its value; page errors are thrown here. */
  const run = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result?.value;
  };
  return { send, run, close: async () => { await send('Browser.close'); child.kill(); } };
}

export function report(checks) {
  for (const [name, ok] of Object.entries(checks)) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  return Object.values(checks).every(Boolean) ? 0 : 1;
}
