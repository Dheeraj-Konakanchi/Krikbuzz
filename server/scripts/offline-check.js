// Checks the PWA in a real browser (Edge or Chrome, headless, temporary profile):
//   node server/scripts/offline-check.js [url] [browser path]
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const url = process.argv[2] ?? 'http://localhost:4000';
const browser = process.argv[3] ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(existsSync);
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const child = spawn(browser, ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${mkdtempSync(path.join(tmpdir(), 'krikbuzz-'))}`, 'about:blank'], { stdio: 'ignore' });

let page;
for (let i = 0; i < 40 && !page; i += 1) {
  await sleep(250);
  page = await fetch('http://127.0.0.1:9333/json').then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => null);
}
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => { socket.on('open', resolve); });
let id = 0;
const send = (method, params = {}) => new Promise((resolve) => {
  id += 1;
  const mine = id;
  const listener = (raw) => {
    const message = JSON.parse(raw);
    if (message.id === mine) { socket.off('message', listener); resolve(message.result); }
  };
  socket.on('message', listener);
  socket.send(JSON.stringify({ id: mine, method, params }));
});
const run = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;

await send('Page.enable');
await send('Network.enable');
await send('Page.navigate', { url: `${url}/match/demo` });
await sleep(6000);
const worker = await run('navigator.serviceWorker.ready.then((r) => r.active.state)');
const cached = await run('caches.keys().then((k) => caches.open(k[0])).then((c) => c.keys()).then((k) => k.length)');
await sleep(2500);
const offline = { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
await send('Network.emulateNetworkConditions', offline);
await send('Page.reload');
await sleep(3000);
const text = await run('document.querySelector("main")?.innerText ?? ""');
await run('[...document.querySelectorAll("[role=tab]")].find((t) => t.textContent === "Scorecard").click()');
await sleep(300);
const card = await run('document.querySelectorAll("table tbody tr").length');
const offlineSeq = await run('JSON.parse(localStorage["krikbuzz:match:demo"]).state.seq');
await send('Network.emulateNetworkConditions', { ...offline, offline: false });
await run('window.dispatchEvent(new Event("online"))');
await sleep(5000);
const back = await run('JSON.parse(localStorage["krikbuzz:match:demo"]).state.seq');
const stillOffline = await run('Boolean(document.querySelector(".connection"))');

const checks = {
  [`service worker active, ${cached} files saved`]: worker === 'activated' && cached > 8,
  'page opens offline and says so': /offline|Reconnecting/i.test(text) && /scorecard saved/.test(text),
  [`scorecard readable offline (${card} rows)`]: card >= 3,
  [`catches up when back (ball ${offlineSeq} to ${back})`]: back > offlineSeq && !stillOffline,
};
for (const [name, ok] of Object.entries(checks)) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
if (Object.values(checks).includes(false)) console.log(text.slice(0, 400));
await send('Browser.close');
child.kill();
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
