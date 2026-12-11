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

const fastForward = (page, seconds) => page.evaluate((s) => {
  const m = window.starfall.game.net.match;
  for (let i = 0; i < s * 20 && !m.over; i++) m.tick(0.05);
}, seconds);

/** Runs in the page: forces every optional HUD window open. Returns notes about what could not be opened. */
function forceOpen(view) {
  const g = window.starfall.game;
  const notes = [];
  const $ = (s) => document.querySelector(s);
  try { g.combatText.toggleLog(true); } catch { notes.push('combat log'); }
  try {
    // team window: open it if it starts folded (phones)
    const tw = $('.tw-panel');
    if (tw && !tw.hidden && tw.classList.contains('collapsed')) tw.querySelector('.tw-btn:last-child').click();
  } catch { notes.push('team window'); }
  try {
    const fl = $('.fld-list');
    if (fl && fl.hidden) notes.push('fields list (not announced)');
  } catch { notes.push('fields list'); }
  try {
    const me = g.roster.get(g.myId);
    for (let i = 0; i < 12; i++) g.hud.chat({ name: 'Scout', color: '#8ac8ff' }, `Contact bearing ${i}, two hostiles near the tower, hold the line and watch the flank`, '', i % 2 === 0);
    g.hud.chat(null, 'Control Field opens soon', 'sys');
    const inp = document.getElementById('chat-input');
    if (inp) inp.hidden = false;
    void me;
  } catch { notes.push('chat'); }
  try {
    const foes = [...g.roster.values()].filter((r) => r.team !== g.team);
    const mates = [...g.roster.values()].filter((r) => r.team === g.team);
    for (let i = 0; i < 6; i++) g.hud.kill(mates[i % Math.max(1, mates.length)] || null, foes[i % Math.max(1, foes.length)] || null, 'rifle');
  } catch { notes.push('kill feed'); }
  try { g.hud.toast('Outpost lost: the western tower fell', 'alert', 60000); g.hud.toast('Reinforcements in 30 s', 'info', 60000); } catch { notes.push('toasts'); }
  try {
    const cap = $('.fld-cap');
    if (cap && cap.hidden) { cap.hidden = false; cap.querySelector('span').textContent = 'Capturing the Ridge tower'; cap.querySelector('small').textContent = 'Hold the zone'; }
  } catch { notes.push('capture bar'); }
  if (view === 'soldier') {
    try {
      g.target = `p${g.myId}`; // the frame shows at once for yourself (an enemy may be out of sight); the tall enemy frame is the same box
    } catch { notes.push('target'); }
    try { $('.prof-badge')?.click(); } catch { notes.push('profession panel'); }
  } else {
    try { document.getElementById('hud').classList.add('show-mods'); } catch { notes.push('modules'); }
  }
  return notes;
}

/** Runs in the page: the visible HUD boxes. */
function measure() {
  const hud = document.getElementById('hud');
  const vw = innerWidth, vh = innerHeight;
  const IGNORE = '.hb-layer, .ct-layer, .tg-brackets, .tg-chip, #dmg-dir, #vignette, #crosshair, #order-marker, .cu-marker, .fm-mark, .ab-tip, .ab-armed, .inv-tip, .hud-ghost';
  const boxes = [];
  const label = (e) => {
    if (e.id) return `#${e.id}`;
    const c = [...e.classList].filter((x) => !/^(sheet|small|ghost)$/.test(x));
    return c.length ? `.${c[0]}` : e.tagName.toLowerCase();
  };
  const walk = (parent, inRegion) => {
    for (const c of parent.children) {
      if (c.matches(IGNORE)) continue;
      const cs = getComputedStyle(c);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) continue;
      if (c.hasAttribute('data-hud-region')) { walk(c, true); continue; }
      const b = c.getBoundingClientRect();
      const pos = cs.position === 'absolute' || cs.position === 'fixed';
      if (!pos && !inRegion) { walk(c, false); continue; }
      if (b.width < 2 || b.height < 2) { if (!inRegion) walk(c, false); continue; }
      if (b.width * b.height > 0.6 * vw * vh) { walk(c, false); continue; } // a full-screen layer: look through it
      boxes.push({ name: label(c), l: b.left, t: b.top, r: b.right, b: b.bottom });
    }
  };
  walk(hud, false);
  const clipped = boxes.filter((x) => x.l < -0.5 || x.t < -0.5 || x.r > vw + 0.5 || x.b > vh + 0.5);
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], c = boxes[j];
      const w = Math.min(a.r, c.r) - Math.max(a.l, c.l), h = Math.min(a.b, c.b) - Math.max(a.t, c.t);
      if (w > 1 && h > 1) overlaps.push({ a: a.name, b: c.name, w: Math.round(w), h: Math.round(h), ra: [a.l, a.t, a.r, a.b].map(Math.round), rb: [c.l, c.t, c.r, c.b].map(Math.round) });
    }
  }
  return { count: boxes.length, overlaps, clipped: clipped.map((x) => ({ name: x.name, r: [x.l, x.t, x.r, x.b].map(Math.round) })) };
}

async function audit(browser, view, size) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: !!size.touch, isMobile: !!size.touch });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(base);
    await page.evaluate((role) => {
      for (const [k, v] of Object.entries({ tips: { soldier: 1, commander: 1 }, role, team: 'auto', size: 3, nolock: true })) localStorage.setItem(`starfall.${k}`, JSON.stringify(v));
    }, view);
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(2500);
    if (view === 'soldier') {
      await page.keyboard.press('Space');
      await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 2; i++) m.tick(0.05); });
      await fastForward(page, 100);
      for (let i = 0; i < 6 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
      await page.waitForFunction(() => window.starfall.game.mode === 'soldier', null, { timeout: 15000 });
    } else {
      await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 2; i++) m.tick(0.05); });
      await fastForward(page, 100);
    }
    await page.waitForTimeout(800);
    const notes = await page.evaluate(forceOpen, view);
    await page.waitForTimeout(700);
    const res = await page.evaluate(measure);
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
    for (const o of r.overlaps) console.log(`  [${r.view} ${r.size}] ${o.a} x ${o.b}: ${o.w}x${o.h}px  ${JSON.stringify(o.ra)} / ${JSON.stringify(o.rb)}`);
    for (const c of r.clipped) console.log(`  [${r.view} ${r.size}] ${c.name} clipped by the viewport: ${JSON.stringify(c.r)}`);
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
