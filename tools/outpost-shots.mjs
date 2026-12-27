// The abandoned outposts in the real game, for art passes: each one from outside, from inside and from above.
//
//   node tools/outpost-shots.mjs --out <dir> [--ids 0,1,2] [--views out,gate,yard,tower,high] [--seed 1000] [--quality high] [--port 3290]
//
// Outposts come in mirrored pairs, so the first half of the list shows every design on the map.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const out = path.resolve(opt('out', 'smoke-out/outposts')), port = Number(opt('port', 3290)), ids = opt('ids', '0,1,2').split(',').map(Number);
const views = opt('views', 'out,gate,yard,tower,high').split(',');
mkdirSync(out, { recursive: true });

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://localhost:${port}`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
page.on('pageerror', (e) => { console.error('page error:', e.stack || e.message); process.exit(1); });
await page.addInitScript(([q, seed]) => {
  const set = (k, v) => localStorage.setItem(`starfall.${k}`, JSON.stringify(v));
  set('tips', { soldier: 1, commander: 1 }); set('role', 'soldier'); set('team', 0); set('size', 5); set('nolock', true); set('soloSeed', seed);
  localStorage.setItem('starfall.quality', q);
}, [opt('quality', 'high'), Number(opt('seed', 1000))]);
await page.goto(`http://localhost:${port}/?solo&nofog`);
await page.waitForFunction(() => {
  const g = window.starfall?.game; if (!g?.net?.match?.players?.size || !g.structures.size) return false;
  g.post.realRender ||= g.post.render; g.post.render = () => {}; return true;
}, null, { timeout: 180000, polling: 50 });
const frames = (n) => page.evaluate((k) => new Promise((res) => { const f = () => (k-- > 0 ? requestAnimationFrame(f) : res()); f(); }), n);
await page.evaluate(() => {
  const st = document.createElement('style'); st.textContent = '#hud,#hud *, body > :not(canvas):not(script){visibility:hidden!important}'; document.head.append(st);
  const g = window.starfall.game; window.__v = null;
  g.spectate = (cam) => { const v = window.__v; if (!v) return; cam.position.set(...v.p); cam.lookAt(...v.l); cam.fov = v.fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); };
});
for (const id of ids) for (const view of views) {
  const info = await page.evaluate(([id, view]) => {
    const g = window.starfall.game, o = g.map.outposts[id], y = g.terrain.heightAt(o.x, o.z), at = (x, z, h) => [x, g.terrain.heightAt(x, z) + h, z];
    for (const b of [...g.bodies.values(), { character: g.myBody }]) b.character.group.traverse((k) => k.layers.disableAll());
    const t = o.pieces.find((p) => p.k === 'tower'), tx = t.x - o.x, tz = t.z - o.z, tl = Math.hypot(tx, tz), ux = tx / tl, uz = tz / tl;
    const polar = (deg, r) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [o.x + (ux * c - uz * s) * r, o.z + (ux * s + uz * c) * r]; };
    // a yard view stands in the freest spot inside the walls
    const free = (x, z) => Math.min(...o.pieces.map((p) => { const dx = x - p.x, dz = z - p.z, c = Math.cos(p.yaw), s = Math.sin(p.yaw); return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - p.hx), Math.max(0, Math.abs(dx * s + dz * c) - p.hz)); }));
    let best = [0, o.x, o.z];
    for (let i = 0; i < 24; i++) for (const r of [3, 6, 8]) { const [x, z] = polar(i * 15, r), f = free(x, z) - (o.pieces.some((p) => p.bld && Math.hypot(x - p.bld.x, z - p.bld.z) < Math.max(p.bld.W, p.bld.D) / 2 + 0.5) ? 99 : 0); if (f > best[0]) best = [f, x, z]; }
    const V = {
      out: () => ({ p: at(...polar(150, 31), 2.4), l: [o.x, y + 2.6, o.z], fov: 55 }),
      gate: () => ({ p: at(...polar(60, 27), 1.8), l: [o.x, y + 2.8, o.z], fov: 60 }),
      yard: () => ({ p: at(best[1], best[2], 1.8), l: [o.x * 2 - best[1], y + 2.2, o.z * 2 - best[2]], fov: 75 }),
      tower: () => ({ p: at(...polar(25, 25), 3), l: [t.x, y + 3, t.z], fov: 45 }),
      high: () => ({ p: [polar(200, 30)[0], y + 32, polar(200, 30)[1]], l: [o.x, y, o.z], fov: 50 }),
    };
    window.__v = V[view]();
    let n = 0, tris = 0;
    g.scene.getObjectByName('outposts').traverse((m) => { if (m.isMesh) { n++; tris += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3 * (m.count ?? 1); } });
    return `${g.map.outposts.map((q) => q.pair).join("")} seed ${g.map.seed} | ${n} meshes, ${Math.round(tris)} triangles`;
  }, [id, view]);
  await frames(20);
  await page.evaluate(() => { const p = window.starfall.game.post; p.render = p.realRender; }); await frames(3);
  await page.evaluate(() => { window.starfall.game.post.render = () => {}; });
  await page.screenshot({ path: path.join(out, `outpost${id}-${view}.png`), timeout: 120000 });
  console.log(id, view, info);
}
await browser.close(); process.exit(0);
