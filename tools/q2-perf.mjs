// Q.2: draw calls and triangles of a 10-soldier solo match (5 v 5, me in third person among them) with the old soldier (?oldchar) and
// the Quaternius soldier (default). All other soldiers are put in a ring in front of the player; numbers are the renderer's counts
// for one whole frame (shadow and post passes included), the median of 30 frames (game.budget.stats()).
// Usage: node tools/q2-perf.mjs [--port 3527] [--out artifacts/stepQ2/perf.json] [--quality high|medium|low]
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const port = Number(opt('port', 3527));
const outFile = path.resolve(root, opt('out', 'artifacts/stepQ2/perf.json'));
const base = `http://localhost:${port}`;
const req = createRequire(import.meta.url);
let pw; try { pw = req('playwright'); } catch { pw = req(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 500)); }
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function measure(query, quality) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(base);
  await page.evaluate(([q]) => {
    for (const [k, v] of Object.entries({ tips: { soldier: 1, commander: 1 }, role: 'soldier', team: 'auto', size: 5, nolock: true, race: 'terran' })) localStorage.setItem(`starfall.${k}`, JSON.stringify(v));
    localStorage.setItem('starfall.race', 'terran');
    if (q) localStorage.setItem('starfall.quality', q);
  }, [quality]);
  await page.goto(`${base}/?solo${query}`);
  await page.waitForFunction(() => { const g = window.starfall?.game; return !!(g && g.myId != null && g.net?.match?.players?.get(g.myId) && g.mode === 'dead'); }, null, { timeout: 90000 });
  await page.keyboard.press('Space');
  await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 100 && !m.over; i++) m.tick(0.05); });
  for (let i = 0; i < 8 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
  await page.waitForFunction(() => window.starfall.game.mode === 'soldier', null, { timeout: 30000 });
  // a ring of the other nine soldiers in front of the player, then a second for the snapshots to arrive
  await page.evaluate(() => {
    const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
    const others = [...m.players.values()].filter((p) => p.id !== me.id && p.role === 'soldier' && p.alive);
    const yaw = g.soldier.yaw;
    others.forEach((p, i) => {
      const a = yaw + Math.PI + (i - others.length / 2) * 0.28, d = 9 + (i % 3) * 3;
      p.pos.x = me.pos.x + Math.sin(a) * d * -1; p.pos.z = me.pos.z + Math.cos(a) * d * -1;
      p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z) + 0.1; p.vel && (p.vel.x = p.vel.z = 0);
      p.bot = null;
    });
    window.__others = others.length;
  });
  await page.waitForTimeout(6000);   // models load, snapshots arrive
  const samples = [];
  for (let i = 0; i < 30; i++) { samples.push(await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => { const s = window.starfall.game.budget.stats(); r({ calls: s.calls, triangles: s.triangles, geometries: s.geometries }); }))))); }
  const info = await page.evaluate(() => {
    const g = window.starfall.game, bodies = [...g.bodies.values()];
    let skinned = 0, meshes = 0;
    for (const b of bodies) b.character.group.traverse((o) => { if (o.isSkinnedMesh) skinned++; if (o.isMesh) meshes++; });
    return { bodies: bodies.length, visible: bodies.filter((b) => b.character.group.visible).length, skinned, meshes, q: bodies.filter((b) => b.character.q).length, others: window.__others };
  });
  await page.screenshot({ path: path.join(path.dirname(outFile), `perf-${query ? 'old' : 'new'}.png`) });
  await ctx.close();
  const med = (k) => samples.map((s) => s[k]).sort((a, b) => a - b)[Math.floor(samples.length / 2)];
  return { ...info, calls: med('calls'), triangles: med('triangles'), geometries: med('geometries') };
}
const quality = opt('quality', null);
const res = { old: await measure('&oldchar', quality), new: await measure('', quality) };
console.log(JSON.stringify(res, null, 1));
fs.writeFileSync(outFile, JSON.stringify(res, null, 1));
await browser.close();
server.kill();
