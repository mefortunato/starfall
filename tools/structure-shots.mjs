// Portraits of structure models in the real game: its light, materials and post effects, on the Aurex base's paving. For art passes.
//
//   node tools/structure-shots.mjs --out <dir> [--team 0] [--types armory,siege] [--back] [--tier 3] [--quality high] [--port 3290]
//
// One picture per type, framed by the model's size. Cloud sessions draw in software: judge looks, not speed.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { STRUCTURE_IDS, STRUCTURES } from '../shared/game/data.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const out = path.resolve(opt('out', 'smoke-out/structures')), port = Number(opt('port', 3290)), team = Number(opt('team', 0));
const types = opt('types', '').split(',').filter(Boolean), back = args.includes('--back');
const tier = Number(opt('tier', 1)); // the stronghold's tier (stronghold-tiers.js)
mkdirSync(out, { recursive: true });

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://localhost:${port}`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
page.on('pageerror', (e) => { console.error('page error:', e.stack || e.message); process.exit(1); });
await page.addInitScript((q) => {
  const set = (k, v) => localStorage.setItem(`starfall.${k}`, JSON.stringify(v));
  set('tips', { soldier: 1, commander: 1 }); set('role', 'soldier'); set('team', 0); set('size', 5); set('nolock', true); set('soloSeed', 1000);
  localStorage.setItem('starfall.quality', q);
}, opt('quality', 'high'));
await page.goto(`http://localhost:${port}/?solo&nofog`);
await page.waitForFunction(() => {
  const g = window.starfall?.game; if (!g?.net?.match?.players?.size || !g.structures.size) return false;
  g.post.realRender ||= g.post.render; g.post.render = () => {}; return true;
}, null, { timeout: 180000, polling: 50 });
const frames = (n) => page.evaluate((k) => new Promise((res) => { const f = () => (k-- > 0 ? requestAnimationFrame(f) : res()); f(); }), n);
await page.evaluate(async () => {
  const st = document.createElement('style'); st.textContent = '#hud,#hud *, body > :not(canvas):not(script){visibility:hidden!important}'; document.head.append(st);
  const g = window.starfall.game; window.__v = null;
  g.spectate = (cam) => { const v = window.__v; if (!v) return; cam.position.set(...v.p); cam.lookAt(...v.l); cam.fov = 50; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); };
  window.__build = (await import('/src/structures.js')).buildModel;
  window.__dress = (await import('/src/stronghold-tiers.js')).tierDressing;
});
for (const type of types.length ? types : STRUCTURE_IDS) {
  const info = await page.evaluate(([type, team, back, h, radius, tier]) => {
    const g = window.starfall.game, [a, b] = g.map.bases, len = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / len, uz = (b.z - a.z) / len;
    if (window.__m) { g.scene.remove(window.__m.group); window.__m.dispose(); }
    const m = window.__m = window.__build(type, team), R = Math.max(radius, h * 0.62);
    // the model stands where the base's own stronghold does (hidden)
    for (const s of g.structures.values()) s.view.group.visible = false;
    for (const o of [...g.bodies.values(), { character: g.myBody }]) o.character.group.traverse((k) => k.layers.disableAll());
    const yaw = Math.atan2(ux, uz), x = a.x, z = a.z, y = g.terrain.heightAt(x, z);
    const extra = type === 'stronghold' ? window.__dress(team ? 'unbound' : 'aurex', tier) : null;
    if (extra) { extra.update(0.5, 1.3); m.group.add(extra.group); }
    m.group.position.set(x, y + 0.02, z); m.group.rotation.y = yaw; g.scene.add(m.group); m.update(0.5, 1.3);
    const ang = yaw + (back ? Math.PI - 0.6 : 0.62), d = R * 2.2 + 2;
    window.__v = { p: [x + Math.sin(ang) * d, y + Math.max(1.9, h * 0.42), z + Math.cos(ang) * d], l: [x, y + h * 0.5, z] };
    let tris = 0, meshes = 0; m.group.traverse((o) => { if (o.isMesh) { meshes++; tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; } });
    return `${meshes} meshes, ${Math.round(tris)} triangles`;
  }, [type, team, back, Math.max(...STRUCTURES[type].solids.map((s) => s.h)) * (type === 'stronghold' && args.includes('--tier') ? 1.6 : 1), STRUCTURES[type].radius, tier]);
  await frames(20);
  await page.evaluate(() => { const p = window.starfall.game.post; p.render = p.realRender; }); await frames(3);
  await page.evaluate(() => { window.starfall.game.post.render = () => {}; });
  await page.screenshot({ path: path.join(out, `${team ? 'unbound' : 'aurex'}-${type}${tier > 1 ? `-t${tier}` : ''}${back ? '-back' : ''}.png`), timeout: 120000 });
  console.log(type, info);
}
await browser.close(); process.exit(0);
