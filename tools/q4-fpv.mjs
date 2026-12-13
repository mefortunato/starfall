// Q.4: first-person screenshots of the soldier's arms in the real game, per race and weapon (artifacts/stepQ4/fpv-<race>.png).
// Usage: node tools/q4-fpv.mjs [--port 3528] [--out artifacts/stepQ4] [--races terran,graven,lumen,kestrel] [--team 0|1]
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const port = Number(opt('port', 3528)), out = path.resolve(root, opt('out', 'artifacts/stepQ4'));
const races = opt('races', 'terran,graven,lumen,kestrel').split(',');
const team = opt('team', 'auto');
const base = `http://localhost:${port}`;
const req = createRequire(import.meta.url);
let pw; try { pw = req('playwright'); } catch { pw = req(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 500)); }
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const race of races) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(base);
  await page.evaluate(([race, team]) => {
    for (const [k, v] of Object.entries({ tips: { soldier: 1, commander: 1 }, role: 'soldier', team, size: 3, nolock: true, race })) localStorage.setItem(`starfall.${k}`, JSON.stringify(v));
    localStorage.setItem('starfall.race', race);
  }, [race, team === 'auto' ? 'auto' : Number(team)]);
  await page.goto(`${base}/?solo`);
  await page.waitForFunction(() => { const g = window.starfall?.game; return !!(g && g.myId != null && g.mode === 'dead'); }, null, { timeout: 90000 });
  await page.keyboard.press('Space');
  await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 100 && !m.over; i++) m.tick(0.05); });
  for (let i = 0; i < 8 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
  await page.evaluate(() => { const r = window.starfall.game.soldier.rig; r.force1p = true; document.querySelectorAll('.hud, #hud').forEach((e) => { e.style.visibility = 'hidden'; }); });
  await page.waitForTimeout(1500);
  for (const w of ['carbine', 'pistol', 'blade']) {
    await page.evaluate((w) => { const vm = window.starfall.game.soldier.viewModel; vm.setWeapon ||= vm.set; vm.set = vm.setWeapon; vm.set(w); vm.set = () => {}; vm.swapFix = true; }, w);   // (the game would put its own weapon back every frame)
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(out, `fpv-${race}-${w}.png`) });
  }
  await page.close();
  console.log('fpv', race, await Promise.resolve(team));
}
await browser.close();
server.kill();
