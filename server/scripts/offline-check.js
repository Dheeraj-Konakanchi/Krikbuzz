// Checks the PWA in a real browser: node server/scripts/offline-check.js [url]
import { openBrowser, report, sleep } from './browser.js';

const url = process.argv[2] ?? 'http://localhost:4000';
const { send, run, close } = await openBrowser(9333);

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
const code = report(checks);
if (code) console.log(text.slice(0, 400));
await close();
process.exit(code);
