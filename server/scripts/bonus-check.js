// Checks wicket alerts (through the browser's real push service) and voice questions:
//   node server/scripts/bonus-check.js [url]
// It bowls balls in the "derby" match, so point it at a test server. The microphone is
// replaced by a scripted voice, because a headless browser has none. Use Edge on Windows:
// headless Chrome cannot register with Google's push service (set BROWSER_PATH).
import { openBrowser, report, sleep } from './browser.js';

const url = process.argv[2] ?? 'http://localhost:4000';
const api = async (path, body, token) => (await fetch(`${url}/api${path}`, {
  method: 'POST', headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: JSON.stringify(body),
})).json();
const fan = await api('/auth/login', { email: process.env.FAN_EMAIL ?? 'fan@krikbuzz.live', password: process.env.FAN_PASSWORD ?? 'Fan@12345' });
const admin = await api('/auth/login', { email: process.env.ADMIN_EMAIL ?? 'admin@krikbuzz.live', password: process.env.ADMIN_PASSWORD ?? 'Admin@12345' });

const { send, run, close } = await openBrowser(9334);
await send('Page.enable');
await send('Browser.grantPermissions', { origin: url, permissions: ['notifications'] });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  window.spoken = [];
  speechSynthesis.speak = (speech) => window.spoken.push(speech.text);
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() {
      this.onstart();
      setTimeout(() => {
        const result = [{ transcript: 'who is the top scorer' }];
        result.isFinal = true;
        this.onresult({ results: [result] });
        this.onend();
      }, 200);
    }
    stop() {} abort() {}
  };` });
await send('Page.navigate', { url });
await sleep(1500);
await run(`localStorage.setItem('krikbuzz:token', ${JSON.stringify(fan.token)})`);
await api('/matches/derby/simulate', { balls: 1 }, admin.token);
await send('Page.navigate', { url: `${url}/match/derby` });
await sleep(2500);
await run('navigator.serviceWorker.ready.then(() => 1)');
const click = (text) => run(`[...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(text)} || b.ariaLabel === ${JSON.stringify(text)}).click()`);

await click('Get wicket alerts');
let status = '';
for (let i = 0; i < 70 && !status; i += 1) {
  await sleep(250);
  status = await run('document.querySelector(".alerts [role=status]").textContent');
}
let alert = null;
for (let i = 0; i < 12 && !alert && status.includes('are on'); i += 1) {
  await api('/matches/derby/simulate', { balls: 10 }, admin.token);
  await sleep(1500);
  alert = await run('navigator.serviceWorker.ready.then((r) => r.getNotifications()).then(([n]) => n ? { title: n.title, body: n.body } : null)');
}

await click('Ask');
await sleep(300);
await click('Ask by voice');
await sleep(1500);
const answer = await run('document.querySelector(".answers li p:nth-of-type(2)")?.textContent');
const spoken = await run('window.spoken');

const code = report({
  [`alerts turned on (${status})`]: status.includes('are on'),
  [`a real push arrived (${alert ? `${alert.title}. ${alert.body}` : 'none'})`]: alert?.title.startsWith('WICKET!'),
  [`a spoken question was answered (${answer})`]: /top scor/.test(answer ?? ''),
  'and the answer was read aloud': spoken.length === 1 && spoken[0] === answer,
});
await close();
process.exit(code);
