// Pictures of soldiers at work (client/src/work-moves.js) under studio light: strips of frames of mining, building and mending, from outside and in first person.
// Usage: node tools/work-view.mjs [--out DIR (smoke-out/work)] [--only substring] [--port 3534] [--every 0.1] [--t 2.4] [--race terran] [--sex male] [--faction aurex] [--weapon carbine]
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..'), args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const outDir = path.resolve(opt('out', path.join(root, 'smoke-out/work'))), only = opt('only', ''), every = Number(opt('every', 0.1)), T = Number(opt('t', 2.4));
const who = { race: opt('race', 'terran'), sex: opt('sex', 'male'), faction: opt('faction', 'aurex'), worn: 'weave', set: null, t: T, stop: T - 0.3 };
fs.mkdirSync(outDir, { recursive: true });
const port = Number(opt('port', 3534)), base = `http://localhost:${port}`;
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 900, height: 900 } });
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.route(`${base}/__sv.html*`, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><body><script type="module">import('/@fs${path.join(here, 'soldier-view-page.js')}').catch((e) => { document.title = 'ERR ' + e.stack; });</script></body>` }));
await page.goto(`${base}/__sv.html`);
await page.waitForFunction(() => window.READY || document.title.startsWith('ERR'), null, { timeout: 90000 });
if ((await page.title()).startsWith('ERR')) throw new Error(await page.title());

const VIEW = { front: { az: 0.7, dist: 5, size: [300, 380] }, side: { az: -1.45, dist: 5, size: [300, 380] }, fp: { size: [480, 270] } };
for (const work of ['mine', 'build', 'mend']) for (const [view, V] of Object.entries(VIEW)) {
  const id = `${work}-${view}`, weapon = work === 'mend' ? 'mender' : opt('weapon', 'carbine');
  if (!id.includes(only)) continue;
  const at = Array.from({ length: Math.floor(T / every) }, (_, i) => i * every);
  const { frames } = await page.evaluate(([s, o]) => window.MOTION(s, o), [{ ...who, ...V, weapon, work, ...(view === 'fp' && { fp: weapon }) }, { w: V.size[0], h: V.size[1], at, log: false }]);
  const dir = fs.mkdtempSync(path.join(outDir, '.frames-')), cols = view === 'fp' ? 4 : 8;
  frames.forEach((f, i) => fs.writeFileSync(path.join(dir, `${String(i).padStart(4, '0')}.jpg`), Buffer.from(f.split(',')[1], 'base64')));
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(dir, '%04d.jpg'), '-vf', `tile=${cols}x${Math.ceil(frames.length / cols)}`, '-frames:v', '1', '-q:v', '3', path.join(outDir, `${id}.jpg`)]);
  if (r.status) throw new Error(String(r.stderr));
  fs.rmSync(dir, { recursive: true });
}
await browser.close(); server.kill();
