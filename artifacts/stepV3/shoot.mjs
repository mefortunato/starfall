// V.3 legibility harness. node artifacts/stepV3/shoot.mjs --tag before|after --port 3291
// For each Vey type at 8/30/80 m: a screenshot with the alien (<type>-<d>m.png) and one without it from the
// same camera (_bg-<type>-<d>m.png). analyze.py diffs them to get the alien's pixels and compares those with the
// ground around them. Also saves a target-frame and a minimap shot per type (ui-*.png).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const tag = opt('tag', 'after'), port = Number(opt('port', 3291));
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const out = path.join(root, 'artifacts/stepV3', tag);
mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://localhost:${port}`)).ok) break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 500)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`http://localhost:${port}`);
await page.evaluate(() => { for (const [k, v] of Object.entries({ role: 'soldier', team: 'auto', size: 3, nolock: true })) localStorage.setItem(`starfall.${k}`, JSON.stringify(v)); });
await page.goto(`http://localhost:${port}/?solo`);
await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
await page.waitForTimeout(3000);
await page.keyboard.press('Space');
await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 40; i++) m.tick(0.05); });
// freeze the real-time sim (we step it by hand), take over the camera
await page.evaluate(() => {
  const g = window.starfall.game, m = g.net.match;
  window.__tick = m.tick.bind(m);
  m.tick = () => {};
  window.__cam = null;
  const tr = g.scene.getObjectByName('trees'); if (tr) tr.visible = false; // clean sightlines for the measurement
  const orig = g.soldier.camera.bind(g.soldier);
  g.soldier.camera = (cam, dt) => { orig(cam, dt); if (window.__cam) { const c = window.__cam; cam.position.set(c.px, c.py, c.pz); cam.lookAt(c.tx, c.ty, c.tz); } };
});
const hud = (v) => page.evaluate((vis) => { const e = document.getElementById('hud'); if (e) e.style.visibility = vis; }, v);
const types = ['skitter', 'spitter', 'carapace', 'broodmother', 'tyrant'];
const dists = [8, 30, 80];
const chest = { skitter: 0.4, spitter: 1.4, carapace: 1.0, broodmother: 1.4, tyrant: 2.5 };
// A wide-open grass site (meadow weight high, no city ground, flat 100 m in every heading), found once and reused.
const base = await page.evaluate(() => {
  const m = window.starfall.game.net.match, T = m.terrain, R = m.map.radius;
  let best = null;
  for (let x = -R + 120; x < R - 120; x += 30) for (let z = -R + 120; z < R - 120; z += 30) {
    if (T.cityInfluence(x, z)) continue;
    const w = T.weights(x, z);
    if (w.plains < 0.9) continue;
    const y0 = T.heightAt(x, z);
    let dev = 0, bad = false;
    for (let k = 0; k < 16 && !bad; k++) for (let r = 10; r <= 100; r += 15) {
      const px = x + Math.cos(k * 0.3927) * r, pz = z + Math.sin(k * 0.3927) * r;
      if (T.cityInfluence(px, pz)) { bad = true; break; }
      dev = Math.max(dev, Math.abs(T.heightAt(px, pz) - y0));
    }
    if (bad || y0 < 1) continue;
    if (!best || dev < best.dev) best = { x, z, dev };
  }
  return best;
});
console.log('site', JSON.stringify(base));
const shot = async (name) => { await page.waitForTimeout(500); await page.screenshot({ path: path.join(out, name + '.png') }); };
await hud('hidden');
for (const type of types) for (const d of dists) {
  await page.evaluate(({ type, d, base, chest }) => {
    const g = window.starfall.game, m = g.net.match;
    let best = null;
    for (let k = 0; k < 48; k++) { // flattest, most open line of sight in 48 headings
      const a = k / 48 * Math.PI * 2, ax = base.x, az = base.z;
      const cx = ax + Math.cos(a) * d, cz = az + Math.sin(a) * d;
      const hy = m.terrain.heightAt(ax, az), cy = m.terrain.heightAt(cx, cz);
      let maxh = 0;
      for (let s = 0; s <= 12; s++) { const x = ax + (cx - ax) * s / 12, z = az + (cz - az) * s / 12; maxh = Math.max(maxh, Math.abs(m.terrain.heightAt(x, z) - (hy + (cy - hy) * s / 12))); }
      const score = maxh + Math.abs(hy - cy) * 0.5;
      if (!best || score < best.score) best = { score, ax, az, cx, cz, a };
    }
    const ay = m.terrain.heightAt(best.ax, best.az), cy = m.terrain.heightAt(best.cx, best.cz);
    const al = m.aliens.spawn(type, best.ax, best.az);
    al.yaw = Math.atan2(best.cx - best.ax, best.cz - best.az) + 1.2; // three-quarter view
    window.__alien = al;
    window.__cam = { px: best.cx, py: cy + 1.7, pz: best.cz, tx: best.ax, ty: ay + chest, tz: best.az };
    window.__tick(0.001);
  }, { type, d, base, chest: chest[type] });
  await shot(`${type}-${d}m`);
  await page.evaluate(() => { const m = window.starfall.game.net.match; m.aliens.despawn(window.__alien); window.__tick(0.001); });
  await shot(`_bg-${type}-${d}m`);
}
// UI: target frame + minimap with the alien 12 m in front, HUD visible
await hud('visible');
for (const type of types) {
  await page.evaluate(({ type, base }) => {
    const g = window.starfall.game, m = g.net.match;
    const me = m.players.get(g.myId);
    me.pos.x = base.x; me.pos.z = base.z; me.pos.y = m.terrain.heightAt(base.x, base.z) + 0.2;
    const ax = me.pos.x + 12, az = me.pos.z, ay = m.terrain.heightAt(ax, az);
    const al = m.aliens.spawn(type, ax, az);
    window.__alien = al;
    window.__cam = { px: me.pos.x, py: me.pos.y + 1.7, pz: me.pos.z, tx: ax, ty: ay + 1, tz: az };
    me.target = al.id; g.target = al.id;
    g.net.send({ t: 'target', id: al.id });
    window.__tick(0.001);
  }, { type, base });
  await shot(`ui-${type}`);
  await page.evaluate(() => { const m = window.starfall.game.net.match; m.aliens.despawn(window.__alien); window.__tick(0.001); });
}
// nests: home mound and the lair at 15 m and 60 m, alive and dead (client-side view swap, the sim is not touched)
await hud('hidden');
const nestShots = [['home', 'n0'], ['lair', 'n6']];
for (const [kind, id] of nestShots) for (const d of [15, 60]) for (const alive of [true, false]) {
  await page.evaluate(async ({ id, d, alive }) => {
    const g = window.starfall.game, m = g.net.match;
    const mod = await import('/src/aliens-view.js');
    let root = null;
    g.scene.traverse((o) => { if (o.userData?.tilt && !root) { /* collect all, pick by position below */ } });
    const roots = []; g.scene.traverse((o) => { if (o.userData?.tilt) roots.push(o); });
    const nest = m.map.nests.find((n) => n.id === id);
    root = roots.sort((p, q) => Math.hypot(p.position.x - nest.x, p.position.z - nest.z) - Math.hypot(q.position.x - nest.x, q.position.z - nest.z))[0];
    mod.setNestLook(root, alive);
    const ang = 0.6, cx = nest.x + Math.cos(ang) * d, cz = nest.z + Math.sin(ang) * d;
    window.__cam = { px: cx, py: m.terrain.heightAt(cx, cz) + 1.7, pz: cz, tx: nest.x, ty: m.terrain.heightAt(nest.x, nest.z) + 2.5, tz: nest.z };
    window.__tick(0.001);
  }, { id, d, alive });
  await shot(`nest-${kind}-${d}m-${alive ? 'alive' : 'dead'}`);
}
await browser.close();
server.kill();
console.log('done', tag);
