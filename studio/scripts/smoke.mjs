// The studio in a real browser: headless Chrome with SwiftShader (WebGL2
// without a GPU), driven over CDP. It goes the way a person would - menu,
// an example, the editor, play, a whole game won, a new project from
// nothing - and saves a screenshot at every stop.
//
//   devrun up --name felt-studio --port-env PORT -- studio/scripts/serve.sh
//   node studio/scripts/smoke.mjs --host=$(devrun url felt-studio) [--shots=dir]
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const host = arg('host', 'http://localhost:4392').replace(/\/$/, '');
const shots = arg('shots', join(tmpdir(), 'felt-studio-shots'));
mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const port = 9000 + Math.floor(Math.random() * 900);
const profile = mkdtempSync(join(tmpdir(), 'felt-studio-smoke-'));
// --chrome=<path>: a newer browser than the system's (which is Chrome 100: no container queries).
const chrome = spawn(arg('chrome', 'google-chrome'), [
  '--headless=new', '--no-sandbox', '--hide-scrollbars',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--window-size=1280,800', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore', detached: true });

let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${what}`);
  if (!ok) failures++;
};
const done = (code) => {
  try { process.kill(-chrome.pid, 'SIGKILL'); } catch {}
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(code);
};
process.on('uncaughtException', (error) => { console.error(error); done(1); });

let page;
for (let i = 0; i < 40 && !page; i++) {
  try { page = (await (await fetch(`http://localhost:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch { await sleep(400); }
}
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => socket.addEventListener('open', r));
let id = 1;
const pending = new Map();
const errors = [];
socket.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).split('\n')[0]);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    // An object logged is said by what is in it, not as "Object" - and said where it happened, among the checks.
    const say = (a) => a.value ?? (a.preview ? `${a.description} {${a.preview.properties.map((p) => `${p.name}: ${p.value}`).join(', ')}}` : a.description);
    const text = m.params.args.map(say).join(' ');
    errors.push(text);
    console.log(`  !!   ${text.slice(0, 400)}`);
  }
});
const send = (method, params = {}) => new Promise((r) => { pending.set(id, r); socket.send(JSON.stringify({ id: id++, method, params })); });
const evaluate = async (expression) => {
  const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (reply.result?.exceptionDetails) throw new Error(`in page: ${reply.result.exceptionDetails.exception?.description ?? 'error'}`);
  return reply.result?.result?.value;
};
const until = async (expression, ms = 20000) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try { if (await evaluate(expression)) return true; } catch {}
    await sleep(200);
  }
  return false;
};
const shot = async (name) => {
  const { result } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(shots, `${name}.png`), Buffer.from(result.data, 'base64'));
};
const viewport = (width, height, mobile = false) =>
  send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
/** Clicks the first button (or link) whose text contains `text`. */
const clickText = (text, selector = 'button, a') => evaluate(`(() => {
  const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((b) => b.textContent.includes(${JSON.stringify(text)}));
  if (!el) return false; el.click(); return true; })()`);
const mouse = async (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
/** Where a board point is on the page. */
const onPage = (bx, by) => evaluate(`(() => { const c = document.querySelector('.felt-stage canvas').getBoundingClientRect();
  const b = window.__editor?.viewport()?.board ?? window.__play.board;
  return { x: c.left + ${bx} / b.width * c.width, y: c.top + ${by} / b.height * c.height }; })()`);
const tapBoard = async (bx, by) => {
  const at = await onPage(bx, by);
  await mouse('mouseMoved', at.x, at.y);
  await mouse('mousePressed', at.x, at.y);
  await sleep(40);
  await mouse('mouseReleased', at.x, at.y);
};
const dragBoard = async (from, to) => {
  const a = await onPage(from.x, from.y);
  const b = await onPage(to.x, to.y);
  await mouse('mouseMoved', a.x, a.y);
  await mouse('mousePressed', a.x, a.y);
  for (let i = 1; i <= 12; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x + (b.x - a.x) * i / 12, y: a.y + (b.y - a.y) * i / 12, button: 'left', buttons: 1 }); await sleep(16); }
  // Held still a moment before letting go, as a person setting a card down does: a drop, not a flick.
  for (let i = 0; i < 6; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: b.x, y: b.y, button: 'left', buttons: 1 }); await sleep(25); }
  await mouse('mouseReleased', b.x, b.y);
};
/** A flick: a quick short throw from a card, let go still moving - by (dx, dy) board units over a few frames. */
const flickBoard = async (from, by) => {
  const a = await onPage(from.x, from.y);
  const b = await onPage(from.x + by.x, from.y + by.y);
  await mouse('mouseMoved', a.x, a.y);
  await mouse('mousePressed', a.x, a.y);
  // One move a frame, as a finger's come: a quick throw the board can measure.
  for (let i = 1; i <= 4; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x + (b.x - a.x) * i / 4, y: a.y + (b.y - a.y) * i / 4, button: 'left', buttons: 1 }); await sleep(17); }
  await mouse('mouseReleased', b.x, b.y);
};

const pageHelpers = `window.hudButton = (text) => [...document.querySelectorAll('.felt-hud:not(.felt-page) .felt-hud__button')].find((b) => b.textContent.trim() === text);
  window.pageButton = (text) => [...document.querySelectorAll('.felt-page:not([hidden]) .felt-hud__button')].find((b) => b.textContent.trim() === text);`;
await send('Runtime.enable');
await send('Page.enable');
await viewport(1280, 800);
console.log(`smoking ${host}  (screenshots in ${shots})`);

// --- the main menu ------------------------------------------------------------
console.log('\nmenu');
await send('Page.navigate', { url: `${host}/` });
check(await until(`!!document.querySelector('app-menu-page h1')`), 'the main menu comes up');
check(await until(`document.querySelectorAll('app-menu-page .tile').length > 0`), 'the project browser shows tiles');
await sleep(1500);
await shot('01-menu');
check(await evaluate(`document.title`) === 'felt studio', 'the page is titled felt studio');

// --- an example, in the editor ------------------------------------------------
console.log('\neditor, with Klondike');
check(await clickText('Make a Copy'), 'Klondike can be copied from the Card Games templates');
check(await until(`location.pathname.startsWith('/edit/') && !!window.__editor?.viewport()?.board`), 'which opens it in the editor');
await sleep(1500);
const zones = await evaluate(`__editor.store.scene().zones.map((z) => z.id + 'x' + z.repeat).join(' ')`);
check(zones === 'stockx1 wastex1 foundationx4 columnx7', `its scene has stock, waste, 4 foundations, 7 columns (${zones})`);
const handles = await evaluate(`document.querySelectorAll('.handle').length`);
const things = await evaluate(`(() => { const s = __editor.store.scene(); return s.zones.reduce((n, z) => n + z.repeat, 0) + s.labels.length + s.buttons.length; })()`);
check(handles === things && things === 15, `a handle over every zone and label (${handles})`);
await shot('02-editor-klondike');
const sideways = `document.documentElement.scrollWidth - document.documentElement.clientWidth`;
check(await evaluate(sideways) === 0, `the editor fits the window: no sideways scroll at 1280 (${await evaluate(sideways)}px over)`);

// Select the columns by their handle, as a person would.
const colHandle = await evaluate(`(() => { const r = [...document.querySelectorAll('.handle')].find((h) => h.textContent.includes('column')).getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
await mouse('mouseMoved', colHandle.x, colHandle.y);
await mouse('mousePressed', colHandle.x, colHandle.y);
await mouse('mouseReleased', colHandle.x, colHandle.y);
check(await until(`__editor.store.selection()?.id === 'column' && !!document.querySelector('#rule-accepts')`), 'tapping a handle selects the zone and opens its rules');
check((await evaluate(`document.querySelector('#rule-accepts').value`)).includes('rank(cards[0]) === 13'), 'the inspector shows the column\'s accepts rule');
await shot('03-inspect-column');

// Where cards can go, worked out from the rules while the game is made: Routes on, the column selected, its arrows
// (to a foundation, to another column, and in from the waste and the foundations); Details says the waste and the
// stock never take a column's cards, and why. A rule changed changes the answer a moment later.
{
  const reachLines = `[...document.querySelectorAll('.routes .route text')].map((t) => t.textContent)`;
  const reachOut = `[...document.querySelectorAll('ul.reach[aria-label="From here"] li')].map((li) => li.querySelector('.verdict').textContent.trim() + ' ' + li.querySelector('.to').textContent.trim()).join(', ')`;
  await clickText('Routes', '.overlay-bar button');
  check(await until(`${reachLines}.length === 4`, 4000), `edit mode, Routes on, the column selected: its four routes drawn (${(await evaluate(reachLines)).join(' | ')})`);
  check(await until(`${reachOut} === 'possible → foundation, possible → column, never → stock, never → waste'`, 3000),
    `Details, where a column's cards can go: ${await evaluate(reachOut)}`);
  check(/turns down every card/.test(await evaluate(`document.querySelector('ul.reach').innerText`)), 'and why the waste never: its rule turns down every card');
  await evaluate(`__editor.store.updateZone('waste', { accepts: 'cards[0].rank === "K"' }, true)`);
  check(await until(`${reachOut}.includes('possible → waste')`, 3000) && await evaluate(`[...document.querySelectorAll('ul.reach li')].some((li) => li.innerText.includes('→ waste') && li.innerText.includes('any K'))`),
    'the waste told to take kings: a moment later, possible → waste, any K');
  await evaluate(`__editor.store.updateZone('waste', { accepts: 'false' }, true)`);
  check(await until(`${reachOut}.includes('never → waste')`, 3000), 'put back: never again');
  await shot('03b-reach-column');
  await clickText('Routes', '.overlay-bar button');
  check(await until(`${reachLines}.length === 0`, 2000), 'Routes off: the arrows are gone');
}

