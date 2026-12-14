// An exported desktop app, run for real: Electron under Xvfb (software GL,
// as the smoke test's Chrome has), driven over CDP - it opens, its first
// page shows, and Play deals. For a project with a main menu and a Play
// button, as the examples have.
//
//   unzip klondike-desktop.zip && cd klondike-desktop && npm install
//   node <felt>/studio/scripts/check-desktop.mjs . [screenshot.png]
//
// The software-GL flags are the check's, not the app's: a real computer has
// a GPU. Exits 0 when it played.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const dir = process.argv[2];
const shotPath = process.argv[3] ?? 'desktop-check.png';
const port = 9700 + Math.floor(Math.random() * 200);
const app = spawn('xvfb-run', ['-a', '-s', '-screen 0 1280x900x24', 'node_modules/.bin/electron', '.', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--remote-debugging-port=${port}`],
  { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let output = '';
app.stdout.on('data', (d) => { output += d; });
app.stderr.on('data', (d) => { output += d; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (code) => { try { process.kill(-app.pid, 'SIGKILL'); } catch {} process.exit(code); };
let page;
for (let i = 0; i < 90 && !page; i++) {
  try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
  if (!page) await sleep(1000);
}
if (!page) { console.log('no window\n', output.slice(-2000)); done(1); }
console.log('window:', page.url, '|', page.title);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 1; const pending = new Map(); const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value).join(' '));
});
const send = (method, params = {}) => new Promise((r) => { pending.set(id, r); ws.send(JSON.stringify({ id: id++, method, params })); });
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
await send('Runtime.enable');
const until = async (expr, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await evaluate(expr)) return true; } catch {} await sleep(250); } return false; };
const results = {};
results.loaded = await until(`!!window.__felt`);
results.menu = await until(`[...document.querySelectorAll('.felt-page')].some((p) => !p.hidden && p.querySelector('.felt-hud__button'))`);
await evaluate(`[...document.querySelectorAll('.felt-page:not([hidden]) .felt-hud__button')].find((b) => b.textContent.trim() === 'Play').click()`);
results.dealt = await until(`window.__felt.session.game.table.cards.length > 0 && !window.__felt.session.game.table.busy`);
results.cards = await evaluate(`window.__felt.session.game.table.cards.length`);
results.size = await evaluate(`innerWidth + 'x' + innerHeight`);
results.fullscreenButton = await evaluate(`!!document.querySelector('#fullscreen svg')`);
await sleep(1500);
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(shotPath, Buffer.from(shot.result.data, 'base64'));
results.errors = errors;
console.log(JSON.stringify(results));
done(results.loaded && results.menu && results.dealt && !errors.length ? 0 : 1);
