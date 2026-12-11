// HUD layout audit (Track U, U.1): opens the real client in headless Chromium, solo as a soldier and as a
// commander, at six viewport sizes, forces every optional window open (combat log, team window, Control Fields
// list, chat with messages and the input row, kill feed, toasts, field banners, capture bar, profession panel) and
// fails when two visible HUD boxes intersect or one is clipped by the viewport.
//
//   node tools/hud-overlap.mjs --port 6021 [--out smoke-out/hud] [--only soldier|commander] [--size 1280x720]
//
// Which boxes count: every visible element in #hud that is absolutely or fixed positioned (outermost only), and every
// child of a region container (`[data-hud-region]`, client/src/hud-layout.js). Full-screen layers are looked through
// (their children are measured); world-anchored things (name plates, floating numbers, brackets, markers) are ignored.
// Exit code 0 = no overlap and nothing clipped, 1 = at least one, 2 = tool problem.

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { prepareView, openAndMeasure, describeProblems } from './hud-audit-lib.mjs';

// The audit core (open every window, measure, find overlaps) lives in tools/hud-audit-lib.mjs; smoke.mjs reuses it.

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const port = Number(opt('port', 6021));
const out = path.resolve(opt('out', 'smoke-out/hud'));
const onlyView = opt('only', '');
const onlySize = opt('size', '');
const base = `http://localhost:${port}`;
mkdirSync(out, { recursive: true });

let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch {
  console.error('Playwright is not installed: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

const SIZES = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1280x720', width: 1280, height: 720 },
  { name: '1000x700', width: 1000, height: 700 },
  { name: '800x600', width: 800, height: 600 },
  { name: 'phone-landscape', width: 844, height: 390, touch: true },
  { name: 'phone-portrait', width: 390, height: 844, touch: true },
];
const VIEWS = ['soldier', 'commander'];

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });
const stop = () => { try { server.kill(); } catch { /* already gone */ } };
process.on('exit', stop);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { stop(); process.exit(2); });

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`server did not start:\n${serverLog}`);
}

async function audit(browser, view, size) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: !!size.touch, isMobile: !!size.touch });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await prepareView(page, base, view);
    const { notes, ...res } = await openAndMeasure(page, view);
    await page.screenshot({ path: path.join(out, `${view}-${size.name}.png`) });
    return { ...res, notes, errors };
  } catch (e) {
    return { count: 0, overlaps: [], clipped: [], notes: [], errors: [...errors, `audit threw: ${e.message}`], threw: true };
  } finally {
    await ctx.close();
  }
}

let failed = false;
try {
  await waitForServer();
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const rows = [];
  for (const view of VIEWS) {
    if (onlyView && onlyView !== view) continue;
    for (const size of SIZES) {
      if (onlySize && onlySize !== size.name) continue;
      const r = await audit(browser, view, size);
      rows.push({ view, size: size.name, ...r });
      if (r.overlaps.length || r.clipped.length || r.threw) failed = true;
    }
  }
  await browser.close();

  const pad = (s, n) => String(s).padEnd(n);
  console.log(`${pad('view', 10)}${pad('size', 17)}${pad('boxes', 7)}${pad('overlaps', 10)}${pad('clipped', 9)}status`);
  for (const r of rows) {
    const ok = !r.overlaps.length && !r.clipped.length && !r.threw;
    console.log(`${pad(r.view, 10)}${pad(r.size, 17)}${pad(r.count, 7)}${pad(r.overlaps.length, 10)}${pad(r.clipped.length, 9)}${ok ? 'ok' : 'FAIL'}`);
  }
  for (const r of rows) {
    for (const line of describeProblems(r, `${r.view} ${r.size}`)) console.log(`  ${line}`);
    for (const e of r.errors) console.log(`  [${r.view} ${r.size}] page error: ${e}`);
    if (r.notes?.length) console.log(`  [${r.view} ${r.size}] could not force open: ${r.notes.join(', ')}`);
  }
  console.log(failed ? 'HUD overlap audit FAILED' : 'HUD overlap audit passed');
} catch (e) {
  console.error(e.message);
  stop();
  process.exit(2);
}
stop();
process.exit(failed ? 1 : 0);