// A tutorial: Klondike's, from the Tutorials tab - its deal arranged (the A♣ alone in the first column), the table
// dark but for what a step is about, Next to go on, only the move asked for allowed, the move made by a real drag
// going on by itself, Undo off throughout; skipped, a real game is dealt.
{
  const S = `__editor.viewport().session()`;
  const caption = `document.querySelector('.felt-spotlight__caption')?.innerText ?? ''`;
  const stepNow = `(${S}?.tutorial()?.step ?? -9)`;
  await evaluate(`__editor.store.setDoc('tutorials')`);
  check(await until(`!!document.querySelector('app-tutorial-panel') && document.querySelector('app-tutorial-panel').innerText.includes('How to play Klondike')`, 3000),
    'the Tutorials tab lists the scene\'s tutorial');
  await evaluate(`[...document.querySelectorAll('app-tutorial-panel .row')].find((r) => r.textContent.includes('How to play'))?.click()`);
  await evaluate(`[...document.querySelectorAll('app-tutorial-panel button.play')][0]?.click()`);
  check(await until(`${stepNow} === 0 && /Get every card up/.test(${caption})`, 20000), 'Play: it deals, and the first step shows, the table dark behind its words');
  check(await evaluate(`${S}.game.table.zone('column-0').list.map((c) => c.card.rank + c.card.suit).join()`) === 'Aclubs', 'its deal is arranged: the A♣ alone in the first column');
  check(await evaluate(`${S}.game.table.zone('column-0').takes(${S}.game.table.zone('column-0').top) === undefined`), 'while a step only talks, no card can be picked up');
  await evaluate(`document.querySelector('.felt-spotlight__next').click()`);
  check(await until(`${stepNow} === 1`, 3000), 'Next goes on');
  await evaluate(`document.querySelector('.felt-spotlight__next').click()`);
  check(await until(`${stepNow} === 2 && !document.querySelector('.felt-spotlight__next')`, 3000), 'a step that waits for a move has no Next');
  const g = `${S}.game.table`;
  check(await evaluate(`${g}.zone('column-3').takes(${g}.zone('column-3').top) === undefined && !!${g}.zone('column-0').takes(${g}.zone('column-0').top)`),
    'only the card asked for can be picked up');
  check(await evaluate(`!${g}.zone('column-1').accepts([${g}.zone('column-0').topCard], ${g}.zone('column-0')) && ${g}.zone('foundation-0').accepts([${g}.zone('column-0').topCard], ${g}.zone('column-0'))`),
    'and only dropped where it is asked to go');
  check(await evaluate(`(document.querySelector('.felt-spotlight path')?.getAttribute('d')?.match(/Z/g)?.length ?? 0) >= 3`), 'the dark has holes cut in it: the ace, and the foundations');
  await shot('03c-tutorial-step');
  const ace = await evaluate(`(() => { const c = ${g}.zone('column-0').top; return { x: c.x, y: c.y }; })()`);
  const home = await evaluate(`(() => { const r = ${g}.zone('foundation-0').bounds(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await dragBoard(ace, home);
  check(await until(`${stepNow} === 3`, 5000), `the ace dragged home: the step goes on by itself (${await evaluate(stepNow)})`);
  check(await evaluate(`[...document.querySelectorAll('.overlay-bar button')].find((b) => b.textContent.includes('Undo'))?.disabled === true`),
    'Undo is off through a tutorial');
  check(/step 4 of 10/.test(await evaluate(`document.querySelector('.tutorial-chip')?.textContent ?? ''`)), 'the play bar says which step it is');
  await evaluate(`document.querySelector('.felt-spotlight__skip').click()`);
  check(await until(`!${S}?.tutorial() && document.querySelector('.felt-spotlight').style.display === 'none' && ${S}.game.table.zone('stock').size === 24`, 8000),
    'Skip: the tutorial is over, the dark gone, a real game dealt');
  await clickText('Stop');
  await until(`!__editor.store.playing()`, 3000);
  await evaluate(`__editor.store.setDoc('viewport')`);
}

// Drag the stock somewhere else, then undo it.
const stockAt = await evaluate(`(() => { const z = __editor.store.scene().zones[0]; return { x: z.x, y: z.y }; })()`);
const stockHandle = await evaluate(`(() => { const r = [...document.querySelectorAll('.handle')].find((h) => h.textContent.trim().split(' ')[0] === 'stock').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
await mouse('mouseMoved', stockHandle.x, stockHandle.y);
await mouse('mousePressed', stockHandle.x, stockHandle.y);
for (let i = 1; i <= 8; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: stockHandle.x + i * 5, y: stockHandle.y + i * 10, button: 'left', buttons: 1 }); await sleep(16); }
await mouse('mouseReleased', stockHandle.x + 40, stockHandle.y + 80);
const moved = await evaluate(`(() => { const z = __editor.store.scene().zones[0]; return { x: z.x, y: z.y }; })()`);
check(moved.y > stockAt.y + 20, `dragging the stock's handle moves it (${stockAt.y} -> ${moved.y})`);
await evaluate(`document.body.focus()`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', modifiers: 2, windowsVirtualKeyCode: 90 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', modifiers: 2, windowsVirtualKeyCode: 90 });
check(await until(`__editor.store.scene().zones[0].y === ${stockAt.y}`, 3000), 'ctrl+z puts it back');

// Pages: the game's menus, edited over the viewport.
const pageCount = await evaluate(`__editor.store.project().pages.length`);
check(pageCount === 6, `Klondike has six pages: main menu, rules, settings, statistics, pause, won (${pageCount})`);
await evaluate(`[...document.querySelectorAll('app-outliner-panel [role=option]')].find((r) => r.textContent.includes('paused')).click()`);
check(await until(`__editor.store.page()?.name === 'paused' && !!document.querySelector('.felt-page.edit:not([hidden])') && !!document.querySelector('app-page-details')
  && document.querySelector('.handles').classList.contains('off')`, 3000), 'a page in the Outliner opens over the viewport to edit, its details shown, the table\'s handles put away');
// The Screen group's Button (the Table group has one too, for the felt).
await evaluate(`[...document.querySelectorAll('app-outliner-panel .tile')].filter((t) => t.textContent.includes('Button')).pop().click()`);
check(await until(`__editor.store.widget()?.dock === 'center' && __editor.store.page()?.widgets.some((w) => w.id === __editor.store.widget().id)`, 3000),
  'Place › Button, while a page is open, puts the button on the page');
check(await until(`[...document.querySelectorAll('#u-action option')].some((o) => o.textContent.includes('Close this page'))`, 3000), 'a page\'s button can close its page, with no script');
await evaluate(`(() => { const s = document.querySelector('#u-action'); s.value = 'scene:' + __editor.store.scene().id; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
check(await until(`__editor.store.widget()?.action === 'scene:' + __editor.store.scene().id`, 2000), 'or another, naming where it goes: Play Table');
await sleep(400);
await shot('02b-edit-page');
await evaluate(`__editor.store.removeSelected()`);
await evaluate(`__editor.store.editPage(null)`);
check(await until(`!document.querySelector('.felt-page.edit') && !document.querySelector('.handles').classList.contains('off')`, 3000), 'back to the scene: the page is put away');

// The flow: pages and scenes as a graph, linked by dragging.
await clickText('Flow', '.docs button');
check(await until(`document.querySelectorAll('app-flow-panel .node').length === 8 && document.querySelectorAll('app-flow-panel path.edge').length === 14`, 3000),
  'the Flow tab draws Klondike\'s flow: start, six pages, the table; fourteen links (Show Me How runs its tutorial, on the table)');
await sleep(400);
await shot('02c-flow');
const centre = (sel) => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
const dragScreen = async (a, b) => {
  await mouse('mouseMoved', a.x, a.y);
  await mouse('mousePressed', a.x, a.y);
  for (let i = 1; i <= 10; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x + (b.x - a.x) * i / 10, y: a.y + (b.y - a.y) * i / 10, button: 'left', buttons: 1 }); await sleep(16); }
  await mouse('mouseReleased', b.x, b.y);
};
const tableId = await evaluate(`__editor.store.scene().id`);
const rulesId = await evaluate(`__editor.store.project().pages.find((p) => p.name === 'rules').id`);
const wonBefore = await evaluate(`__editor.store.scene().wonPage`);
await dragScreen(await centre(`[data-node="${tableId}"] .row:nth-of-type(2) .port`), await centre(`[data-node="${rulesId}"] .head`));
check(await until(`__editor.store.scene().wonPage === ${JSON.stringify(rulesId)}`, 3000), 'dragging the table\'s "When won" port onto the rules page links them: the rules show on a win');
await evaluate(`document.querySelector('app-flow-panel path.edge.k-won').parentElement.querySelector('.hit').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 });
check(await until(`__editor.store.scene().wonPage === ''`, 3000), 'a selected link goes with Delete: the win shows the banner again');
// Dropped on empty space, a link makes a new page there.
const pagesBefore = await evaluate(`__editor.store.project().pages.length`);
const canvasBox = await evaluate(`(() => { const r = document.querySelector('app-flow-panel .canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
await dragScreen(await centre(`[data-node="${tableId}"] .row:nth-of-type(2) .port`), { x: canvasBox.x + canvasBox.w - 40, y: canvasBox.y + canvasBox.h - 40 });
check(await until(`__editor.store.project().pages.length === ${pagesBefore + 1} && __editor.store.scene().wonPage === __editor.store.project().pages.at(-1).id`, 3000),
  'dropped on empty space, a link makes a new page there, linked');
await sleep(300);
await shot('02d-flow-new-page');
for (let i = 0; i < 3; i++) await evaluate(`__editor.store.undo()`);
check(await until(`__editor.store.project().pages.length === ${pagesBefore} && __editor.store.scene().wonPage === ${JSON.stringify(wonBefore)}`, 3000), 'undo takes it all back');
await clickText('Viewport', '.docs button');

// --- playing it in place ------------------------------------------------------
// --- exported: the game on its own ------------------------------------------------
console.log('\nexporting Klondike');
const editorUrl = await evaluate('location.href');
await evaluate('__editor.store.saveNow()');
const exportDir = mkdtempSync(join(tmpdir(), 'felt-export-'));
await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: exportDir, eventsEnabled: true });
await clickText('Build', '.drawer.right .tab');
check(await until(`!!document.querySelector('app-build-panel') && !document.querySelector('app-build-panel .error')`, 3000), 'the Build tab: nothing stops an export');
const waitFor = async (file, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (existsSync(join(exportDir, file))) { await sleep(300); return true; } await sleep(200); } return false; };
await clickText('Export Web Build', 'app-build-panel button');
check(await waitFor('klondike-web.zip'), 'Export Web Build downloads klondike-web.zip');
// Unzipped by Python's zipfile - another's reading of the zip than ours.
const site = join(exportDir, 'site', 'games');
mkdirSync(site, { recursive: true });
execFileSync('python3', ['-m', 'zipfile', '-e', join(exportDir, 'klondike-web.zip'), site]);
const web = join(site, 'klondike-web');
const listed = readdirSync(web).sort().join(' ');
check(listed === 'README.md cards fonts game.js index.html player.js start.js', `it unzips to a site: ${listed}`);
check(readdirSync(join(web, 'cards', 'art')).join() === 'casino', 'with only the art its deck uses (casino)');
check(!/new Function|eval\(/.test(readFileSync(join(web, 'game.js'), 'utf8')), 'its scripts are written as code: no eval');
// Served from a plain static server, under a path - as a host would.
const sitePort = 9500 + Math.floor(Math.random() * 400);
const server = spawn('python3', ['-m', 'http.server', String(sitePort), '--bind', '127.0.0.1'], { cwd: join(exportDir, 'site'), stdio: 'ignore' });
process.on('exit', () => server.kill());
await sleep(800);
const failed = [];
await send('Network.enable');
socket.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) failed.push(`${m.params.response.status} ${m.params.response.url}`);
  if (m.method === 'Network.loadingFailed' && !m.params.canceled) failed.push(`failed ${m.params.errorText}`);
});
const errorsBefore = errors.length;
await send('Page.navigate', { url: `http://127.0.0.1:${sitePort}/games/klondike-web/index.html` });
check(await until(`!!window.__felt && document.title === 'Klondike'`, 15000), 'the exported game opens, at a path on a plain host: "Klondike"');
check(await until(`[...document.querySelectorAll('.felt-page')].some((p) => !p.hidden && p.textContent.includes('KLONDIKE'))`, 8000), 'on its main menu');
check(await evaluate(`![...document.querySelectorAll('.felt-hud__w')].some((w) => /[{}]/.test(w.textContent))`), 'its screen shows values, never a template\'s {braces}');
await sleep(800);
await shot('17-exported-menu');
// Watched from the moment the deal starts: are the cards drawn then, and still on their way? (A deal run
// while the art is still being painted plays unseen: the cards appear already dealt.)
await evaluate(`(() => { window.__dealSeen = null; const t = setInterval(() => { const g = window.__felt?.session?.game;
  if (!g || !g.zones?.column?.some((c) => c.size > 0)) return; clearInterval(t);
  // A move puts cards in their zone at once and flies them there: so the last column's top card, still in flight.
  const col = g.zones.column[6]; const top = col.top; const at = col.places(col.size)[col.size - 1];
  window.__dealSeen = { drawn: g.table.cards.every((c) => c.revealed), busy: g.table.busy, away: Math.round(Math.hypot(top.x - at.x, top.y - at.y)) }; }, 5); })()`);
await evaluate(`[...document.querySelectorAll('.felt-page:not([hidden]) .felt-hud__button')].find((b) => b.textContent.trim() === 'Play').click()`);
check(await until(`window.__felt.session.game.table.zone('column-6')?.size === 7 && !window.__felt.session.game.table.busy`, 15000), 'Play deals: seven cards in the last column');
const seen = await evaluate(`window.__dealSeen`);
check(seen?.drawn === true && seen.busy && seen.away > 50, `the deal is seen: every card drawn as it starts, the cards flying from the stock (${JSON.stringify(seen)})`);
await sleep(1200);
await shot('18-exported-play');
check(await evaluate(`getComputedStyle(document.body).backgroundColor === 'rgb(19, 70, 58)' && getComputedStyle(document.querySelector('#stage canvas')).boxShadow === 'none'`),
  'on a wide screen the felt runs to the edges: the page is the table\'s felt (#13463a), the table unshadowed');
const stats = await evaluate(`[...document.querySelectorAll('.felt-hud:not(.felt-page) .felt-hud__stat .cap')].map((c) => c.textContent).join()`);
check(stats === 'Moves,Home,Passes', `its screen is there: ${stats}`);
check(failed.length === 0, `every file it asked for was there${failed.length ? `:\n    ${failed.join('\n    ')}` : ''}`);
// On a phone: the whole board on the screen, nothing off its edge.
await viewport(412, 915, true);
await sleep(1200);
const fit = await evaluate(`(() => { const r = (el) => el.getBoundingClientRect(); const c = r(document.querySelector('#stage canvas'));
  const buttons = [...document.querySelectorAll('.felt-hud:not(.felt-page) .felt-hud__w')].map((w) => r(w));
  return { inner: innerWidth, left: Math.round(c.left), right: Math.round(c.right), hudRight: Math.round(Math.max(...buttons.map((b) => b.right))) }; })()`);
check(fit.left >= 0 && fit.right <= fit.inner && fit.hudRight <= fit.inner, `on a phone (412 wide) the board and its screen fit: ${JSON.stringify(fit)}`);
await shot('18b-exported-phone');
// A message coming or going - the tip after the first move - moves nothing.
const boardAt = `(() => { const c = document.querySelector('#stage canvas').getBoundingClientRect(); return [Math.round(c.left), Math.round(c.top), Math.round(c.width), Math.round(c.height)].join(); })()`;
const statusBefore = await evaluate(`document.getElementById('status').textContent`);
const boardBefore = await evaluate(boardAt);
const stockOnPage = await evaluate(`(() => { const c = document.querySelector('#stage canvas').getBoundingClientRect(); const b = window.__felt.board;
  const s = window.__felt.session.game.zones.stock.stack; return { x: c.left + s.x / b.width * c.width, y: c.top + s.y / b.height * c.height }; })()`);
await mouse('mouseMoved', stockOnPage.x, stockOnPage.y);
await mouse('mousePressed', stockOnPage.x, stockOnPage.y);
await sleep(40);
await mouse('mouseReleased', stockOnPage.x, stockOnPage.y);
await sleep(1000);
const statusAfter = await evaluate(`document.getElementById('status').textContent`);
check(statusBefore !== statusAfter && await evaluate(boardAt) === boardBefore,
  `the status line changing ("${statusBefore.slice(0, 20)}…" to "${statusAfter}") moves nothing: the board stays at ${boardBefore}`);
await viewport(1280, 800);
check(errors.length === errorsBefore, `no errors (a strict content security policy, no eval)${errors.length > errorsBefore ? `:\n    ${errors.slice(errorsBefore).join('\n    ')}` : ''}`);
await send('Network.disable');
server.kill();
// And as a desktop app.
await send('Page.navigate', { url: editorUrl });
await until(`!!window.__editor?.viewport()?.board`, 15000);
await clickText('Build', '.drawer.right .tab');
await until(`!!document.querySelector('app-build-panel')`, 3000);
await clickText('Export Desktop App', 'app-build-panel button');
check(await waitFor('klondike-desktop.zip'), 'Export Desktop App downloads klondike-desktop.zip');
execFileSync('python3', ['-m', 'zipfile', '-e', join(exportDir, 'klondike-desktop.zip'), exportDir]);
const desk = join(exportDir, 'klondike-desktop');
check(readdirSync(desk).sort().join(' ') === 'README.md game main.js package.json' && existsSync(join(desk, 'game', 'index.html')),
  'it unzips to an Electron app: package.json, main.js, the game');
execFileSync(process.execPath, ['--check', join(desk, 'main.js')]);
check(JSON.parse(readFileSync(join(desk, 'package.json'), 'utf8')).devDependencies.electron === '45.4.1', 'its main process parses; Electron pinned to 45.4.1');
console.log(`    (exports kept in ${exportDir})`);
await clickText('Viewport', '.docs button');

// --- form factors: the game on every screen ------------------------------------
console.log('\nDevices: the game on every screen');
await evaluate(`localStorage.removeItem('felt-studio-devices')`);
await clickText('Devices', '.docs button');
const framesReady = (n) => `[...document.querySelectorAll('iframe.device-frame')].length === ${n}
  && [...document.querySelectorAll('iframe.device-frame')].every((f) => !!f.contentWindow?.__felt && !!f.contentDocument.querySelector('.felt-page:not([hidden])'))`;
check(await until(framesReady(4), 20000), 'the Devices tab plays the game on four screens: phone, phone landscape, tablet, laptop - each on its main menu');
await sleep(800);
await clickText('Check Layouts');
const verdicts = () => evaluate(`Object.fromEntries([...document.querySelectorAll('figure.device')].map((f) => [f.querySelector('.name').textContent + ' ' + f.querySelector('.size').textContent,
  [...f.querySelectorAll('.found li')].map((l) => l.textContent).join(' | ')]))`);
await sleep(300);
const v = await verdicts();
check(v['Phone 390×844'].startsWith('Fits') && v['Tablet 820×1180'].startsWith('Fits') && v['Laptop 1366×768'].startsWith('Fits'), 'Check Layouts: the phone, tablet and laptop fit');
check(/Cards are 2\dpx wide/.test(v['Phone landscape 844×390']), `and finds Klondike's cards too small on a phone turned sideways: "${v['Phone landscape 844×390']}"`);
await shot('20-devices');
// Turned: the phone, the other way up.
await evaluate(`document.querySelector('figure.device button[aria-label="Turn the Phone"]').click()`);
check(await until(`[...document.querySelectorAll('figure.device .size')].map((x) => x.textContent).join() === '844×390,844×390,820×1180,1366×768'`, 3000), 'a device turns: the phone is 844×390 now');
await evaluate(`document.querySelector('figure.device button[aria-label="Turn the Phone"]').click()`);
// Added and taken away.
await evaluate(`(() => { const s = document.querySelector('#dev-add'); s.value = 'phone-small'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
check(await until(framesReady(5), 15000), 'a small phone added: five screens');
await evaluate(`document.querySelector('figure.device button[aria-label="Remove the Small phone"]').click()`);
check(await until(framesReady(4), 15000), 'and removed');
// Edited: the previews reload by themselves.
await evaluate(`__editor.store.updateBuild({ title: 'Klondike Preview' }, true)`);
check(await until(`[...document.querySelectorAll('iframe.device-frame')].every((f) => f.contentDocument?.title === 'Klondike Preview')`, 10000), 'an edit reloads every preview by itself');
await evaluate(`__editor.store.undo()`);
await clickText('Viewport', '.docs button');

console.log('\nUI Design: the theme and its styles');
await clickText('UI Design', '.docs button');
check(await until(`document.querySelectorAll('app-ui-design-panel .list .row:not(.theme)').length === 12`, 5000),
  'the UI Design tab lists the theme\'s twelve styles: three buttons, a stat, three texts - and the effects: two floats, two banners, a glow');
const styleList = await evaluate(`[...document.querySelectorAll('app-ui-design-panel .list .row:not(.theme)')].map((r) => r.querySelector('.name').textContent + ':' + r.querySelector('.count').textContent).join(' ')`);
check(/^Primary:[1-9]\d* Secondary:[1-9]\d* Compact:2 Stat:[1-9]\d* Title:[1-9]\d* Body:[1-9]\d* Note:[1-9]\d* Gain:1 Loss:1 Call-out:0 Notice:1 Flash:1$/.test(styleList), `with how many widgets use each (${styleList})`);
await evaluate(`[...document.querySelectorAll('app-ui-design-panel .list .row')].find((r) => r.textContent.includes('Primary')).click()`);
check(await until(`document.querySelectorAll('app-ui-design-panel .states figure').length === 5`, 3000), 'Primary shows its five states: normal, hover, pressed, disabled, focused');
const disabledOpacity = await evaluate(`getComputedStyle(document.querySelector('app-ui-design-panel .states .is-disabled')).opacity`);
check(disabledOpacity === '0.4', `drawn by the game's own stylesheet: disabled at ${disabledOpacity}`);
await shot('21-ui-design');
await evaluate(`__editor.store.selectStyle('callout')`);
check(await until(`!!document.querySelector('app-ui-design-panel .banner-word') && [...document.querySelectorAll('app-ui-design-panel .props-pane label')].some((l) => l.textContent === 'Where')`, 3000),
  'an effect style - the Call-out banner - shows its specimen, where it goes and how long it lasts');
await evaluate(`[...document.querySelectorAll('app-ui-design-panel button')].find((b) => b.textContent.includes('Play It')).click()`);
await sleep(300);
check(await evaluate(`document.querySelector('app-ui-design-panel .banner-word').getAnimations().length === 1`), 'Play It plays it');
await shot('21b-ui-design-banner');
await evaluate(`__editor.store.selectStyle('primary')`);
// One edit to the style: every button in it changes, in the viewport and in the played game.
await evaluate(`__editor.store.updateStyle('primary', { fill: '#3366cc', radius: 20 }, true)`);
check(await until(`getComputedStyle(document.querySelector('app-ui-design-panel .states button')).backgroundColor === 'rgb(51, 102, 204)'`, 3000), 'its fill changed: the specimens follow');
await clickText('Viewport', '.docs button');
await evaluate(`__editor.store.editPage(__editor.store.project().pages.find((p) => p.name === 'mainMenu').id)`);
const playBg = `[...document.querySelectorAll('.felt-page:not([hidden]) .felt-hud__button')].find((b) => b.textContent.trim() === 'Play')`;
check(await until(`(() => { const b = ${playBg}; return b && getComputedStyle(b).backgroundColor === 'rgb(51, 102, 204)' && getComputedStyle(b).borderTopLeftRadius === '20px'; })()`, 5000),
  'and so does the main menu\'s Play button in the viewport: the style, not the widget, decides');
const howTo = await evaluate(`getComputedStyle([...document.querySelectorAll('.felt-page:not([hidden]) .felt-hud__button')].find((b) => b.textContent.includes('Rules'))).backgroundColor`);
check(howTo === 'rgb(233, 220, 180)', `a Secondary button keeps its own look (${howTo})`);
await evaluate(`__editor.store.undo()`);
// A preset: the whole theme, one undo step.
await evaluate(`__editor.store.applyThemePreset('casino')`);
check(await until(`(() => { const b = ${playBg}; return b && getComputedStyle(b).textTransform === 'uppercase' && getComputedStyle(b).borderTopLeftRadius === '2px'; })()`, 5000), 'the Casino preset: capitals, square corners');
await shot('22-casino-theme');
await evaluate(`__editor.store.undo()`);
check(await until(`(() => { const b = ${playBg}; return b && getComputedStyle(b).textTransform === 'none' && getComputedStyle(b).backgroundColor === 'rgb(242, 194, 48)'; })()`, 5000), 'one undo takes the whole preset back');
// A style in use cannot go; a widget names a style of its own kind.
await evaluate(`__editor.store.removeStyle('primary')`);
check(await evaluate(`__editor.store.project().theme.styles.some((s) => s.id === 'primary')`), 'a style in use is not deleted (its widgets are named in the log)');
await evaluate(`__editor.store.editPage(null)`);

console.log('\nParticles: effects, edited and played on the felt');
await clickText('Particles', '.docs button');
check(await until(`[...document.querySelectorAll('app-particles-panel .list .row .name')].map((n) => n.textContent).join() === 'confetti,sparkle'`, 5000),
  'the Particles tab lists Klondike\'s effects: confetti, sparkle');
check(await evaluate(`!document.querySelector('app-particles-panel .props-pane .head')`), 'with none chosen for you: nothing is edited until one is picked');
await evaluate(`[...document.querySelectorAll('app-particles-panel .list .row')][0].click()`);
const feltParticles = `(() => { const c = document.querySelector('app-particles-panel .stage canvas'); return c ? Number(document.querySelector('app-particles-panel .bar .hint').textContent.match(/(\\d+) particles/)?.[1] ?? 0) : -1; })()`;
check(await until(`${feltParticles} > 20`, 4000), `picked, confetti plays on a felt board of its own: ${await evaluate(feltParticles)} particles`);
await sleep(400);
await shot('23-particles');
// An edit: the count, and the preview plays the new one.
await evaluate(`__editor.store.updateParticle(__editor.store.particle(), { count: 7, spawn: 0, life: [4000, 4000] }, true)`);
await sleep(3200);
await evaluate(`[...document.querySelectorAll('app-particles-panel .bar button')].find((b) => b.textContent.includes('Burst')).click()`);
check(await until(`${feltParticles} === 7`, 4000), `an edit plays at once: a count of 7 is 7 on the felt (${await evaluate(feltParticles)})`);
await evaluate(`__editor.store.undo()`);
// A new one from a preset; and one a script names cannot be deleted.
await evaluate(`(() => { const s = document.querySelector('app-particles-panel .preset select'); s.value = 'fireworks'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
check(await until(`__editor.store.project().particles.map((x) => x.name).join() === 'confetti,sparkle,fireworks' && !!document.querySelector('app-particles-panel #p-name')`, 3000),
  'a preset makes a new effect, picked');
await evaluate(`__editor.store.undo()`);
await evaluate(`__editor.store.removeParticle(__editor.store.project().particles[1].id)`);
check(await evaluate(`__editor.store.project().particles.some((x) => x.name === 'sparkle')`), 'an effect a script names - the foundation\'s burst(to, \'sparkle\') - is not deleted');
await clickText('Viewport', '.docs button');

console.log('\nplaying Klondike in the editor');
check(await clickText('Play', '.toolbar button'), 'Play starts the game');
// It opens on its main menu: nothing dealt, the table behind it untouchable.
const openPage = `[...document.querySelectorAll('.felt-page')].filter((p) => !p.hidden).map((p) => p.querySelector('.felt-hud__w').textContent.trim().split(' ')[0]).join(' ')`;
await evaluate(pageHelpers);
check(await until(`${openPage} === 'KLONDIKE' && __editor.viewport().session()?.game.table.cards.length === 0`, 8000), 'it opens on its main menu, with nothing dealt');
await sleep(500);
await shot('03b-main-menu');
await evaluate(`pageButton('Rules').click()`);
check(await until(`${openPage} === 'KLONDIKE How'`, 3000), '"Rules" (a button\'s action) opens the rules over the menu');
await evaluate(`pageButton('Back').click()`);
check(await until(`${openPage} === 'KLONDIKE'`, 3000), '"Back" closes it, back to the menu');
// "Show Me How": a button whose action starts the tutorial - the menu closed, the lesson's deal dealt, its first step showing.
await evaluate(`pageButton('Show Me How').click()`);
check(await until(`${openPage} === '' && __editor.viewport().session()?.tutorial()?.step === 0 && /Get every card up/.test(document.querySelector('.felt-spotlight__caption')?.innerText ?? '')`, 20000),
  '"Show Me How" (a button\'s action) closes the menu and starts the tutorial');
await evaluate(`document.querySelector('.felt-spotlight__skip').click()`);
check(await until(`!__editor.viewport().session().tutorial() && __editor.viewport().session().game.table.zone('stock').size === 24`, 8000), 'skipped, a real game is dealt');
await evaluate(`__editor.viewport().session().game.showPage(__editor.store.project().startPage)`);
check(await until(`${openPage} === 'KLONDIKE'`, 3000), 'and the menu opened again over it');
await evaluate(`pageButton('Play').click()`);
check(await until(`__editor.store.playing() && __editor.viewport().session()?.game.table.zone('column-6')?.size === 7 && ${openPage} === ''`, 15000), '"Play" closes the menu and deals: seven cards in the last column');
await until(`__editor.viewport().session().game.zones.column.every((c) => c.topCard?.faceUp)`, 8000);
await sleep(800);
const faceUp = await evaluate(`__editor.viewport().session().game.zones.column.map((c) => c.cards.filter((s) => s.card.faceUp).length).join('')`);
check(faceUp === '1111111', `each column turned its last card up (${faceUp})`);
await shot('04-playing');

// A real tap on the stock turns one onto the waste; undo takes it back.
const game = `__editor.viewport().session().game`;
const stockPlace = await evaluate(`(() => { const s = ${game}.zones.stock.stack; return { x: s.x, y: s.y }; })()`);
await tapBoard(stockPlace.x, stockPlace.y);
check(await until(`${game}.zones.waste.size === 1 && ${game}.zones.waste.topCard.faceUp`, 5000), 'tapping the stock turns a card onto the waste');
await sleep(500);
check(await until(`__editor.viewport().session().canUndo()`, 3000), 'and that can be undone');
await clickText('Undo', 'app-scene-viewport button');
check(await until(`${game}.zones.waste.size === 0 && ${game}.zones.stock.size === 24`, 5000), 'Undo puts it back on the stock');
await sleep(500);

// A real drag: find a column top that another column accepts, and drag it there - dealing again, a few
// times, until a deal has one: these checks are too important to skip on a deal that happens not to.
const hasMove = `(() => { const cols = ${game}.zones.column; return cols.some((a) => a.top && cols.some((b) => a !== b && b.accepts([a.topCard], a))); })()`;
for (let i = 0; i < 8 && !(await evaluate(hasMove)); i++) {
  await evaluate(`${game}.newGame()`);
  await until(`${game}.table.zone('column-6')?.size === 7 && !${game}.table.busy`, 15000);
  await sleep(400);
}
const legal = await evaluate(`(() => { const g = ${game}; const cols = g.zones.column;
  for (const a of cols) for (const b of cols) { if (a === b || !a.top) continue;
    if (b.accepts([a.topCard], a)) { const p = b.next(); return { from: { x: a.top.x, y: a.top.y }, to: { x: p.x, y: p.y }, a: a.id, b: b.id, card: a.topCard.id }; } }
  return null; })()`);
if (legal) {
  check(await until(`hudButton('Undo')?.disabled === true`, 3000), 'the screen\'s Undo button is disabled: nothing to undo');
  await dragBoard(legal.from, legal.to);
  check(await until(`${game}.table.zone(${JSON.stringify(legal.b)}).topCard?.id === ${JSON.stringify(legal.card)}`, 5000),
    `dragging ${legal.card} from ${legal.a} to ${legal.b} is allowed by the column's rule`);
  check(await until(`(() => { const z = ${game}.table.zone(${JSON.stringify(legal.a)}); return z.empty || z.topCard.faceUp; })()`, 4000),
    `the column's own onLeave turns up what ${legal.a} uncovered`);
  // One action, one undo: the drop, and the card its onLeave turned up after an await, go back together.
  const uncovered = await evaluate(`(() => { const z = ${game}.table.zone(${JSON.stringify(legal.a)}); return z.empty ? null : z.topCard.id; })()`);
  check(await until(`hudButton('Undo')?.disabled === false`, 3000), 'after the move, Undo is there to press');
  await evaluate(`hudButton('Undo').click()`);
  check(await until(`(() => { const g = ${game}; const a = g.table.zone(${JSON.stringify(legal.a)}); const b = g.table.zone(${JSON.stringify(legal.b)});
    const turnedBack = ${JSON.stringify(uncovered)} === null || !g.table.card(${JSON.stringify(uncovered)}).card.faceUp;
    return a.topCard?.id === ${JSON.stringify(legal.card)} && b.topCard?.id !== ${JSON.stringify(legal.card)} && turnedBack && !g.table.busy; })()`, 6000),
    `one Undo takes back the whole move: ${legal.card} back on ${legal.a}, and the card it uncovered face down again`);
  check(await until(`hudButton('Undo')?.disabled === true`, 3000), 'and Undo is disabled again: that was the only step');
} else {
  console.log('  (no column-to-column move in this deal; drag not tried)');
}
// An illegal drag is sent back.
const illegal = await evaluate(`(() => { const g = ${game}; const cols = g.zones.column;
  for (const a of cols) for (const b of cols) { if (a === b || !a.top || !b.top) continue;
    if (!b.accepts([a.topCard], a)) { const p = b.next(); return { from: { x: a.top.x, y: a.top.y }, to: { x: p.x, y: p.y }, a: a.id, card: a.topCard.id }; } }
  return null; })()`);
await dragBoard(illegal.from, illegal.to);
await sleep(900);
check(await evaluate(`${game}.table.zone(${JSON.stringify(illegal.a)}).topCard?.id === ${JSON.stringify(illegal.card)}`), `a drop the rules refuse goes back (${illegal.card})`);

// The HUD's Menu button pauses: a page over the table, which cannot then be played.
await evaluate(`hudButton('Menu').click()`);
check(await until(`${openPage} === 'Paused'`, 3000), 'the Menu button on the screen opens the pause page');
const tapped = await evaluate(`__editor.viewport().session().game.zones.waste.size`);
await tapBoard(stockPlace.x, stockPlace.y);
await sleep(600);
check(await evaluate(`__editor.viewport().session().game.zones.waste.size === ${tapped}`), 'while it is open, a tap on the stock does nothing');
await evaluate(`pageButton('Resume').click()`);
check(await until(`${openPage} === ''`, 3000), '"Resume" closes it');

// Effects: recorded as they appear - they are gone in a second.
const recordFx = () => evaluate(`(() => { window.__fx = []; new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) {
  if (n instanceof HTMLElement && /felt-float|felt-toast|felt-hud__float/.test(n.className)) window.__fx.push({ cls: n.className.split(' ')[0], text: n.textContent,
    color: getComputedStyle(n).color, font: getComputedStyle(n).fontFamily.split(',')[0] }); } }).observe(document.body, { childList: true, subtree: true }); })()`);
await recordFx();
const fx = () => evaluate(`JSON.stringify(window.__fx)`);
// An ace home: the Home stat floats its "+1" (its On Rise, the Gain float).
const ace = await evaluate(`(() => { const g = ${game}; const a = g.table.cards.find((c) => c.card.rank === 'A' && c.card.faceUp && g.table.zoneOf(c)?.top === c)
  ?? g.table.cards.find((c) => c.card.rank === 'A'); if (!a.card.faceUp) a.setFaceUp(true); return a.card.id; })()`);
await evaluate(`__editor.viewport().session().game.table.move(__editor.viewport().session().game.table.card('${ace}'), __editor.viewport().session().game.zones.foundation[0], { by: 'tap' })`);
const gained = await until(`window.__fx.some((f) => f.cls === 'felt-hud__float' && f.text === '+1')`, 4000);
if (!gained) console.log('    effects:', await fx());
check(gained, `an ace home: the Home stat floats "+1", in the Gain float (${JSON.parse(await fx()).find((f) => f.text === '+1')?.color})`);
await sleep(400);
await evaluate(`window.__fx = []`);
await evaluate(`__editor.viewport().session().undo()`);
await until(`${game}.zones.foundation[0].size === 0 && !${game}.table.busy`, 4000);
await sleep(700);
check(!JSON.parse(await fx()).some((f) => f.cls === 'felt-hud__float'), `and Undo takes it back without a "-1": putting the table back is not a play (${await fx()})`);

// Everything that happened is recorded, in order.
const kinds = await evaluate(`[...new Set(${game}.record.events.map((e) => e.type))].join(' ')`);
// (A refused drop is in the record when the deal gave one to try: not every deal does.)
// (A tap the table turns into a move is that move, by: tap; a refused drop, when the deal gave one to try.)
check(['game', 'pickup', 'move', 'undo', 'press', 'page', 'state'].every((k) => kinds.split(' ').includes(k)), `every event of the game is recorded: ${kinds}`);
const dragged = await evaluate(`${game}.record.events.find((e) => e.type === 'move' && e.by === 'drag')`);
check(!!dragged && dragged.count >= 1 && /^column-/.test(dragged.from) && /^column-/.test(dragged.to), `a drag is a move, with its cards and where from and to (${JSON.stringify(dragged)?.slice(0, 120)})`);
check(await evaluate(`__editor.viewport().session().game.record.events.some((e) => e.type === 'state' && e.key === 'moves' && e.delta === 1)`), 'and state.moves going up is an event: a number scored');
check(await evaluate(`typeof ${game}.elapsed === 'number' && ${game}.elapsed > 0`), 'the game knows how long it has been going');

// Win: every card home, by suit from the ace - the script's isWon sees it.
await evaluate(`(async () => { const g = ${game}; const order = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
  const suits = ['spades','hearts','diamonds','clubs'];
  for (const [i, suit] of suits.entries()) for (const rank of order) {
    const sprite = g.table.card('pack/' + suit + '-' + rank); if (!sprite.card.faceUp) sprite.setFaceUp(true);
    await g.table.move(sprite, g.zones.foundation[i], { instant: true }); } })()`);
check(await until(`${openPage} === 'Solved!' && !document.querySelector('.banner')`, 5000), 'moving every card home wins: the scene\'s won page opens, not the banner');
const suitDone = JSON.parse(await fx()).filter((f) => f.cls === 'felt-toast').map((f) => f.text.replace(/×\d+$/, ''));
check(suitDone.includes('Spades complete!'), `a whole suit home: the foundation's script calls a Notice banner (${[...new Set(suitDone)].join(', ')})`);
check((await evaluate(`document.querySelector('app-scene-viewport .status').textContent`)).startsWith('Solved in'), 'onWin wrote to the status line');
const wonStats = await evaluate(`[...document.querySelectorAll('.felt-page:not([hidden]) .felt-hud__stat')].map((v) => v.querySelector('.cap').textContent + '=' + v.querySelector('.val').textContent).join(' ')`);
check(wonStats.startsWith(`Moves=${await evaluate(`__editor.viewport().session().game.state.moves`)} Time=`) && /Time=\d+:\d\d$/.test(wonStats),
  `and its Moves and Time stats show the moves and how long it took, by their templates (${wonStats})`);
await sleep(400);
await shot('05b-won-page');
await evaluate(`pageButton('Main Menu').click()`);
check(await until(`${openPage} === 'Solved! KLONDIKE'`, 3000), '"Main Menu" opens the menu over it');
await evaluate(`pageButton('Play').click()`);
check(await until(`${openPage} === '' && __editor.viewport().session().game.table.zone('column-6')?.size === 7 && !__editor.viewport().session().game.won`, 10000), 'and Play from there closes both and deals again');
await shot('05-won');
await clickText('Stop', '.toolbar button');
check(await until(`!__editor.store.playing() && document.querySelectorAll('.handle').length === 15`, 5000), 'Stop goes back to editing');

console.log('\nStatistics: every game, every event');
await clickText('Statistics', '.docs button');
check(await until(`document.querySelectorAll('app-stats-panel .list .row').length === 12`, 5000), 'the Statistics tab lists Klondike\'s twelve statistics');
const winsRow = await evaluate(`[...document.querySelectorAll('app-stats-panel .list .row')].find((r) => r.querySelector('.name').textContent === 'wins').querySelector('.val').textContent`);
check(/· [1-9]/.test(winsRow), `wins, this game · every game: ${winsRow} - the game won above is counted`);
check(await until(`[...document.querySelectorAll('app-stats-panel .events .type')].some((t) => t.textContent === 'game')`, 3000), 'Events: the last game\'s, as they happened');
await shot('27-stats-events');
await evaluate(`[...document.querySelectorAll('app-stats-panel .bar .tab')].find((t) => t.textContent.includes('Games')).click()`);
const rows = await until(`document.querySelectorAll('app-stats-panel tbody tr').length >= 3 && [...document.querySelectorAll('app-stats-panel tbody td')].some((td) => td.textContent === 'won')`, 3000);
check(rows, `Games: every game kept, each with every statistic, and the total (${await evaluate(`document.querySelectorAll('app-stats-panel tbody tr').length`)} rows)`);
await shot('28-stats-games');
// A statistic declared now counts the games already played: the sum of every state change of moves.
await evaluate(`__editor.store.addStat()`);
await evaluate(`__editor.store.updateStat(__editor.store.stat(), { name: 'movesMade', event: 'state', measure: 'sum', field: 'delta', where: { field: 'key', value: 'moves' } }, true)`);
const made = await until(`(() => { const r = [...document.querySelectorAll('app-stats-panel .list .row')].find((x) => x.querySelector('.name').textContent === 'movesMade'); return r && /· [1-9]/.test(r.querySelector('.val').textContent); })()`, 3000);
check(made, 'a statistic declared now is worked out over the games already played');
await evaluate(`__editor.store.undo()`);
await evaluate(`__editor.store.removeStat(__editor.store.project().stats.find((x) => x.name === 'wins').id)`);
check(await evaluate(`__editor.store.project().stats.some((x) => x.name === 'wins')`), 'a statistic a template reads ({allTime.wins} on the main menu) is not deleted');
await clickText('Viewport', '.docs button');

console.log('\nKlondike options: draw three, either hand');
await evaluate(`localStorage.removeItem('felt-options:' + __editor.store.project().id)`);
check(await clickText('Play', '.toolbar button'), 'Play again');
await until(`${openPage} === 'KLONDIKE'`, 8000);
// The Statistics page: a table of the game's record.
await evaluate(`pageButton('Statistics').click()`);
const statRows = `[...document.querySelectorAll('.felt-page:not([hidden]) .felt-hud__statboard tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join('|'))`;
check(await until(`${statRows}.length === 12`, 3000), 'the main menu\'s Statistics page: a table of twelve statistics');
const rowsNow = await evaluate(statRows);
check(/^Games played\|\d+\|[1-9]\d*$/.test(rowsNow[0]) && /^Games won\|\d+\|[1-9]\d*$/.test(rowsNow[1]) && /^Fastest win\|.*\|\d+:\d\d$/.test(rowsNow[2]),
  `each with this game and every game, a time in m:ss (${rowsNow.slice(0, 3).join('; ')})`);
await shot('29-statistics-page');
await evaluate(`pageButton('Done').click()`);
await until(`${openPage} === 'KLONDIKE'`, 3000);
const menuRecord = await evaluate(`[...document.querySelectorAll('.felt-page:not([hidden]) .felt-hud__text')].map((t) => t.textContent).find((t) => t.includes('played'))`);
check(/^[1-9]\d* played · [1-9]\d* won · fastest \d+:\d\d$/.test(menuRecord ?? ''), `the main menu shows the record, from every game kept: "${menuRecord}"`);
await evaluate(`pageButton('Options').click()`);
const segs = `[...document.querySelectorAll('.felt-page:not([hidden]) .felt-hud__choice')].map((c) => c.querySelector('.cap').textContent + ':' + [...c.querySelectorAll('.seg')].map((b) => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join('|')).join(' ')`;
check(await until(`${segs} === 'Draw:One card*|Three cards Hand:Stock on the left*|Stock on the right'`, 3000), `the main menu's Options page: two choices, each as it starts (${await evaluate(segs)})`);
await shot('24-options');
const pickSeg = (text) => evaluate(`[...document.querySelectorAll('.felt-page:not([hidden]) .seg')].find((b) => b.textContent === '${text}').click()`);
await pickSeg('Three cards');
check(await until(`${segs}.startsWith('Draw:One card|Three cards*')`, 2000), 'Three cards, picked');
check(await evaluate(`Object.values(JSON.parse(localStorage.getItem('felt-options:' + __editor.store.project().id) ?? '{}')).includes('3')`), 'and kept on this device');
await evaluate(`pageButton('Done').click()`);
await evaluate(`pageButton('Play').click()`);
const kg = `__editor.viewport().session().game`;
check(await until(`${kg}.table.zone('column-6')?.size === 7 && !${kg}.table.busy && ${openPage} === ''`, 15000), 'Play deals');
const stockXY = await evaluate(`(() => { const z = ${kg}.zones.stock; return { x: z.stack.x, y: z.stack.y }; })()`);
await tapBoard(stockXY.x, stockXY.y);
check(await until(`${kg}.zones.waste.size === 3 && !${kg}.table.busy`, 4000), `a tap on the stock turns three onto the waste (${await evaluate(`${kg}.zones.waste.size`)})`);
await sleep(500);
const fanned = await evaluate(`${kg}.zones.waste.cards.map((c) => Math.round(c.x)).join()`);
check(new Set(fanned.split(',')).size === 3, `fanned, all three readable (${fanned})`);
await evaluate(`__editor.viewport().session().undo()`);
check(await until(`${kg}.zones.waste.size === 0 && !${kg}.table.busy`, 4000), 'one Undo puts all three back');
// The other hand, mid-game: the table turns round, cards and all.
await evaluate(`hudButton('Menu').click()`);
await until(`${openPage} === 'Paused'`, 3000);
await evaluate(`pageButton('Options').click()`);
await until(`${openPage} === 'Paused Options'`, 3000);
await pickSeg('Stock on the right');
const zoneX = (id) => `${kg}.table.zone('${id}').stack.x`;
check(await until(`${zoneX('stock')} === 455 && ${zoneX('foundation-0')} === 245 && ${zoneX('foundation-3')} === 35 && ${kg}.zones.waste.stack.fan === 'left'`, 3000),
  'Stock on the right, mid-game: stock, waste and foundations swap sides at once, the waste fanning left');
check(await evaluate(`${zoneX('column-0')} === 35 && ${zoneX('column-6')} === 455`), 'and the seven columns stay where they are (declared not to mirror)');
await evaluate(`pageButton('Done').click()`);
await evaluate(`pageButton('Resume').click()`);
await until(`${openPage} === '' && !${kg}.table.busy`, 3000);
await sleep(500);
const mirroredDown = await until(`Math.round(${kg}.zones.stock.top.x) === 455 && Math.round(${kg}.table.zone('column-0').top.x) === 35`, 3000);
const stockTop = await evaluate(`Math.round(${kg}.zones.stock.top.x)`);
const col0 = await evaluate(`Math.round(${kg}.table.zone('column-0').top.x)`);
check(mirroredDown, `the cards went with their zones: the stock's at x ${stockTop}, column-0's still at ${col0}`);
await shot('25-right-hand');
await tapBoard(455, stockXY.y);
check(await until(`${kg}.zones.waste.size === 3 && !${kg}.table.busy`, 4000), 'and a tap on the stock, now on the right, still turns three');
// Kept: a new deal is right-handed and draws three, till changed back.
// Pressed straight after the stock, while its cards settle: the press waits for them, not lost.
await evaluate(`hudButton('Menu').click()`);
check(await until(`${openPage} === 'Paused'`, 3000), 'Menu, pressed while the turned cards still settle, opens the pause page once they have');
await evaluate(`pageButton('New Game').click()`);
check(await until(`${kg}.table.zone('column-6')?.size === 7 && !${kg}.table.busy && ${zoneX('stock')} === 455`, 15000), 'a new game keeps them: dealt right-handed');
await evaluate(`localStorage.removeItem('felt-options:' + __editor.store.project().id)`);
// The win: confetti, before the won page.
await evaluate(`(async () => { const g = ${kg}; const order = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
  const suits = ['spades','hearts','diamonds','clubs'];
  for (const [i, suit] of suits.entries()) for (const rank of order) {
    const sprite = g.table.card('pack/' + suit + '-' + rank); if (!sprite.card.faceUp) sprite.setFaceUp(true);
    await g.table.move(sprite, g.zones.foundation[i], { instant: true }); } })()`);
const confetti = `(${kg}.table.board.services.get('felt:particles')?.count ?? 0)`;
check(await until(`${confetti} > 40 && ${openPage} === ''`, 5000), `won: confetti over the table (${await evaluate(confetti)} particles), the won page not open yet`);
await sleep(700);
await shot('26-confetti');
check(await until(`${openPage} === 'Solved!'`, 8000), 'and once onWin has awaited it, the won page');
await clickText('Stop', '.toolbar button');
await until(`!__editor.store.playing()`, 5000);

// --- standalone ---------------------------------------------------------------
console.log('\nplaying on its own page');
const projectId = await evaluate(`__editor.store.project().id`);
await sleep(600);
await send('Page.navigate', { url: `${host}/play/${projectId}` });
await until(`!!document.querySelector('.felt-page')`, 15000);
await evaluate(pageHelpers);
check(await until(`!!pageButton('Play')`, 5000), '/play/:id opens Klondike on its main menu, with no editor');
await evaluate(`pageButton('Play').click()`);
check(await until(`window.__play?.session.game.table.zone('column-6')?.size === 7`, 15000), 'and Play deals');
check(await until(`[...document.querySelectorAll('.felt-hud:not(.felt-page) .felt-hud__stat .cap')].map((c) => c.textContent).join() === 'Moves,Home,Passes'
  && document.querySelector('.felt-hud:not(.felt-page) .felt-hud__stat .val').textContent === '0'`, 5000), 'with its screen: Moves, Home and Passes, live');
await sleep(1500);
await shot('06-play-alone');

// --- from nothing: a new project ----------------------------------------------
console.log('\na new project');
await send('Page.navigate', { url: `${host}/` });
await until(`!!document.querySelector('app-menu-page h1')`);
await sleep(500);
check(await until(`[...document.querySelectorAll('.tile-name')].some((t) => t.textContent.includes('Klondike'))`, 5000), 'the copy is listed under Recent Projects');
await evaluate(`(() => { const i = document.querySelector('#new-name'); i.value = 'Smoke test'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await sleep(200);
await shot('07-project-browser');
await clickText('Create', 'footer button');
check(await until(`location.pathname.startsWith('/edit/') && __editor?.store.project()?.name === 'Smoke test'`, 8000), 'Create opens the new project in the editor');
check(await until(`!!__editor.viewport()?.board`, 5000), 'with its first scene on a board');
await clickText('Pile', 'app-outliner-panel button');
check(await until(`__editor.store.scene().zones.length === 2 && __editor.store.selection()?.id === 'pile'`, 3000), '+ Pile adds a zone, named and selected');
await sleep(800);
await shot('08-blank-project');
await clickText('Play', '.toolbar button');
check(await until(`__editor.viewport().session()?.game.zones.stock.size === 52`, 8000), 'the starter script deals a deck onto the stock');
await sleep(800);
await stockTapAndCheck();
async function stockTapAndCheck() {
  const s = await evaluate(`(() => { const z = __editor.viewport().session().game.zones.stock.stack; return { x: z.x, y: z.y }; })()`);
  await tapBoard(s.x, s.y);
  check(await until(`__editor.viewport().session().game.zones.stock.topCard.faceUp`, 4000), 'its onTap turns the top card over');
}

// The script as a document, and the log under the viewport.
await clickText('Script', '.docs button');
check(await until(`!!document.querySelector('#scene-script')`, 3000), 'the Script tab opens the scene script');
await sleep(300);
await shot('08b-script');
await clickText('Viewport', '.docs button');
await clickText('Output Log', '.statusbar button');
check(await until(`!!document.querySelector('app-output-log .log')`, 3000), 'the status bar opens the Output Log');
await sleep(600);
await shot('08c-output-log');

// Scripts go only along script links: the flow graph shows every way there is.
await clickText('Stop', '.toolbar button');
await sleep(400);
await evaluate(`(() => { const st = __editor.store; st.addPage(); st.setStartPage(''); st.editPage(null);
  st.updateScene({ script: 'function onTap() { showPage(mainMenu); }' }, true); })()`);
const linkPage = await evaluate(`__editor.store.project().pages[0].id`);
await clickText('Play', '.toolbar button');
await until(`!!__editor.viewport().session()?.game`, 5000);
await sleep(600);
await tapBoard(240, 360);
check(await until(`__editor.store.lines().some((l) => l.level === 'error' && l.text.includes('no script link leads there'))`, 3000)
  && await evaluate(`__editor.viewport().session().game.openPages.length === 0`),
  'with no script link, showPage(mainMenu) does nothing - and the log says which link to add');
await clickText('Stop', '.toolbar button');
await sleep(400);
check(await evaluate(`__editor.store.linkFlow('add:' + __editor.store.scene().id, ${JSON.stringify(linkPage)})`), 'a script link from the scene to the page (as dragging "+ script link" makes)');
await clickText('Play', '.toolbar button');
await until(`!!__editor.viewport().session()?.game`, 5000);
await sleep(600);
await tapBoard(240, 360);
check(await until(`__editor.viewport().session().game.openPages[0] === ${JSON.stringify(linkPage)}`, 3000), 'along it, the same showPage opens the page');

// Turns are declared: seats and no first turn, nobody plays - and it says so.
await clickText('Stop', '.toolbar button');
await sleep(300);
await evaluate(`__editor.store.addSeat()`);
check(await until(`!!document.querySelector('app-outliner-panel .error')?.textContent.includes('No first turn')`, 3000), 'a seat and no first turn: the Outliner says so');
await clickText('Play', '.toolbar button');
check(await until(`__editor.store.lines().some((l) => l.text.includes('no first turn: nobody may play'))`, 5000), 'and Play says nobody may play');
await clickText('Stop', '.toolbar button');
await clickText('World Settings', '.drawer.right .tab');
await until(`!!document.querySelector('#w-first-seat')`, 3000);
await evaluate(`(() => { const s = document.querySelector('#w-first-seat'); s.value = __editor.store.scene().seats[0].id; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
check(await until(`__editor.store.scene().firstSeat === __editor.store.scene().seats[0].id && !document.querySelector('app-outliner-panel .error')`, 3000),
  'World Settings › Turns: First Turn chosen, the warning goes');

// --- two players: Crazy Eights --------------------------------------------------
console.log('\nCrazy Eights: seats, a hidden hand, the computer, buttons');
await clickText('Stop', '.toolbar button');
await sleep(600);
await send('Page.navigate', { url: `${host}/` });
await until(`!!document.querySelector('app-menu-page h1')`);
await clickText('Card Games', 'button.cat');
await until(`[...document.querySelectorAll('.tile-name')].some((t) => t.textContent.includes('Crazy Eights'))`, 3000);
await evaluate(`[...document.querySelectorAll('.tile')].find((t) => t.textContent.includes('Crazy Eights')).click()`);
await sleep(200);
check(await clickText('Make a Copy'), 'Crazy Eights can be copied from the templates');
check(await until(`__editor?.store.project()?.name === 'Crazy Eights' && !!__editor.viewport()?.board`, 8000), 'it opens in the editor');
const eSeats = await evaluate(`__editor.store.scene().seats.map((s) => s.id + ':' + s.kind).join(' ')`);
check(eSeats === 'you:human west:ai east:ai', `it has three seats, in turn order (${eSeats})`);
check(await evaluate(`__editor.store.scene().phases.join(',') === 'play,drew'`), 'and two turn phases: play, drew');
await evaluate(`[...document.querySelectorAll('app-outliner-panel [role=option]')].find((r) => r.textContent.includes('West')).click()`);
check(await until(`!!document.querySelector('#d-skind') && document.querySelector('#d-skind').value === 'ai'`, 3000), 'selecting a seat shows it in Details, played by the computer');
await sleep(400);
await shot('11-eights-seat');
await evaluate(`__editor.store.select({ kind: 'zone', id: 'discard' })`);
check(await until(`document.querySelectorAll('.rule-head select').length === 2`, 3000), 'each rule has a presets menu');
await evaluate(`(() => { const s = document.querySelector('#d-owner'); return s; })()`);
check(await evaluate(`__editor.store.scene().decks[0].startsIn === 'stock' && document.querySelector('#d-start').value === ''`), 'the deck starts in the stock, not the discard');
await sleep(300);
await shot('11a-eights-rules');
await evaluate(`[...document.querySelectorAll('app-outliner-panel [role=option]')].find((r) => r.textContent.includes('pack')).click()`);
check(await until(`!!document.querySelector('app-deck-details') && document.querySelector('#k-home').value === 'stock' && document.querySelector('#k-preset').value === 'full'`, 3000),
  'selecting the deck in the Outliner shows it: a full pack, starting in the stock');
await evaluate(`[...document.querySelectorAll('app-deck-details .tog')].find((b) => b.textContent.trim() === '2').click()`);
check(await until(`__editor.store.scene().decks[0].ranks.length === 12`, 2000), 'a rank can be taken out of the deck');
await sleep(300);
await shot('11b-eights-deck');
await evaluate(`__editor.store.undo()`);
check(await until(`__editor.store.scene().decks[0].ranks.length === 13`, 2000), 'and undo puts it back');
// Decks of any kind: jokers, a card doubled, a suit of its own, a card drawn as words.
const deckType = `document.querySelector('app-deck-details .type')?.textContent`;
await clickText('Jokers', 'app-deck-cards button');
check(await until(`${deckType}?.includes('54 cards')`, 2000), 'Jokers adds a red and a black: 54 cards');
await evaluate(`[...document.querySelectorAll('app-deck-cards .face')].find((b) => b.textContent.trim() === 'Q♠').click()`);
await until(`!!document.querySelector('#k-copies')`, 2000);
await evaluate(`document.querySelector('#k-copies').closest('.val').querySelector('button[aria-label="One more"]').click()`);
check(await until(`${deckType}?.includes('55 cards') && __editor.store.scene().decks[0].counts['spades|Q'] === 2`, 2000), 'a card can be doubled: two Q♠');
await clickText('Suit', 'app-deck-cards button');
check(await until(`${deckType}?.includes('68 cards') && [...document.querySelectorAll('app-deck-details .tog.suit')].some((b) => b.textContent.trim() === '★')`, 2000),
  'a suit of its own - stars, ★ - joins the grid: 13 more cards');
await evaluate(`[...document.querySelectorAll('app-deck-cards .face')].find((b) => b.textContent.trim().startsWith('Joker (red)')).click()`);
check(await until(`document.querySelector('#k-kind')?.value === 'joker'`, 2000), "the jokers are drawn as the engine's joker");
check(await evaluate(`!document.querySelector('app-deck-cards .problems')`), 'and the deck has no problems');
await sleep(400);
await shot('11e-eights-deck-cards');
const eightsSize = await evaluate(`__editor.store.scene().decks[0].extras.length`);
for (let k = 0; k < 3; k++) await evaluate(`__editor.store.undo()`);
check(await until(`${deckType}?.includes('52 cards')`, 2000) && eightsSize === 2, 'undo takes them all back: 52 cards');
// The Deck Editor: every card drawn as it plays, chosen by the suit or one by one, changed together.
await clickText('Open Deck Editor', 'app-deck-details button');
check(await until(`document.querySelectorAll('app-deck-editor .card').length === 53 && !!document.querySelector('app-deck-editor .stage canvas')`, 5000),
  'Open Deck Editor shows the deck on a felt board: its back and all 52 cards, each a button');
check(await evaluate(`[...document.querySelectorAll('app-deck-editor .heading')].map((h) => h.textContent.trim().replace(/[^a-z]/gi, '')).join(',') === 'Back,spades,hearts,diamonds,clubs'`),
  'grouped by suit, under headings');
await evaluate(`[...document.querySelectorAll('app-deck-editor .heading')].find((h) => h.textContent.includes('hearts')).click()`);
check(await until(`document.querySelectorAll('app-deck-editor .card.on').length === 13`, 2000), "a suit's heading chooses its 13 cards");
await evaluate(`(() => { const i = document.querySelector('#de-copies'); i.value = '2'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
check(await until(`document.querySelectorAll('app-deck-editor .badge').length === 13 && ${deckType}?.includes('65 cards')`, 2000),
  'and one change sets them all: two of every heart, 65 cards');
await evaluate(`(() => { const s = document.querySelector('#de-kind'); s.value = 'words'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
check(await until(`document.querySelector('#de-title')?.value === '{rank}' && document.querySelectorAll('app-deck-editor .card.on').length === 13`, 2000),
  'drawn as words, each its own {rank} - and still chosen');
await sleep(1500);
await shot('11f-deck-editor');
for (let k = 0; k < 2; k++) await evaluate(`__editor.store.undo()`);
check(await until(`${deckType}?.includes('52 cards') && !Object.keys(__editor.store.scene().decks[0].faces).length`, 2000), 'undo takes both back');

// The Chip Editor: the project's chips on a table to play on - dropped, knocked over, restyled, undone.
await evaluate(`__editor.store.setDoc('chips')`);
check(await until(`!!window.__chipEditor?.board && document.querySelectorAll('app-chip-editor .row').length === 7`, 8000),
  'the Chips tab shows the casino set, seven denominations, and a table of them');
const ce = '__chipEditor';
await clickText('Drop Ten', 'app-chip-editor .play button');
check(await until(`${ce}.bet.count === 10 && !${ce}.motion().busy && ${ce}.bet.chips.every((c) => c.lying && !c.loose)`, 10000),
  'Drop Ten: ten chips land in the bet, one on another, and lie still');
await clickText('Knock Over', 'app-chip-editor .play button');
check(await until(`${ce}.motion().busy`, 2000), 'Knock Over: the tallest stack moves under the physics');
check(await until(`!${ce}.motion().busy && ${ce}.rack.some((s) => s.spilled)`, 15000), 'and comes to rest spilled across the felt');
// Thrown hard, a stack comes apart in the air: off a normal stack each chip lies where it fell, a stack of its own;
// off a sticky one they gather into a stack again where they came down.
await evaluate(`(() => { const s = ${ce}.rack[1]; void ${ce}.pieces.throwChips([...s.chips], s, { x: 1400, y: 900 }); })()`);
check(await until(`${ce}.motion().busy`, 2000) && await until(`!${ce}.motion().busy && !${ce}.pieces.busy && ${ce}.rack[1].empty`, 20000)
  && await evaluate(`${ce}.pieces.stacks.filter((s) => /^stack-/.test(s.id) && s.count === 1).length >= 10`),
  'a normal stack thrown hard scatters: every chip lies where it fell, each a stack of its own');
check(await evaluate(`${ce}.pieces.stacks.flatMap((s) => s.chips).every((c) => c.x >= 0 && c.x <= ${ce}.board.width && c.y >= 0 && c.y <= ${ce}.board.height)`),
  'and none leaves the table: its edge is a rail');
await evaluate(`(() => { const s = document.querySelector('#ce-sticky'); s.value = 'sticky'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await evaluate(`(() => { const s = ${ce}.rack[2]; window.__thrown = [...s.chips]; void ${ce}.pieces.throwChips([...s.chips], s, { x: -1200, y: 900 }); })()`);
// Together again in one stack - a new one, or one already where they came down.
check(await until(`${ce}.motion().busy`, 2000) && await until(`!${ce}.motion().busy && !${ce}.pieces.busy && ${ce}.rack[2].empty && window.__thrown.every((c) => c.lying)`, 25000)
  && await evaluate(`(() => { const t = window.__thrown; const s = t[0].stack; return !!s && t.every((c) => c.stack === s && !c.loose && c.lying); })()`),
  'a sticky stack thrown hard scatters, then gathers into a stack again where it came down');
await evaluate(`(() => { const s = document.querySelector('#ce-sticky'); s.value = 'normal'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await evaluate(`(() => { const s = document.querySelector('#ce-view'); s.value = '30'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
check(await until(`__editor.store.project().chips.view === 30 && ${ce}.board.services.get('chip-view').elevation === 30`, 2000),
  'the view angle is the project\'s, and the table is seen at it at once');
await evaluate(`(() => { const s = document.querySelector('#ce-preset'); s.value = 'neon'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
check(await until(`document.querySelectorAll('app-chip-editor .row').length === 4 && ${ce}.rack.length === 4`, 4000),
  'a preset set replaces the denominations, and the table is rebuilt with them');
await sleep(800);
await shot('11g-chip-editor');
for (let k = 0; k < 2; k++) await evaluate(`__editor.store.undo()`);
check(await until(`__editor.store.project().chips.denominations.length === 7 && __editor.store.project().chips.view === 50`, 3000), 'undo takes both back');
await evaluate(`__editor.store.setDoc('viewport')`);

// The Animation Editor: canned clips keyed on a timeline, posed on the project's own chips and played as a game plays them.
await evaluate(`__editor.store.setDoc('animations')`);
check(await until(`!!window.__animEditor?.board && !!document.querySelector('app-animation-editor .stage canvas')`, 8000),
  'the Animations tab shows a stage of the project\'s chips');
const ae = '__animEditor.editor';
const preset = (v) => evaluate(`(() => { const s = document.querySelector('#ae-preset'); s.value = '${v}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
for (const p of ['flip', 'edgeSpin', 'cascade']) await preset(p);
check(await until(`__editor.store.project().animations.map((c) => c.name).join() === 'flip,edgeSpin,cascade'
  && document.querySelectorAll('app-animation-editor .library .row').length === 3`, 3000), 'presets become clips of the project, listed by what they are for');
check(await until(`document.querySelectorAll('app-animation-editor .line.track').length === 8 && document.querySelectorAll('app-animation-editor .line.part').length === 4`, 3000),
  'the cascade on the timeline: four parts, a lift and a spin track each');
await evaluate(`${ae}.seek(200)`);
check(await until(`(() => { const t = __animEditor.targets; return [0, 1, 2].every((i) => t[i].shown.z - t[i].z >= t[i + 1].shown.z - t[i + 1].z) && t[3].shown.z - t[3].z > 0 && t[0].shown.z - t[0].z > 5 && t[5].shown.z === t[5].z; })()`, 2000),
  'scrubbed, the cascade lifts its four chips - each at least as high as the one under it - and the chips it does not move stay');
await clickText('flip', 'app-animation-editor .library .row');
await until(`${ae}.clip().name === 'flip'`, 2000);
await evaluate(`${ae}.pickTrack(${ae}.clip().tracks.findIndex((t) => t.channel === 'z'))`);
await evaluate(`${ae}.seek(450)`);
await until(`[...document.querySelectorAll('app-animation-editor .inspector button')].some((b) => b.textContent.includes('Key at 450'))`, 2000);
await clickText('Key at', 'app-animation-editor .inspector button');
check(await until(`${ae}.clip().tracks.find((t) => t.channel === 'z').keys.some((k) => k.at === 450) && !!document.querySelector('app-animation-editor .key.on')`, 2000),
  'Key at the playhead puts a key on the picked track, picked');
await until(`!!document.querySelector('#ae-kval')`, 2000);
await evaluate(`(() => { const i = document.querySelector('#ae-kval'); i.value = '0'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
check(await until(`${ae}.clip().tracks.find((t) => t.channel === 'z').keys.find((k) => k.at === 450).value === 0`, 2000), 'and the key\'s value is set from the inspector');
await evaluate(`${ae}.seek(0)`);
await clickText('Play in Game', 'app-animation-editor button');
check(await until(`__animEditor.targets[0].shown.tilt !== 0`, 3000), 'Play in Game runs it through the animator');
check(await until(`__animEditor.targets[0].shown.tilt === 0 && __animEditor.targets[0].shown.z === __animEditor.targets[0].z`, 5000), 'and leaves the chip exactly where it was');
await clickText('Idle', 'app-animation-editor button');
check(await until(`${ae}.idling() && __animEditor.targets.some((t) => t.shown.z !== t.z)`, 8000), 'Idle plays the chips\' clips at random, as a waiting player would');
await shot('11h-animation-editor');
await clickText('Stop Idle', 'app-animation-editor button');
for (let k = 0; k < 5; k++) await evaluate(`__editor.store.undo()`);
check(await until(`__editor.store.project().animations.length === 0`, 3000), 'undo takes the clips back');
// Chips are solid: a clip with one chip through another is flagged where it happens, and stops the export.
await evaluate(`__editor.store.editAnimations((cs) => cs.push({ id: 'an-through', name: 'through', subject: 'chips', duration: 600, parts: 2,
  tracks: [{ part: 1, channel: 'z', keys: [{ at: 0, value: 0, ease: 'Linear' }, { at: 300, value: 20, ease: 'Linear' }, { at: 600, value: 0, ease: 'Linear' }] }] }))`);
check(await until(`${ae}.clip()?.name === 'through' || (${ae}.choose('an-through'), false)`, 3000)
  && await until(`${ae}.clashes().length > 0 && !!document.querySelector('app-animation-editor .library .bad') && !!document.querySelector('app-animation-editor .ruler .clash')`, 3000),
  'a chip lifted through the one on it is flagged: in the list, and in red on the timeline');
await evaluate(`${ae}.seek(${ae}.clashes()[0].from)`);
check(await until(`/parts 1 and 2/.test(document.querySelector('app-animation-editor .clash-now')?.textContent ?? '')`, 2000), 'and on the stage, at the playhead');
await evaluate(`__editor.store.undo()`);
check(await until(`__editor.store.project().animations.length === 0`, 3000), 'undo takes it back');
await evaluate(`__editor.store.setDoc('viewport')`);

// Object scripts: the computer's brain is its seat's own script.
await evaluate(`__editor.store.select({ kind: 'seat', id: 'west' })`);
check(await until(`[...document.querySelectorAll('app-object-script .hook-name.on')].map((h) => h.textContent.trim()).join(' ') === 'onTurn aiTurn'`, 3000),
  'a computer seat\'s Details lists its script\'s hooks: onTurn, aiTurn - not the scene\'s onTurnEnd or onPhase');
await clickText('Open Script', 'app-object-script button');
check(await until(`document.querySelector('#object-script')?.value.includes('async function aiTurn()')`, 3000), 'Open Script shows its own script as a document tab');
check(await evaluate(`[...document.querySelectorAll('.docs .tab')].some((t) => t.textContent.includes('west'))`), 'in a tab named for it');
await sleep(300);
await shot('11c-eights-seat-script');
// A hook added from Details: the title label learns to answer a tap.
const titleId = await evaluate(`__editor.store.scene().labels.find((l) => l.text === 'CRAZY EIGHTS').id`);
await evaluate(`__editor.store.select({ kind: 'label', id: ${JSON.stringify(titleId)} })`);
await until(`!!document.querySelector('app-object-script')`, 3000);
await evaluate(`document.querySelector('app-object-script button[aria-label="Add onTap"]').click()`);
check(await until(`document.querySelector('#object-script')?.value.includes('function onTap()') && __editor.store.label().script.includes('function onTap()')`, 3000),
  '"Add onTap" writes the hook into the label\'s script and opens it');
// A mistake in it is pinned on it.
await evaluate(`(() => { const t = document.querySelector('#object-script'); t.value = 'function onTap() {\\n  self.text = (;\\n}'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
check(await until(`document.querySelector('app-script-panel .bad-line')?.textContent.includes('script, line 2')`, 3000), 'a syntax error is reported against the label\'s script, line 2');
check(await evaluate(`[...document.querySelectorAll('.docs .tab')].some((t) => t.classList.contains('active') && !!t.querySelector('.dot'))`), 'and its tab is marked');
await sleep(200);
await shot('11d-object-script-error');
await evaluate(`(() => { const t = document.querySelector('#object-script'); t.value = "function onTap() {\\n  self.text = 'Tapped!';\\n}\\n"; t.dispatchEvent(new Event('input', { bubbles: true })); t.dispatchEvent(new Event('change', { bubbles: true })); })()`);
check(await until(`__editor.store.compiled()?.ok`, 3000), 'fixed, everything compiles again');
await clickText('Viewport', '.docs button');

await clickText('Play', '.toolbar button');
const eg = `__editor.viewport().session().game`;
check(await until(`${eg}.zones.mine.size === 7 && ${eg}.zones.westHand.size === 7 && ${eg}.zones.eastHand.size === 7 && ${eg}.zones.discard.size === 1`, 15000), 'seven cards each, one turned up');
check(await until(`${eg}.turn?.id === 'you'`, 3000), 'and it is your turn');
await sleep(800);
const shown = await evaluate(`(() => { const g = ${eg}; const theirs = [...g.zones.westHand.cards, ...g.zones.eastHand.cards]; return { theirs: theirs.filter((c) => c.shownFace).length,
  theirsUp: theirs.filter((c) => c.card.faceUp).length, mine: g.zones.mine.cards.filter((c) => c.shownFace).length }; })()`);
check(shown.theirs === 0 && shown.theirsUp === 14 && shown.mine === 7, `the computers' hands show you their backs; yours shows faces (${JSON.stringify(shown)})`);
await shot('12-eights-deal');

// Where a card may go is the rules' say, and seen: held, only the zones that would take it are lit - never a
// computer's hand, never the stock - and let go on a computer's hand, it comes back to yours.
const heldCard = await evaluate(`(() => { const g = ${eg}; const c = g.zones.mine.cards.find((s) => g.zones.discard.accepts([s.card], g.zones.mine)) ?? g.zones.mine.cards[0];
  return { x: c.x, y: c.y - 20, id: c.card.id, playable: g.zones.discard.accepts([c.card], g.zones.mine) }; })()`);
{
  const a = await onPage(heldCard.x, heldCard.y);
  await mouse('mouseMoved', a.x, a.y);
  await mouse('mousePressed', a.x, a.y);
  for (let i = 1; i <= 8; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y - i * 10, button: 'left', buttons: 1 }); await sleep(16); }
  await sleep(200);
  const lit = await evaluate(`${eg}.table.board.services.get('highlights').list('table-drag-targets').map((h) => h.target.id).sort().join(',')`);
  check(lit === (heldCard.playable ? 'discard' : ''), `holding ${heldCard.id}, only where it may go is lit: ${lit || 'nowhere'} (it ${heldCard.playable ? 'can' : 'cannot'} go on the discard)`);
  for (let i = 7; i >= 0; i--) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y - i * 10, button: 'left', buttons: 1 }); await sleep(16); }
  await mouse('mouseReleased', a.x, a.y);
  check(await until(`${eg}.table.board.services.get('highlights').list('table-drag-targets').length === 0 && ${eg}.zones.mine.size === 7 && !${eg}.table.moving.size`, 3000),
    'let go where it was: back in your hand, and nothing lit');
}
for (const [hand, at] of [['westHand', { x: 60, y: 330 }], ['eastHand', { x: 420, y: 330 }], ['stock', { x: 180, y: 330 }]]) {
  const c = await evaluate(`(() => { const s = ${eg}.zones.mine.cards[2]; return { x: s.x, y: s.y - 20, id: s.card.id }; })()`);
  const sizes = await evaluate(`({ there: ${eg}.zones.${hand}.size })`);
  await dragBoard({ x: c.x, y: c.y }, at);
  check(await until(`${eg}.zones.mine.cards.some((s) => s.card.id === ${JSON.stringify(c.id)}) && ${eg}.zones.${hand}.size === ${sizes.there} && !${eg}.table.moving.size && !${eg}.table.busy`, 4000)
    && await evaluate(`${eg}.turn?.id === 'you'`), `a card dropped on ${hand === 'stock' ? 'the stock' : `${hand === 'westHand' ? "West" : "East"}'s hand`} is refused: back in yours, still your turn`);
}
// The route map: Routes on, an arrow from each zone to each one its cards could go to now - here only from your
// hand to the discard, and only your playable cards on it. Off, gone.
{
  const rm = `${eg}.table.board.services.get('routeMap')`;
  await clickText('Routes', '.overlay-bar button');
  check(await until(`${rm}?.shown === ${eg}.table`, 2000), 'Routes on: the route map shows the game in play');
  const want = await evaluate(`(() => { const g = ${eg}; return g.zones.mine.cards.filter((s) => g.zones.discard.accepts([s.card], g.zones.mine)).map((s) => s.card.id).join(','); })()`);
  const got = await evaluate(`${rm}.routes.map((r) => r.from.id + '>' + r.to.id + ':' + r.cards.map((c) => c.id).join(',')).join(' | ')`);
  check(got === (want ? `mine>discard:${want}` : ''), `every route is your hand to the discard, with just your playable cards - none to West, East or the stock: ${got || 'none'}`);
  await shot('12b-eights-routes');
  await clickText('Routes', '.overlay-bar button');
  check(await until(`!${rm}.shown && ${rm}.routes.length === 0`, 2000), 'Routes off: the arrows are gone');
}

// Your turn: a card you can play onto the discard, or Draw. The computer's
// whole turn can be over between two looks, so it is counted by its undo
// step (labelled "west's turn", "east's turn"), not caught in the act.
const aiStep = `((s) => s.label === "west's turn" || s.label === "east's turn")`;
const aiTurns = `${eg}.history.steps.slice(0, ${eg}.history.index + 1).filter(${aiStep}).length`;
const theirSize = `(${eg}.zones.westHand.size + ${eg}.zones.eastHand.size)`;
const before = await evaluate(`(() => { const g = ${eg}; return { mine: g.zones.mine.size, discard: g.zones.discard.size, stock: g.zones.stock.size }; })()`);
const play = await evaluate(`(() => { const g = ${eg}; const top = g.zones.discard.topCard;
  const c = g.zones.mine.cards.find((s) => s.card.rank !== '8' && (s.card.suit === top.suit || s.card.rank === top.rank));
  return c ? { x: c.x, y: c.y, id: c.card.id, to: { x: g.zones.discard.stack.x, y: g.zones.discard.stack.y } } : null; })()`);
if (play) {
  await dragBoard({ x: play.x, y: play.y - 20 }, play.to);
  check(await until(`${eg}.zones.discard.cards.some((c) => c.card.id === ${JSON.stringify(play.id)})`, 5000), `you play ${play.id} onto the discard (the discard's onEnter passes the turn)`);
} else {
  await tapBoard(240, 525);
  check(await until(`${eg}.zones.mine.size === ${before.mine + 1}`, 5000), 'nothing to play: Draw (a felt button, its own onPress) draws you a card');
  // A playable draw leaves the turn with you, the button now Pass: decided by the game's state, not the clock.
  await until(`${eg}.turn?.ai || (${eg}.order.phase === 'drew' && ${eg}.turn?.id === 'you' && !${eg}.history.busy && !${eg}.table.busy)`, 6000);
  await sleep(300);
  if (await evaluate(`${eg}.order.phase === 'drew' && ${eg}.turn?.id === 'you'`)) await tapBoard(240, 525);
}
check(await until(`${aiTurns} >= 1 && ${eg}.turn?.id === 'you' && !${eg}.thinking && !${eg}.table.busy`, 20000), 'the computers take their turns (each seat\'s aiTurn) and it comes back to you');
const after = await evaluate(`(() => { const g = ${eg}; return { theirs: g.zones.westHand.size + g.zones.eastHand.size, discard: g.zones.discard.size, stock: g.zones.stock.size }; })()`);
check(after.theirs !== 14 || after.discard > before.discard + (play ? 1 : 0), `the computers played or drew (${JSON.stringify(after)})`);
await sleep(600);
await shot('13-eights-turns');
const eightsHistory = `JSON.stringify({ turn: ${eg}.turn?.id, theirs: ${theirSize}, mine: ${eg}.zones.mine.size, discard: ${eg}.zones.discard.size,
  index: ${eg}.history.index, steps: ${eg}.history.steps.map((s) => (s.label ?? '-') + ':' + s.game?.turns?.index + ':' + s.moves.map((m) => m.from + '>' + m.to).join(',')) })`;
await evaluate(`__editor.viewport().session().undo()`);
const backPast = await until(`${eg}.turn?.id === 'you' && ${theirSize} === 14 && ${aiTurns} === 0 && ${eg}.order.round === 1`, 6000);
if (!backPast) console.log('    after undo: ', await evaluate(eightsHistory));
check(backPast, 'Undo goes back past the computers\' turns to yours - round 1 again');
// A new deal, for the Draw button from a turn's start.
await evaluate(`__editor.viewport().session().newGame()`);
await until(`${eg}.zones.mine.size === 7 && ${eg}.zones.westHand.size === 7 && ${eg}.zones.eastHand.size === 7 && ${eg}.zones.discard.size === 1 && ${eg}.turn?.id === 'you' && !${eg}.table.busy`, 15000);
// The Draw button, every time: its own onPress draws; a card you cannot play passes the turn, one you can makes it Pass.
await sleep(400);
const mineNow = await evaluate(`${eg}.zones.mine.size`);
await tapBoard(240, 525);
check(await until(`${eg}.zones.mine.size === ${mineNow + 1}`, 5000), 'Draw (a felt button with its own onPress) draws you a card');
// Settled: either the draw could not be played (the computer's turn now), or it could - you have drawn, it is
// still your turn, and the button is Pass. Decided by the game's own state, not the clock.
await until(`${eg}.turn?.ai || (${eg}.order.phase === 'drew' && ${eg}.turn?.id === 'you' && !${eg}.history.busy && !${eg}.table.busy)`, 6000);
await sleep(300);
if (await evaluate(`${eg}.order.phase === 'drew' && ${eg}.turn?.id === 'you'`)) {
  check(await evaluate(`${eg}.order.phaseIndex === 1 && ${eg}.record.events.some((e) => e.type === 'phase' && e.phase === 'drew' && e.seat === 'you')`),
    'a playable draw moves your turn on to its drew phase (onPhase makes Draw a Pass)');
  await tapBoard(240, 525);
}
check(await until(`${aiTurns} >= 1 && ${eg}.turn?.id === 'you' && !${eg}.thinking && !${eg}.history.busy && !${eg}.table.busy`, 20000), 'and the turn goes round the computers and back');
const theirsBeforeAi = await evaluate(`(() => { const st = ${eg}.history.steps[${eg}.history.steps.findIndex(${aiStep}) - 1]?.table.zones; return st ? st.westHand.length + st.eastHand.length : -1; })()`);
// Undo on the Draw path: the computer's turn goes, and the Draw (and any Pass) were whole steps of their own.
await evaluate(`__editor.viewport().session().undo()`);
const drawUndone = await until(`${eg}.turn?.id === 'you' && ${aiTurns} === 0 && ${theirSize} === ${theirsBeforeAi} && !${eg}.table.busy`, 6000);
if (!drawUndone) console.log('    after undo: ', await evaluate(eightsHistory));
check(drawUndone, `after a Draw, Undo goes back past the computers' turns to yours: their hands ${theirsBeforeAi} again`);

// A queen skips the next player; an ace turns the order round. One of each is put in your hand, of the suit to follow.
const ce_special = async (rank) => {
  await until(`${eg}.turn?.id === 'you' && !${eg}.thinking && !${eg}.table.busy && !${eg}.history.busy && !${eg}.state.choosing`, 20000);
  const got = await evaluate(`(async () => { const g = ${eg};
    // Wherever one is - the deal may have put every one in your hand already, or under the discard's top.
    const c = [...g.zones.mine.cards, ...g.zones.stock.cards, ...g.zones.westHand.cards, ...g.zones.eastHand.cards, ...g.zones.discard.cards.slice(0, -1)].find((x) => x.card.rank === ${JSON.stringify(rank)});
    await g.table.move([c], g.zones.mine, { instant: true });
    g.state.suit = c.card.suit;
    return { id: c.card.id, mark: g.record.events.length, direction: g.order.direction, round: g.order.round }; })()`);
  await sleep(500);
  const at = await evaluate(`(() => { const g = ${eg}; const c = g.zones.mine.cards.find((x) => x.card.id === ${JSON.stringify(got.id)});
    return { x: c.x, y: c.y - 20, to: { x: g.zones.discard.stack.x, y: g.zones.discard.stack.y } }; })()`);
  await dragBoard({ x: at.x, y: at.y }, at.to);
  await until(`${eg}.zones.discard.topCard?.id === ${JSON.stringify(got.id)} && ${eg}.record.events.slice(${got.mark}).some((e) => e.type === 'turn')`, 6000);
  const ev = await evaluate(`${eg}.record.events.slice(${got.mark}).filter((e) => e.type === 'turn' || e.type === 'record').map((e) => e.type === 'turn' ? 'turn:' + e.seat : e.name + ':' + (e.seat ?? e.direction))`);
  return { ...got, ev, hud: await evaluate(`[...document.querySelectorAll('.felt-hud__text')].map((t) => t.textContent).find((t) => /[↻↺]/.test(t)) ?? ''`) };
};
const ce_q = await ce_special('Q');
const ce_qSkipped = ce_q.direction === 1 ? 'west' : 'east';
const ce_qNext = ce_q.direction === 1 ? 'east' : 'west';
check(ce_q.ev[0] === `skip:${ce_qSkipped}` && ce_q.ev[1] === `turn:${ce_qNext}`, `a queen skips the next player: ${ce_qSkipped} skipped, ${ce_qNext}'s turn (${ce_q.ev.slice(0, 3).join(' → ')})`);
const ce_ace = await ce_special('A');
const ce_aDir = -ce_ace.direction;
const ce_aNext = ce_aDir === 1 ? 'west' : 'east';
check(ce_ace.ev[0] === `reverse:${ce_aDir}` && ce_ace.ev[1] === `turn:${ce_aNext}`, `an ace reverses: the other way round, ${ce_aNext}'s turn next (${ce_ace.ev.slice(0, 3).join(' → ')})`);
check(ce_ace.hud.startsWith(ce_aDir === 1 ? '↻' : '↺'), `the screen shows the direction of play (${ce_ace.hud})`);
check(await until(`${eg}.turn?.id === 'you' && !${eg}.thinking`, 20000) && await evaluate(`${eg}.order.round > 1 && [...document.querySelectorAll('.felt-hud__stat')].some((w) => /Round/.test(w.textContent) && +w.querySelector('.val').textContent === ${eg}.order.round)`),
  `round after round: the screen counts them (${await evaluate(`${eg}.order.round`)})`);
await sleep(400);
await shot('13a-eights-reverse');
await sleep(500);
await tapBoard(240, 232);
await sleep(400);
await shot('13b-label-tapped');
check(await evaluate(`__editor.store.lines().every((l) => l.level !== 'error')`), 'no script errors in the Output Log while playing');
await clickText('Stop', '.toolbar button');

// --- decks: two backs in one shoe, spawned fresh ---------------------------------
console.log('\nGo Fish: turns, a computer that asks back, books, a whole game');
await send('Page.navigate', { url: `${host}/` });
await until(`!!document.querySelector('app-menu-page h1')`);
await clickText('Card Games', 'button.cat');
await until(`[...document.querySelectorAll('.tile-name')].some((t) => t.textContent.includes('Go Fish'))`, 3000);
await evaluate(`[...document.querySelectorAll('.tile')].find((t) => t.textContent.includes('Go Fish')).click()`);
await sleep(200);
check(await clickText('Make a Copy'), 'Go Fish can be copied from the templates');
check(await until(`__editor?.store.project()?.name === 'Go Fish' && !!__editor.viewport()?.board`, 8000), 'it opens in the editor');
await evaluate(pageHelpers);
check(await clickText('Play', '.toolbar button'), 'Play deals it');
const fg = `__editor.viewport().session().game`;
// Where on a card a person would touch it: a point the board says is that card, not the one overlapping it.
const touchOf = (which) => evaluate(`(() => { const g = __editor.viewport().session().game; const c = ${which}; if (!c) return null;
  for (const dx of [-8, -14, -4, 0, -20, 6, 12]) for (const dy of [0, -12, 12]) { if (g.table.board.pick(c.x + dx, c.y + dy) === c) return { x: c.x + dx, y: c.y + dy }; }
  return { x: c.x - 8, y: c.y }; })()`);

check(await until(`${fg}.zones.pond.size === 38 && !${fg}.table.busy`, 15000), 'seven each from the pond: 38 left');
// Every frame, whatever the computer's hand holds - a card on its way in too - must face you its back.
await evaluate(`(() => { window.__peeks = []; const g = () => __editor.viewport()?.session()?.game; const look = () => { const game = g();
  if (game) for (const c of game.zones.theirs.cards) if (c.facingSide === 'face' && !window.__peeks.includes(c.card.id)) window.__peeks.push(c.card.id);
  window.__peekLoop = requestAnimationFrame(look); }; look(); })()`);
await until(`!${fg}.table.busy && ${fg}.turn?.id === 'you'`, 8000);
const gf_handShown = await evaluate(`({ order: ${fg}.zones.mine.cards.map((c) => c.card.rank).join(' ') })`);
const gf_ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const gf_sorted = gf_handShown.order.split(' ').every((r, i, all) => i === 0 || gf_ranks.indexOf(all[i - 1]) <= gf_ranks.indexOf(r));
check(gf_sorted, `your hand is kept in order: ${gf_handShown.order}`);
// However long a hand gets, every card is on the table: dealt thirteen, the arc stays inside it.
const onTable = `${fg}.zones.mine.places(13).concat(${fg}.zones.theirs.places(13)).every((p) => p.y > 30 && p.y < 690 && p.x > 25 && p.x < 455)`;
check(await evaluate(onTable), "a hand of thirteen still fits on the table, every card in reach");
check(await evaluate(`${fg}.turn?.id === 'you'`), 'and it is your turn first');
await shot('30-go-fish');
// Ask: tap your first card. Either the computer hands over (and it is still yours), or you go fish.
const gf_before = await evaluate(`({ mine: ${fg}.zones.mine.size, pond: ${fg}.zones.pond.size, rank: ${fg}.zones.mine.cards[0].card.rank, theirs: ${fg}.zones.theirs.cards.filter((c) => c.card.rank === ${fg}.zones.mine.cards[0].card.rank).length })`);
const gf_firstAt = await touchOf(`g.zones.mine.cards[0]`);
await tapBoard(gf_firstAt.x, gf_firstAt.y);
check(await until(`${fg}.record.events.some((e) => e.type === 'record' && e.name === 'ask' && e.seat === 'you')`, 5000), `tapping a card asks for its rank (${gf_before.rank}s; the computer has ${gf_before.theirs})`);
const gf_asked = await evaluate(`${fg}.record.events.find((e) => e.type === 'record' && e.name === 'ask' && e.seat === 'you')`);
check(gf_asked.rank === gf_before.rank && gf_asked.got === gf_before.theirs, `the computer hands over exactly what it has of that rank: ${gf_asked.got}`);
// Play it out: whenever it is your turn, ask for your first card's rank - until every book is made.
let gf_t0 = Date.now();
let gf_asks = 0;
let gf_owedSeen = false;
let gf_missBack = false;
let gf_given = 0;
const gf_owedChecks = [];
// Played to the end - and again (up to three games) if the computer never asked for a rank you held: the deal decides that.
for (let gf_game = 0; gf_game < 3; gf_game++) {
  if (gf_game) {
    await evaluate(`__editor.viewport().session().newGame()`);
    await until(`${fg}.zones.pond.size === 38 && !${fg}.table.busy && ${fg}.turn?.id === 'you'`, 15000);
    gf_t0 = Date.now();
  }
  while (Date.now() - gf_t0 < 240000) {
    const gf_state = await evaluate(`({ over: ${fg}.won || ${fg}.lost, mine: ${fg}.turn?.id === 'you' && !${fg}.table.busy && !${fg}.thinking && !${fg}.history.busy, n: ${fg}.zones.mine.size,
      owed: ${fg}.state.owed ?? null })`);
    if (gf_state.over) break;
    if (gf_state.mine && gf_state.owed) {
      // Asked for a rank you hold: hand them over yourself, one at a time, onto the computer's hand.
      if (!gf_owedSeen) {
        gf_owedSeen = true;
        const asksBefore = await evaluate(`${fg}.record.events.filter((e) => e.type === 'record' && e.name === 'ask').length`);
        const theirsBefore = await evaluate(`${fg}.zones.theirs.size`);
        const tapAt = await touchOf(`g.zones.mine.cards[0]`);
        await tapBoard(tapAt.x, tapAt.y);
        await sleep(700);
        gf_owedChecks.push(await evaluate(`${fg}.record.events.filter((e) => e.type === 'record' && e.name === 'ask').length`) === asksBefore
          && await evaluate(`${fg}.zones.theirs.size`) === theirsBefore);
        // A card of another rank, dragged across, goes back.
        const wrong = await touchOf(`g.zones.mine.cards.find((x) => x.card.rank !== g.state.owed)`);
        if (wrong) {
          await dragBoard(wrong, { x: 240, y: 110 });
          await sleep(900);
          gf_owedChecks.push(await evaluate(`${fg}.zones.theirs.size`) === theirsBefore);
        }
        // A flick that misses - down the table, away from the computer - comes back to your hand, to be flicked again.
        const missAt = await touchOf(`g.zones.mine.cards.find((x) => x.card.rank === g.state.owed)`);
        const missId = await evaluate(`${fg}.zones.mine.cards.find((x) => x.card.rank === ${fg}.state.owed).card.id`);
        await flickBoard(missAt, { x: 0, y: 80 });
        gf_missBack = await until(`${fg}.table.moving.size === 0 && !${fg}.table.busy && ${fg}.zones.mine.cards.some((c) => c.card.id === '${missId}')
          && ${fg}.zones.theirs.size === ${await evaluate(`${fg}.zones.theirs.size`)}`, 5000);
      }
      const give = await touchOf(`g.zones.mine.cards.find((x) => x.card.rank === g.state.owed)`);
      if (give) {
        // Flicked up - a short throw at the one place it may go - it flies there.
        await flickBoard(give, { x: 0, y: -90 });
        gf_given++;
      }
      await sleep(900);
      continue;
    }
    if (gf_state.mine && gf_state.n) {
      const gf_at = await touchOf(`g.zones.mine.cards[0]`);
      await tapBoard(gf_at.x, gf_at.y);
      gf_asks++;
      await sleep(900);
    } else await sleep(400);
  }
  if (gf_owedSeen) break;
}
const gf_end = await evaluate(`({ won: ${fg}.won, lost: ${fg}.lost, mine: ${fg}.zones.myBooks.size / 4, theirs: ${fg}.zones.theirBooks.size / 4, turns: ${fg}.record.events.filter((e) => e.type === 'turn').length,
  aiAsks: ${fg}.record.events.filter((e) => e.type === 'record' && e.name === 'ask' && e.seat === 'computer').length })`);
check(gf_end.won !== gf_end.lost && gf_end.mine + gf_end.theirs === 13, `a whole game, played to the end: ${gf_end.mine} books to ${gf_end.theirs}, ${gf_end.won ? 'won' : 'lost'} (${gf_end.turns} turns, the computer asked ${gf_end.aiAsks} times, you ${gf_asks})`);
check(gf_end.aiAsks > 0 && gf_end.turns > 2, 'the turns went round: the computer took its turns, asking back');
const gf_gave = await evaluate(`${fg}.record.events.filter((e) => e.type === 'record' && e.name === 'ask' && e.seat === 'computer').reduce((n, e) => n + e.got, 0)`);
const gf_flicked = await evaluate(`${fg}.record.events.filter((e) => e.type === 'move' && e.from === 'mine' && e.to === 'theirs' && (e.by === 'drag' || e.by === 'flick')).reduce((n, e) => n + e.count, 0)`);
const gf_byFlick = await evaluate(`${fg}.record.events.filter((e) => e.type === 'move' && e.from === 'mine' && e.to === 'theirs' && e.by === 'flick').reduce((n, e) => n + e.count, 0)`);
check(gf_owedSeen && gf_gave > 0 && gf_flicked === gf_gave, `asked for cards you hold, you hand them over yourself: all ${gf_gave} given by hand, none taken (${gf_flicked} handed over)`);
check(gf_missBack, 'a flick that misses comes back to your hand - no soft lock - and the next flick up hands it over');
check(gf_byFlick === gf_gave, `each with a short flick up: it flew the rest of the way to the computer's hand (${gf_byFlick} of ${gf_gave})`);
check(gf_owedChecks.length > 0 && gf_owedChecks.every(Boolean), 'while you owe them, a tap asks nothing, and a card of another rank dragged over goes back');
const gf_peeks = await evaluate(`(() => { cancelAnimationFrame(window.__peekLoop); return window.__peeks; })()`);
check(gf_peeks.length === 0, `no card in the computer's hand ever showed you its face, flying in or not (${gf_peeks.length} did${gf_peeks.length ? ': ' + gf_peeks.slice(0, 4).join(', ') : ''})`);
check(gf_end.won ? gf_end.mine > gf_end.theirs : gf_end.theirs > gf_end.mine, 'whoever has more books wins - and a loss is lost(), not a win');
check(await evaluate(`${fg}.record.events.some((e) => e.type === (${gf_end.won} ? 'won' : 'lost')) && ${fg}.record.result === (${gf_end.won} ? 'won' : 'lost')`), 'the record says how it ended');
const booksLaid = await evaluate(`(() => { const z = ${fg}.zones.theirBooks.size ? ${fg}.zones.theirBooks : ${fg}.zones.myBooks; const p = z.places(z.size).map((q) => Math.round(q.x));
  return { squared: p.every((x, i) => i % 4 === 0 || x === p[i - 1]), apart: p.every((x, i) => i % 4 !== 0 || i === 0 || x > p[i - 1]) }; })()`);
check(booksLaid.squared && booksLaid.apart, 'books are laid as books: each four squared, a gap between books');
check(await until(`[...document.querySelectorAll('.felt-hud__text')].some((t) => t.textContent === 'Game over')`, 3000), 'and the screen says the game is over');
await sleep(1500);
await shot('31-go-fish-end');
// (A win's banner comes once onWin's confetti has flown.)
check(await until(`!!document.querySelector('app-scene-viewport .banner')?.textContent.match(/books to/)`, 8000), `the banner says it: "${await evaluate(`document.querySelector('app-scene-viewport .banner')?.textContent.trim()`)}"`);
check(await evaluate(`__editor.store.lines().every((l) => l.level !== 'error')`), `no script errors (${await evaluate(`__editor.store.lines().filter((l) => l.level === 'error').map((l) => l.text).join(' | ').slice(0, 200)`)})`);
await clickText('Stop', '.toolbar button');

// --- turn hooks: the engine's Turns, as a script hears it -----------------------
console.log('\nTurns: onTurnEnd, onRound, onPhase, and the turns API');
await evaluate(`(() => { const st = __editor.store; const sc = st.scene();
  st.updateScene({ phases: ['ask', 'answer'], script: sc.script + \`
globalThis.__turnsApi = turns;
async function onTurnEnd(seat) {
  record('ended', { seat: seat.id, still: whoseTurn() === seat ? 1 : 0, phase: turns.phase });
  await wait(120);
  record('endDone', { seat: seat.id });
}
function onRound(round) { record('roundHeard', { round, whose: whoseTurn().id }); }
function onPhase(phase, seat) { record('phaseHeard', { phase, seat: seat.id }); }
\` }, true); })()`);
check(await until(`__editor.store.compiled()?.ok`, 3000), 'a scene with phases and the new hooks compiles');
await clickText('Play', '.toolbar button');
check(await until(`${fg}?.turn?.id === 'you' && !${fg}.thinking && !${fg}.table.busy && ${fg}.zones.pond.size === 38`, 15000), 'dealt: your turn');
const tp = await evaluate(`(() => { const T = globalThis.__turnsApi; const r = { phase0: T.phase, round0: T.round, count0: T.count, next: T.next.id, phases: [...T.phases] };
  r.phase1 = T.nextPhase(); r.last = T.nextPhase() ?? null; r.phaseNow = T.phase; return r; })()`);
check(tp.phase0 === 'ask' && tp.phase1 === 'answer' && tp.last === null && tp.phaseNow === 'answer' && tp.round0 === 1 && tp.count0 === 1 && tp.next === 'computer',
  `a turn starts at its first phase, nextPhase goes on and stops at the last; round 1, the computer next (${JSON.stringify(tp)})`);
const mark = await evaluate(`${fg}.record.events.length`);
await evaluate(`globalThis.__turnsApi.pass()`);
check(await until(`(() => { const g = ${fg}; return g.turn?.id === 'you' && !g.thinking && !g.table.busy && g.record.events.slice(${mark}).some((e) => e.type === 'turn' && e.seat === 'you'); })()`, 30000),
  'passed: the computer plays its turn and passes it back');
const tev = await evaluate(`${fg}.record.events.slice(${mark}).flatMap((e) => {
  if (e.type === 'turnEnd') return ['turnEnd:' + e.seat];
  if (e.type === 'turn') return ['turn:' + e.seat + ':r' + e.round];
  if (e.type === 'round') return ['round:' + e.round];
  if (e.type === 'record' && e.name === 'ended') return ['ended:' + e.seat + ':' + e.phase + ':still' + e.still];
  if (e.type === 'record' && e.name === 'endDone') return ['endDone:' + e.seat];
  if (e.type === 'record' && e.name === 'roundHeard') return ['roundHeard:' + e.round + ':' + e.whose];
  return []; })`);
const at = (x) => tev.indexOf(x);
check(at('turnEnd:you') === 0 && at('ended:you:answer:still1') === 1 && at('endDone:you') === 2 && at('turn:computer:r1') === 3,
  `your turn ends first: onTurnEnd hears it while it is still yours, in its last phase, and the computer's turn waits for it to finish (${tev.slice(0, 5).join(' → ')})`);
const ri = tev.findIndex((x) => x.startsWith('round:'));
check(ri > 3 && tev[ri] === 'round:2' && tev[ri + 1] === 'roundHeard:2:you' && tev[ri + 2] === 'turn:you:r2',
  `back round to you is round 2: onRound before your onTurn (${tev.slice(Math.max(0, ri - 1), ri + 3).join(' → ')})`);
check(await evaluate(`globalThis.__turnsApi.phase === 'ask' && globalThis.__turnsApi.round === 2`), 'and the new turn starts at its first phase again');
await evaluate(`${fg}.undo()`);
check(await until(`(() => { const T = globalThis.__turnsApi; return T.current?.id === 'you' && T.round === 1 && T.count === 1 && !${fg}.thinking && !${fg}.table.busy; })()`, 8000),
  `undo takes the turn order back with the cards: your first turn, round 1 (${await evaluate(`JSON.stringify({ who: globalThis.__turnsApi.current?.id, round: globalThis.__turnsApi.round, count: globalThis.__turnsApi.count })`)})`);
check(await evaluate(`__editor.store.lines().every((l) => l.level !== 'error')`), `no script errors through passing, rounds and undo (${await evaluate(`__editor.store.lines().filter((l) => l.level === 'error').map((l) => l.text).join(' | ').slice(0, 300)`)})`);
const ta = await evaluate(`(() => { const T = globalThis.__turnsApi; const errs0 = __editor.store.lines().filter((l) => l.level === 'error').length; T.again(); const d0 = T.direction; T.reverse();
  return { who: T.current.id, count: T.count, round: T.round, d0, d1: T.direction, bad: T.setPhase('nap'), errs: __editor.store.lines().filter((l) => l.level === 'error').length - errs0,
    said: __editor.store.lines().filter((l) => l.level === 'error').map((l) => l.text).slice(-2) }; })()`);
check(ta.who === 'you' && ta.count === 2 && ta.round === 1 && ta.d0 === 1 && ta.d1 === -1 && ta.bad === false && ta.errs === 1,
  `again: your turn once more, no new round; reverse turns the order round; a phase not declared is an error said (${JSON.stringify(ta)})`);
await clickText('Stop', '.toolbar button');

console.log('\nBlackjack: a whole table, every bet in chips');
await clickText('Stop', '.toolbar button');
await sleep(600);
await send('Page.navigate', { url: `${host}/` });
await until(`!!document.querySelector('app-menu-page h1')`);
await clickText('Card Games', 'button.cat');
await until(`[...document.querySelectorAll('.tile-name')].some((t) => t.textContent.includes('Blackjack'))`, 3000);
await evaluate(`[...document.querySelectorAll('.tile')].find((t) => t.textContent.includes('Blackjack')).click()`);
await sleep(200);
await clickText('Make a Copy');
check(await until(`__editor?.store.project()?.name === 'Blackjack' && !!__editor.viewport()?.board`, 8000), 'Blackjack opens in the editor');
check(await evaluate(`__editor.store.scene().decks.map((d) => d.id + ':' + d.packs + ':' + d.startsIn).join(' ') === 'red:3:shoe blue:3:shoe'`), 'two decks, three packs each, both starting in the shoe');
check(await evaluate(`__editor.store.scene().zones.filter((z) => /^hand[0-9]$/.test(z.id) && z.repeat === 4).length === 5`), 'five seats, each a hand that splits to four');
await evaluate(`__editor.store.select({ kind: 'deck', id: 'blue' })`);
await sleep(2500);
await shot('14-blackjack-deck');
// The layout: the felt's designs and the screen over it.
await evaluate(`window.hudButton = (text) => [...document.querySelectorAll('.felt-hud__button')].find((b) => b.textContent.trim() === text)`);
check(await until(`document.querySelectorAll('.felt-hud.edit .felt-hud__w').length === 14`, 3000), 'the editor shows the screen\'s fourteen widgets over the viewport');
check(await evaluate(`parseFloat(getComputedStyle(document.querySelector('app-scene-viewport .stage')).paddingTop) > 20`), 'laid out around the table: the stage keeps room for the top row');
check(await evaluate(`__editor.store.scene().labels.filter((l) => l.kind === 'text' && l.arc).length === 3`), 'the rules are printed round the table in curves: the pay, insurance, the dealer\'s rule');
await evaluate(`document.querySelector('.felt-hud__stat').click()`);
check(await until(`__editor.store.selection()?.kind === 'widget' && !!document.querySelector('app-widget-details') && document.querySelector('.felt-hud__stat').classList.contains('sel')`, 3000),
  'clicking a widget on the screen selects it, outlined, its details open');
// A new shape, made an ellipse and centred.
await clickText('Shape', 'app-outliner-panel .tile');
check(await until(`__editor.store.label()?.kind === 'shape' && !!document.querySelector('#m-shape')`, 3000), 'Place › Shape puts a shape on the felt, selected');
await evaluate(`(() => { const s = document.querySelector('#m-shape'); s.value = 'ellipse'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await evaluate(`__editor.store.moveSelected(100, 100, true)`);
await evaluate(`document.querySelector('button[title="Centre across the table"]').click()`);
check(await until(`__editor.store.label().shape === 'ellipse' && __editor.store.label().x === 640`, 3000), 'made an ellipse, and centred across the table');
await evaluate(`document.querySelector('button[title^="Send to the back"]').click()`);
check(await until(`__editor.store.scene().labels[0].kind === 'shape' && __editor.store.scene().labels[0].shape === 'ellipse'`, 3000), 'sent to the back of the stack');
await evaluate(`__editor.store.removeSelected()`);
// A new stat on the screen, with a live value.
await clickText('Stat', 'app-outliner-panel .tile');
check(await until(`__editor.store.widget()?.kind === 'stat' && !!document.querySelector('#u-value')`, 3000), 'Place › Stat puts a stat on the screen, selected');
await evaluate(`(() => { const i = document.querySelector('#u-value'); i.value = '{shoe.size * 2 +}'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
check(await until(`document.querySelector('app-widget-details .error')?.textContent.includes('its value')`, 3000), 'a broken template is reported on the widget');
await evaluate(`(() => { const i = document.querySelector('#u-value'); i.value = '{shoe.size * 2}'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
check(await until(`__editor.store.compiled()?.ok`, 3000), 'mended, it compiles');
await sleep(800);
await shot('14a-blackjack-layout');

await clickText('Play', '.toolbar button');
const bg = `__editor.viewport().session().game`;
const bjShown = (text) => `!!hudButton(${JSON.stringify(text)}) && !!hudButton(${JSON.stringify(text)}).offsetParent && !hudButton(${JSON.stringify(text)}).disabled`;
/** A button that can be pressed now - on the screen or a page open over it - by its words. */
const pressable = (text) => `[...document.querySelectorAll('.felt-hud__button')].find((b) => b.textContent.trim() === ${JSON.stringify(text)} && b.offsetParent && !b.disabled)`;
const press = async (text, ms = 8000) => { await until(`!!${pressable(text)}`, ms); return evaluate(`(() => { const b = ${pressable(text)}; if (!b) return false; b.click(); return true; })()`); };
const bjWorth = (name) => `(${bg}.chips.get(${JSON.stringify(name)})?.value ?? 0)`;
// It opens on its main menu: nothing dealt, your stake under the buttons.
check(await until(`!!${pressable('Play')} && [...document.querySelectorAll('.felt-page')].some((p) => !p.hidden && /Your stake: 1000/.test(p.textContent))`, 15000),
  'it opens on its main menu - Play, How to Play, Paytables, Options, Your Record - and your stake: 1000');
await shot('15-blackjack-menu');
// Options: hints on - basic strategy says what it would do.
await press('Options');
check(await until(`[...document.querySelectorAll('.felt-page')].some((p) => !p.hidden && /Low stakes/.test(p.textContent) && /Four at the table/.test(p.textContent))`, 5000),
  'Options: the table\'s limits, who sits with you, the pace, hints, table talk, chip tricks');
await press('Basic strategy says');
await sleep(300);
await shot('15a-blackjack-options');
await press('Done');
await press('Play');
check(await until(`${bjShown('Deal')}`, 60000), 'bets open: Deal, and no chip buttons - bets are dragged');
check(await evaluate(`!hudButton('+5') && !hudButton('Clear') && ![0, 1, 3, 4].every((i) => (${bg}.chips.get('main' + i)?.value ?? 0) > 0)`), 'the computers are still betting as yours open: everyone bets at once');
check(await until(`${bjWorth('main0')} > 0 && ${bjWorth('main4')} > 0`, 30000), 'and they bet alongside you: chips from their banks onto their spots');
check(await evaluate(`${bg}.zones.shoe.size === 312 && ${bjWorth('bank2')} === 1000 && ${bjWorth('rack')} > 5000`), 'a six-pack shoe, a bank of 1000 in chips, the house\'s rack');
/** A board point on the screen, on the viewport's own canvas. */
const onScreen = (bx, by) => evaluate(`(() => { const b = __editor.viewport().board; const r = b.canvas.getBoundingClientRect();
  return { x: r.left + ${bx} / b.width * r.width, y: r.top + ${by} / b.height * r.height }; })()`);
/** Drags the top chip of a column off one of your stacks onto another, by hand - tried again if the browser lost it. */
const dragChip = async (from, value, to) => {
  for (let tries = 0; tries < 3; tries++) {
    const was = await evaluate(bjWorth(to));
    const grip = await evaluate(`(() => { const s = ${bg}.chips.get(${JSON.stringify(from)}); const i = ${value} ? s.values.lastIndexOf(${value}) : s.count - 1; if (i < 0) return null;
      const c = s.chips[i]; let at = null; for (let dy = 0; dy < 140; dy += 2) if (c.hitTest(c.x, c.y - dy)) at = { x: c.x, y: c.y - dy }; return at; })()`);
    const target = await evaluate(`(() => { const s = ${bg}.chips.get(${JSON.stringify(to)}); return { x: s.x + (s.sorted ? 60 : 0), y: s.y - 6 }; })()`);
    if (!grip) return false;
    const a = await onScreen(grip.x, grip.y), b = await onScreen(target.x, target.y);
    await mouse('mouseMoved', a.x, a.y);
    await mouse('mousePressed', a.x, a.y);
    for (let k = 1; k <= 10; k++) { await mouse('mouseMoved', a.x + (b.x - a.x) * k / 10, a.y + (b.y - a.y) * k / 10); await sleep(25); }
    await sleep(120);
    await mouse('mouseReleased', b.x, b.y);
    // Landed before the next: a chip still in the air cannot be picked up.
    if (await until(`${bjWorth(to)} !== ${was}`, 2500)) { await sleep(700); return true; }
  }
  return false;
};
check(await evaluate(`JSON.stringify(${bg}.chips.get('bank2').values) === JSON.stringify([...${bg}.chips.get('bank2').values].sort((a, b) => b - a)) && ${bg}.chips.get('bank2').scale > 1`),
  'your bank is drawn larger and sorted, a column a colour: the top of each is one chip to drag');
// A bet, by hand: a 25 and a 5 onto the main bet, a 5 onto Perfect Pairs.
await dragChip('bank2', 25, 'main2');
await dragChip('bank2', 5, 'main2');
await dragChip('bank2', 5, 'pairs2');
check(await until(`${bjWorth('main2')} === 30 && ${bjWorth('pairs2')} === 5 && ${bjWorth('bank2')} === 965 && ${bg}.state.inPlay === 35`, 5000),
  'chips dragged from your bank are your bets: 30 on the main bet, 5 on Perfect Pairs, 965 left');
check(await evaluate(`/Perfect Pairs: 5/.test(document.querySelector('output.status')?.textContent ?? '')`), 'and the table says what is on each spot as it lands');
// One taken back: dragged off Perfect Pairs into your bank; and put down again.
await dragChip('pairs2', 0, 'bank2');
check(await until(`${bjWorth('pairs2')} === 0 && ${bjWorth('bank2')} === 970`, 5000), 'a bet dragged off its spot into your bank is taken back');
await dragChip('bank2', 5, 'pairs2');
await until(`${bjWorth('pairs2')} === 5`, 5000);
// A chip let go on bare felt goes home: chips go only where bets go.
{
  const grip = await evaluate(`(() => { const s = ${bg}.chips.get('bank2'); const c = s.chips[s.values.lastIndexOf(5)]; let at = null; for (let dy = 0; dy < 140; dy += 2) if (c.hitTest(c.x, c.y - dy)) at = { x: c.x, y: c.y - dy }; return at; })()`);
  const a = await onScreen(grip.x, grip.y), b = await onScreen(grip.x + 260, grip.y - 260);
  await mouse('mouseMoved', a.x, a.y); await mouse('mousePressed', a.x, a.y);
  for (let k = 1; k <= 8; k++) { await mouse('mouseMoved', a.x + (b.x - a.x) * k / 8, a.y + (b.y - a.y) * k / 8); await sleep(25); }
  await mouse('mouseReleased', b.x, b.y);
  await sleep(700);
  check(await evaluate(`${bjWorth('bank2')} === 965 && !Object.keys(${bg}.chips.stacks).some((n) => n.startsWith('stack-'))`), 'a chip let go on bare felt goes back to your bank');
}
await shot('15-blackjack-bets');
// The play area made as narrow as a phone held up: the Tall layout, mid-bet - the table, its chips and your bets moved, nothing lost.
{
  const stage = `document.querySelector('app-scene-viewport .stage')`;
  const wide = await evaluate(`[${bg}.chips.get('bank2').x, ${bg}.chips.get('main2').x]`);
  await evaluate(`${stage}.style.maxWidth = '340px'`);
  check(await until(`__editor.viewport().board.width === 680 && __editor.viewport().board.height === 1060 && ${bg}.chips.get('bank2').scale === 1.55`, 8000),
    'a play area as narrow as a phone held up lays the table out Tall: its board, and your bank drawn larger at its point');
  check(await evaluate(`${bg}.chips.get('main2').x !== ${wide[1]} && ${bjWorth('main2')} === 30 && ${bjWorth('pairs2')} === 5 && ${bjWorth('bank2')} === 965`),
    'and the bets moved with their spots, still 30 and 5');
  await shot('15a-blackjack-tall');
  await evaluate(`${stage}.style.maxWidth = ''`);
  check(await until(`__editor.viewport().board.width === 1280 && ${bg}.chips.get('bank2').x === ${wide[0]} && ${bg}.chips.get('bank2').scale === 1.4`, 8000),
    'made wide again, the scene\'s own layout is back, everything where it was');
  await sleep(600);
}
// The shoe stacked for a pair of eights against a dealer ace: Perfect Pairs, insurance, a split.
const stackShoe = (draws) => evaluate(`(async () => { const g = ${bg}; const shoe = g.zones.shoe;
  const want = ${JSON.stringify(draws)};
  const picked = [];
  for (const w of want) {
    const c = w ? shoe.cards.find((x) => !picked.includes(x) && x.card.suit === w[1] && x.card.rank === w[0]) : shoe.cards.find((x) => !picked.includes(x) && !want.some((v) => v && v[0] === x.card.rank));
    picked.push(c);
  }
  await g.table.move(picked, g.zones.tray, { instant: true });
  shoe.put([...picked].reverse());
  return picked.map((c) => c.card.rank + c.card.suit[0]).join(' '); })()`);
// Draws: seats 4, 3, you, 1, 0, the dealer's up card; again; the dealer's hole card.
const pairDraws = [null, null, ['8', 'spades'], null, null, ['A', 'clubs'], null, null, ['8', 'diamonds'], null, null, ['9', 'hearts']];
const stacked = await stackShoe(pairDraws);
await evaluate(`hudButton('Deal').click()`);
check(await until(`${bjShown('No thanks')}`, 90000), `the dealer shows an ace: insurance is offered (${stacked})`);
check(await evaluate(`${bjWorth('pairs2')} === 35`), 'and Perfect Pairs has paid on the deal: a mixed pair, 6 to 1 on 5');
await shot('16-blackjack-insurance');
await evaluate(`hudButton('No thanks').click()`);
check(await until(`${bjShown('Split')} && ${bjShown('Hit')}`, 90000), 'no dealer blackjack, the computers to your right play, and your pair can split');
check(await evaluate(`/The book says: split/.test(document.querySelector('output.status')?.textContent ?? '')`), 'and with hints on, the status line says what basic strategy would do: split');
// The first hand's second card a five: 13.
await stackShoe([['5', 'hearts']]);
await evaluate(`hudButton('Split').click()`);
check(await until(`${bg}.zones.hand2[1].size === 1 && ${bg}.zones.hand2[0].size === 2 && ${bjWorth('split2_1')} === 30 && ${bjShown('Stand')}`, 15000),
  'split: the second eight moved to a hand of its own, its own bet beside it; the first played on');
await shot('16a-blackjack-split');
// A king on 13: bust - the bet and the cards are taken at once, before the second hand plays.
const trayBefore = await evaluate(`${bg}.zones.tray.size`);
await stackShoe([['K', 'spades']]);
await evaluate(`hudButton('Hit').click()`);
check(await until(`${bg}.zones.hand2[0].size === 0 && ${bjWorth('main2')} === 0 && ${bg}.zones.tray.size === ${trayBefore} + 3 && ${bg}.zones.hand2[1].size === 2 && ${bjShown('Stand')}`, 20000),
  'a bust is taken at once: the bet to the rack, its three cards to the tray, and the second hand plays on');
await shot('16aa-blackjack-bust');
await evaluate(`hudButton('Stand').click()`);
check(await until(`${bjShown('Deal')} && ${bjWorth('main2')} === 0 && ${bjWorth('split2_1')} === 0 && ${bg}.zones.dealer.size === 0`, 150000),
  'both hands stood: the rest play, the dealer draws, the hands are settled and the chips go home');
await shot('16b-blackjack-settled');
// A dealer blackjack, insured: the insurance pays 2 to 1, the main bet is lost - and you are where you began.
await until(`${bjWorth('main2')} === 0 && ${bjWorth('pairs2')} === 0`, 5000);
await dragChip('bank2', 25, 'main2');
await dragChip('bank2', 5, 'main2');
await until(`${bjWorth('main2')} === 30`, 5000);
const bankBefore = await evaluate(`${bjWorth('bank2')} + ${bjWorth('main2')}`);
await stackShoe([null, null, ['10', 'hearts'], null, null, ['A', 'spades'], null, null, ['9', 'clubs'], null, null, ['K', 'spades']]);
await evaluate(`hudButton('Deal').click()`);
check(await until(`${bjShown('Insure 15')}`, 90000), 'an ace again: Insure, for half the bet');
await evaluate(`hudButton('Insure 15').click()`);
check(await until(`${bjWorth('ins2')} === 15`, 20000), 'insured: 15 on the insurance line');
check(await until(`${bjShown('Deal')} && ${bjWorth('ins2')} === 0 && ${bjWorth('main2')} === 0`, 90000), 'the dealer has blackjack: the hand is over at once');
check(await evaluate(`${bjWorth('bank2')} === ${bankBefore}`), `and the insurance paid for the bet: the bank is where it was (${bankBefore})`);
await shot('16c-blackjack-insured');
// Your stake carries over: a new game starts you with what you left with, from the hands kept.
const kept = await evaluate(`${bjWorth('bank2')}`);
await evaluate(`__editor.viewport().session().newGame()`);
check(await until(`${bjShown('Deal')} && ${bjWorth('bank2')} === ${kept}`, 60000), `a new game starts you where you left off: the stake carries over (${kept})`);
await press('Menu');
await press('Your Record');
check(await until(`[...document.querySelectorAll('.felt-hud__statboard')].some((e) => e.offsetParent && /Hands played/.test(e.textContent) && /Won and lost/.test(e.textContent))`, 5000),
  'Records: hands played, won and lost, blackjacks, side bets - this game, and every game');
await sleep(500);
await shot('16d-blackjack-records');
await press('Back to the table');
await press('Back to the Table');
// Start fresh, from the menu: a new deal, the stake 1000 again - and the record kept.
await press('Menu');
await press('Start Fresh…');
await press('Start Fresh');
check(await until(`${bjShown('Deal')} && ${bjWorth('bank2')} === 1000 && ${bg}.state.hand === 1`, 60000), 'Start Fresh: dealt anew, with a stake of 1000 again');
// High rollers: the limits go up, from the next hand.
await press('Menu');
await press('Options');
await press('High rollers · 25 to 2500');
await press('Done');
await press('Back to the Table');
check(await until(`/new limits/.test(document.querySelector('output.status')?.textContent ?? '')`, 20000), 'High rollers: the new limits are on from the next hand');
await press('Menu');
await press('Options');
await press('Low stakes · 5 to 500');
await press('Done');
await press('Back to the Table');
check(await evaluate(`__editor.store.lines().every((l) => l.level !== 'error')`), 'no script errors');
await clickText('Stop', '.toolbar button');

// --- a deck all its own: Prism -------------------------------------------------
console.log('\nPrism: a deck of its own - colours, actions, wilds');
await sleep(600);
await send('Page.navigate', { url: `${host}/` });
await until(`!!document.querySelector('app-menu-page h1')`);
await clickText('Card Games', 'button.cat');
await until(`[...document.querySelectorAll('.tile-name')].some((t) => t.textContent.trim() === 'Prism')`, 3000);
await evaluate(`[...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name')?.textContent.trim() === 'Prism').click()`);
await sleep(200);
await clickText('Make a Copy');
check(await until(`__editor?.store.project()?.name === 'Prism' && !!__editor.viewport()?.board`, 8000), 'Prism opens in the editor');
await evaluate(`__editor.store.select({ kind: 'deck', id: 'prism' })`);
check(await until(`document.querySelector('app-deck-details .type')?.textContent.includes('108 cards') && !document.querySelector('app-deck-cards .problems')`, 3000),
  'its deck is 108 cards of its own - four colours, Skip, Turn, +2, Wild and +4 - with no problems');
check(await evaluate(`[...document.querySelectorAll('app-deck-details .tog.suit.on')].map((b) => b.textContent.trim()).join('') === '●▲■◆'`), 'four suits of its own, each a shape: ● ▲ ■ ◆');
await sleep(1500);
await shot('15-prism-deck');
await clickText('Play', '.toolbar button');
const pg = `__editor.viewport().session().game`;
check(await until(`${pg}?.turn?.id === 'you' && ${pg}.table.zone('mine').cards.length === 7 && ${pg}.table.zone('discard').cards.length === 1 && !!${pg}.state.colour`, 15000),
  'played: seven each, one turned up, and your turn');
const firstUp = await evaluate(`(() => { const c = ${pg}.table.zone('discard').cards[0].card; return { rank: c.rank, suit: c.suit, value: c.value, colour: ${pg}.state.colour }; })()`);
check(firstUp.suit !== '' && firstUp.value <= 9 && firstUp.colour === firstUp.suit, `the first card turned up is a number, and sets the colour (${JSON.stringify(firstUp)})`);
// A card you can play goes on; the computers answer; the turn comes back to you.
const played = await evaluate(`(async () => { const g = ${pg}; const mine = g.table.zone('mine'); const d = g.table.zone('discard');
  const c = mine.cards.find((x) => d.accepts([x], mine) && x.card.suit !== '');
  if (!c) return 'none';
  await g.table.move([c], d, { by: 'drag' });
  return c.card.rank + '|' + c.card.suit; })()`);
if (played !== 'none') {
  check(await until(`${pg}.turn?.id !== 'you' || ${pg}.table.zone('mine').cards.length === 6`, 5000), `a card played on the pile (${played}) passes the turn`);
  check(await until(`(${pg}.turn?.id === 'you' && !${pg}.thinking) || ${pg}.won || ${pg}.lost`, 20000), 'the computers play and it comes back round to you');
}
await sleep(800);
await shot('15b-prism-play');
check(await evaluate(`__editor.store.lines().every((l) => l.level !== 'error')`), 'no script errors');
await clickText('Stop', '.toolbar button');

// --- a deck of numbers: Hot Streak --------------------------------------------
console.log('\nHot Streak: press your luck on a deck of numbers');
await sleep(600);
await send('Page.navigate', { url: `${host}/` });
await until(`!!document.querySelector('app-menu-page h1')`);
await clickText('Card Games', 'button.cat');
await until(`[...document.querySelectorAll('.tile-name')].some((t) => t.textContent.trim() === 'Hot Streak')`, 3000);
await evaluate(`[...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name')?.textContent.trim() === 'Hot Streak').click()`);
await sleep(200);
await clickText('Make a Copy');
check(await until(`__editor?.store.project()?.name === 'Hot Streak' && !!__editor.viewport()?.board`, 8000), 'Hot Streak opens in the editor');
await evaluate(`__editor.store.select({ kind: 'deck', id: 'streak' })`);
check(await until(`document.querySelector('app-deck-details .type')?.textContent.includes('94 cards') && !document.querySelector('app-deck-cards .problems')`, 3000),
  'its deck is 94 cards, every one an extra - 0 to 12 as many as each says, bonuses, actions - with no problems');
await clickText('Play', '.toolbar button');
const hs = `__editor.viewport().session().game`;
check(await until(`${hs}?.turn?.id === 'you' && ${hs}.state.status?.you === 'in'`, 15000), 'played: your turn, everyone in');
// Flip till something happens: a card on your line, and the turn goes round the computers and back - or the round ends.
const flipAt = await evaluate(`(() => { const b = __editor.store.scene().buttons.find((x) => x.name === 'flipButton'); return { x: b.x, y: b.y }; })()`);
await tapBoard(flipAt.x, flipAt.y);
check(await until(`${hs}.table.zone('mine').cards.length + ${hs}.table.zone('discard').cards.length >= 1`, 5000), 'Flip turns a card onto your line');
check(await until(`(${hs}.turn?.id === 'you' && !${hs}.thinking && !${hs}.state.busy) || ${hs}.state.choosing || ${hs}.won || ${hs}.lost`, 25000),
  'the computers flip or stay, and it comes back round');
// What the line is worth is said by its label: its numbers, its bonuses.
const hsLine = await evaluate(`(() => { const g = ${hs}; const cards = g.table.zone('mine').cards.map((c) => c.card);
  return { ranks: cards.map((c) => c.rank), status: g.state.status.you, label: __editor.viewport().session().game.state && g.state.totals.you }; })()`);
check(hsLine.status !== 'in' || hsLine.ranks.length >= 1, `your line after the round goes round: ${hsLine.ranks.join(' ') || '(cleared)'} (${hsLine.status})`);
await sleep(800);
await shot('16-hot-streak');
check(await evaluate(`__editor.store.lines().every((l) => l.level !== 'error')`), `no script errors (${await evaluate(`__editor.store.lines().filter((l) => l.level === 'error').map((l) => l.text).join(' | ').slice(0, 300)`)})`);
await clickText('Stop', '.toolbar button');

// --- a phone ------------------------------------------------------------------
console.log('\non a phone');
await viewport(412, 915, true);
await sleep(1200);
check(await evaluate(`document.documentElement.scrollWidth <= 412`), 'no sideways scroll at 412px');
await shot('09-phone-editor');
await clickText('Details', '.statusbar button');
check(await until(`!!document.querySelector('.body.narrow .drawer.right')`, 3000), 'on a phone, Details slides over the viewport');
await sleep(400);
await shot('10-phone-details');

console.log('');
check(errors.length === 0, `no page errors${errors.length ? `:\n    ${[...new Set(errors)].join('\n    ')}` : ''}`);
console.log(failures ? `\n${failures} failed` : '\nall passed');
done(failures ? 1 : 0);
