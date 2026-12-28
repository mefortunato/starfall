// Watches swings frame by frame: strips of real frames, video, and what the joints of the arms do at 60 Hz. For judging and comparing fight animation.
// Usage: node tools/swing-view.mjs [--out DIR (smoke-out/swings)] [--only substring] [--views body,wrist,fp] [--every 0.0333 s between pictures of a strip] [--video] [--no-pictures] [--port 3533]
// Writes per move `<set>-<move>-<view>.jpg` (and .mp4 with --video, needs ffmpeg) and `motion.json`: { "<set>-<move>-<body|fp>": log } (soldier-view-page.js MOTION).
// Prints for each move the worst joint angles against what a real arm can do, and how smoothly the hand travels.
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UNIT_TIERS } from '../shared/game/units-data.js';
import { summary, SWING_START } from './swing-metrics.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..'), args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const outDir = path.resolve(opt('out', path.join(root, 'smoke-out/swings'))), only = opt('only', ''), views = opt('views', 'body,wrist,fp').split(','), every = Number(opt('every', 1 / 30)), video = args.includes('--video'), pictures = !args.includes('--no-pictures');
fs.mkdirSync(outDir, { recursive: true });

// every swing of every unit; the chain is played through, so the second cut starts out of the first as in play
const T0 = SWING_START, moves = [];
for (const U of UNIT_TIERS) {
  const S = U.swings, base = { weapon: U.weapon, set: U.look };
  moves.push({ ...base, id: `${U.look}-chain`, t: T0 + S.light.interval * 2 + 0.9, moves: [0, 1, 2].map((n) => [T0 + S.light.interval * n, 'swing', 'light', S.light.windup]) });
  for (const k of ['heavy', 'lunge']) moves.push({ ...base, id: `${U.look}-${k}`, t: T0 + S[k].windup + 0.9, moves: [[T0, 'swing', k, S[k].windup]] });
  moves.push({ ...base, id: `${U.look}-guard`, t: 1.9, moves: [[T0, 'guard', true], [0.8, 'hit', 0.12], [1.2, 'guard', false]] });
}
moves.push({ id: 'light-stagger', weapon: 'blade', set: 'light', t: 1.9, moves: [[T0, 'stagger', 0.9]] }, { id: 'light-run', weapon: 'blade', set: 'light', v: [8, 0], speed: 8, t: 1.9, moves: [[0.6, 'swing', 'light', 0.4]] });

const port = Number(opt('port', 3533)), base = `http://localhost:${port}`;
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

const VIEW = { body: { az: 0.45, dist: 4.4, size: [360, 480] }, side: { az: -1.1, dist: 4.4, size: [360, 480] }, wrist: { az: -0.35, el: 0.15, dist: 1.5, track: 'hand_r', size: [360, 360] }, fp: { size: [480, 270] } };
const ffmpeg = (...a) => { const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...a]); if (r.status) throw new Error(String(r.stderr)); };
const all = {}, rows = [];
for (const m of moves.filter((x) => x.id.includes(only))) {
  for (const view of views) {
    const V = VIEW[view], fp = view === 'fp', kind = fp ? 'fp' : 'body', id = `${m.id}-${kind}`, log = !all[id];
    const shot = { ...m, ...V, worn: 'weave', ...(fp && { fp: m.weapon }) }, gap = video ? 1 / 60 : every, at = pictures ? Array.from({ length: Math.floor((m.t - T0 + 0.05) / gap) }, (_, i) => T0 - 0.05 + i * gap) : [];
    const r = await page.evaluate(([s, o]) => window.MOTION(s, o), [shot, { w: V.size[0], h: V.size[1], at, log }]);
    if (log) { all[id] = r.log; rows.push(...summary(id, r.log, m)); }
    if (!pictures) continue;
    const dir = fs.mkdtempSync(path.join(outDir, '.frames-')), name = path.join(outDir, `${m.id}-${view}`);
    r.frames.forEach((f, i) => fs.writeFileSync(path.join(dir, `${String(i).padStart(4, '0')}.jpg`), Buffer.from(f.split(',')[1], 'base64')));
    const step = Math.max(1, Math.round(every / gap)), n = Math.ceil(r.frames.length / step), cols = fp ? 6 : 10;
    ffmpeg('-i', path.join(dir, '%04d.jpg'), '-vf', `select=not(mod(n\\,${step})),tile=${cols}x${Math.ceil(n / cols)}`, '-frames:v', '1', '-q:v', '3', `${name}.jpg`);
    if (video) ffmpeg('-framerate', '60', '-i', path.join(dir, '%04d.jpg'), '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', `${name}.mp4`);
    fs.rmSync(dir, { recursive: true });
  }
}
fs.writeFileSync(path.join(outDir, 'motion.json'), JSON.stringify(all));
console.table(Object.fromEntries(rows.map(({ id, ...r }) => [id, r])));
await browser.close(); server.kill();
