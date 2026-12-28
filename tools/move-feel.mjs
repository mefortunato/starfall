// How a soldier's feet behave when the player starts, stops, strafes, turns, jumps and lands: the real body moved by the real physics.
// Usage: node tools/move-feel.mjs [--only start-stop,strafe] [--race terran] [--weapon carbine] [--fight light: the stance of the committed swings] [--out strip.png] [--json rows.json] [--port 3541] [--phases] [--w 200 --h 300 --shots 10]
// Prints per scenario: slide (cm a foot on the ground moves per second of contact), share (of the ground covered), worst (cm/s), snap (hardest change of a
// foot's speed against the body in one frame, m/s) and its 99th percentile. Lower is better everywhere.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const F = { f: 1 }, S = { f: 1, sprint: true }, O = {};
const ALL = [
  { name: 'jog', secs: 3, from: 1, keys: [[0, F]], show: [2, 2.7] },
  { name: 'sprint', secs: 3, from: 1, keys: [[0, S]], show: [2, 2.5] },
  { name: 'start', secs: 0.7, keys: [[0.1, F]], show: [0.08, 0.6] },
  { name: 'stop', secs: 2.2, from: 1, keys: [[0, F], [1, O]], show: [0.98, 1.7] },
  { name: 'sprint-stop', secs: 2.6, from: 1.2, keys: [[0, S], [1.2, O]], show: [1.18, 2] },
  { name: 'strafe', secs: 3, from: 1, keys: [[0, { l: 1 }]], show: [2, 2.8], az: 0.3 },
  { name: 'strafe-swap', secs: 2.4, from: 0.9, keys: [[0, { l: 1 }], [1, { l: -1 }], [1.7, { l: 1 }]], show: [0.95, 1.6], az: 0.3 },
  { name: 'diagonal', secs: 3, from: 1, keys: [[0, { f: 1, l: 1 }]], show: [2, 2.7], az: 0.8 },
  { name: 'backpedal', secs: 3, from: 1, keys: [[0, { f: -1 }]], show: [2, 2.9] },
  { name: 'back-diagonal', secs: 3, from: 1, keys: [[0, { f: -1, l: 1 }]], show: [2, 2.8], az: 0.8 },
  { name: 'reverse', secs: 2, from: 0.9, keys: [[0, F], [1, { f: -1 }]], show: [0.98, 1.6] },
  { name: 'turn-on-spot', secs: 2.4, keys: [[0.2, { turn: 2.4 }], [1.5, O]], show: [0.2, 2], az: 0.4 },
  { name: 'run-turn', secs: 3, from: 1, keys: [[0, F], [1, { f: 1, turn: 2.6 }]], show: [1.2, 2.2] },
  { name: 'jump-stand', secs: 1.8, keys: [[0.1, { jump: true }], [0.15, O]], show: [0.08, 1.3] },
  { name: 'jump-run', secs: 2.6, from: 0.9, keys: [[0, F], [1, { f: 1, jump: true }], [1.05, F]], show: [0.98, 2.2] },
];
if (args.includes('--phases')) ALL.splice(0, 99, ...Array.from({ length: 16 }, (_, i) => ({ name: `start@${i / 16}`, secs: 0.7, lead: i / 16, keys: [[0.1, F]], show: [0.08, 0.5] })));   // which point of the stride is the best to start from
const only = opt('only', null)?.split(','), list = ALL.filter((s) => !only || only.includes(s.name)).map((s) => ({ ...s, race: opt('race', 'terran'), weapon: opt('weapon', 'carbine'), fight: opt('fight') }));
const port = Number(opt('port', 3541)), base = `http://localhost:${port}`;
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch(), page = await browser.newPage();
page.on('pageerror', (e) => console.error('page error:', e.message));
const code = fs.readFileSync(path.join(root, 'tools/move-feel-page.js'), 'utf8').replaceAll('/@fs/__ROOT__/', `/@fs${root}/`);
fs.mkdirSync(path.join(root, 'smoke-out'), { recursive: true }); const tmp = path.join(root, 'smoke-out', `.move-feel-${port}.js`); fs.writeFileSync(tmp, code);
await page.route(`${base}/__mf.html*`, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><body><script type="module">import('/@fs${tmp}').catch((e) => { document.title = 'ERR ' + e.stack; });</script></body>` }));
try {
  await page.goto(`${base}/__mf.html`);
  await page.waitForFunction(() => window.READY || document.title.startsWith('ERR'), null, { timeout: 90000 });
  if ((await page.title()).startsWith('ERR')) throw new Error(await page.title());
  const res = await page.evaluate((l) => window.MEASURE(l), list);
  console.log('scenario'.padEnd(15), ...['slide', 'share%', 'worst', 'contact', 'snap', 'snap99'].map((x) => x.padStart(8)));
  for (const r of res) console.log(r.name.padEnd(15), ...[r.slide, r.share, r.worst, r.contact, r.snap, r.snap99].map((x) => String(x).padStart(8)));
  if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify(res));
  if (opt('out')) { const url = await page.evaluate(([l, o]) => window.STRIP(l, o), [list, { w: Number(opt('w', 200)), h: Number(opt('h', 300)), shots: Number(opt('shots', 10)) }]); fs.writeFileSync(opt('out'), Buffer.from(url.split(',')[1], 'base64')); }
} finally { await browser.close(); server.kill(); fs.rmSync(tmp, { force: true }); }
