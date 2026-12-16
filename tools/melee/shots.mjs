#!/usr/bin/env node
// Q.9 before/after: drives the real client in headless Chromium (software GL). For each held weapon it takes a first-person
// screenshot (the real view model in a solo match) and a third-person contact sheet (old race model and the Quaternius qchar
// character, side and front, built in the page from the game's own Character and gunModel), plus a tier sheet.
// "before" = `?procmelee` (procedural melee weapons), "after" = the melee kit. Also prints triangle counts per gun.
//   NODE_PATH=<dir with playwright> node tools/melee/shots.mjs [--port 6320] [--out artifacts/stepQ9] [--modes before,after]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', 6320)), out = path.resolve(arg('out', 'artifacts/stepQ9'));
const WEAPONS = ['blade', 'arcblade', 'breaker'];
fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');
const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(port), FEEDBACK_DIR: fs.mkdtempSync('/tmp/melee-') }, stdio: 'ignore' });
process.on('exit', () => server.kill());
const base = `http://localhost:${port}/`;
for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) break; } catch { /* wait */ } await new Promise((r) => setTimeout(r, 500)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const report = {};

for (const mode of arg('modes', 'before,after').split(',')) {
  const flag = mode === 'before' ? '&procmelee' : '';
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base);
  await page.evaluate(() => {
    localStorage.setItem('starfall.tips', JSON.stringify({ soldier: 1, commander: 1 }));
    localStorage.setItem('starfall.role', JSON.stringify('soldier'));
    localStorage.setItem('starfall.quality', JSON.stringify('medium'));
    localStorage.setItem('starfall.nolock', 'true');
  });
  await page.goto(`${base}?solo${flag}`);
  await page.waitForFunction(() => window.starfall?.game?.net?.match, null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.keyboard.press('Space');
  for (let i = 0; i < 8 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
  await page.waitForTimeout(1500);
  await page.addStyleTag({ content: 'body > *:not(#game):not(script):not(#sheet) { visibility: hidden !important; }' });
  await page.evaluate(() => { const g = window.starfall.game; g.soldier.rig.zoomTarget = g.soldier.rig.dist = 0; });
  // First person: hold each weapon (tiers 1 and 5 for the first two).
  for (const [w, tier] of [...WEAPONS.map((x) => [x, 1]), ...WEAPONS.map((x) => [x, 4]), ['arcblade', 5]]) {
    await page.evaluate(({ w, tier }) => { const vm = window.starfall.game.soldier.viewModel; vm.tier = tier; vm.weapon = null; vm.set(w); vm.switchT = 0; }, { w, tier });
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(out, `${mode}-fp-${w}${tier > 1 ? `-t${tier}` : ''}.png`) });
    if (tier === 1) {   // and a frame in the middle of a swing
      await page.evaluate(() => { const vm = window.starfall.game.soldier.viewModel; vm.swing(false); vm.update(0.07, 0, true); });
      await page.waitForTimeout(60);
      await page.screenshot({ path: path.join(out, `${mode}-fp-${w}-swing.png`) });
      await page.waitForTimeout(500);
    }
  }
  // Third person sheets: the game's own Character (terran) and the qchar, side then front, built in the page (client/src/gun-sheet.js).
  const sheets = [['old-side', { q: false, view: 'side' }], ['old-front', { q: false, view: 'front' }], ['q-side', { q: true, view: 'side' }], ['q-front', { q: true, view: 'front' }],
    ['tier5-old-side', { q: false, view: 'side', tier: 5 }], ['tier4-old-side', { q: false, view: 'side', tier: 4 }], ['unbound-old-side', { q: false, view: 'side', team: 1 }]];
  for (const [name, o] of sheets) {
    const url = await page.evaluate(async (o) => (await import('/src/gun-sheet.js')).gunSheet(o), { weapons: WEAPONS, ...o });
    fs.writeFileSync(path.join(out, `${mode}-tp-${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
  }
  const tris = await page.evaluate(async (weapons) => {
    const { gunModel } = await import('/src/viewmodel.js');
    const res = {};
    for (const w of weapons) for (const t of [1, 4]) { const g = gunModel(w, 0, t); let n = 0; g.traverse((o) => { if (o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); res[`${w}@${t}`] = Math.round(n); }
    return res;
  }, WEAPONS);
  const sheet = tris;
  report[mode] = { errors, sheet };
  await page.close();
}
console.log(JSON.stringify(report, null, 1));
await browser.close();
server.kill();
