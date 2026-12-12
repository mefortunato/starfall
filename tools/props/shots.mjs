#!/usr/bin/env node
// Q.10 before/after: drives the real client in headless Chromium (software GL), takes screenshots of an outpost ("camp"), loot
// crates, a deployed mine with a grenade, stim and repair, and the city asset gallery, and records renderer.info numbers.
// "before" = `?procprops` (procedural props), "after" = the Essentials Kit.
//   NODE_PATH=<dir with playwright> node tools/props/shots.mjs [--port 6310] [--out artifacts/stepQ10] [--modes before,after] [--quality medium]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', 6310)), out = path.resolve(arg('out', 'artifacts/stepQ10'));
const quality = arg('quality', 'medium');
fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');
const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(port), FEEDBACK_DIR: fs.mkdtempSync('/tmp/props-') }, stdio: 'ignore' });
process.on('exit', () => server.kill());
const base = `http://localhost:${port}/`;
for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) break; } catch { /* wait */ } await new Promise((r) => setTimeout(r, 500)); }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = {};
for (const mode of arg('modes', 'before,after').split(',')) {
  const flag = mode === 'before' ? '&procprops' : '';
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  await page.goto(base);
  await page.evaluate((q) => {
    localStorage.setItem('starfall.tips', JSON.stringify({ soldier: 1, commander: 1 }));
    localStorage.setItem('starfall.role', JSON.stringify('soldier'));
    localStorage.setItem('starfall.quality', q);
    localStorage.setItem('starfall.nolock', 'true');
  }, quality);
  await page.goto(`${base}?solo${flag}`);
  await page.waitForFunction(() => window.starfall?.game?.net?.match, null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.keyboard.press('Space');
  for (let i = 0; i < 8 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
  await page.waitForTimeout(1500);
  await page.addStyleTag({ content: 'body > *:not(#game):not(script) { visibility: hidden !important; }' });
  const stand = (x, z, lookX, lookZ, pitch = -0.12) => page.evaluate(async ({ x, z, lookX, lookZ, pitch }) => {
    const g = window.starfall.game, me = g.net.match.players.get(g.myId);
    g.soldier.rig.zoomTarget = g.soldier.rig.dist = 0;   // first person
    const h = g.terrain?.heightAt?.(x, z) ?? g.world.terrain.heightAt(x, z);
    me.pos.x = x; me.pos.z = z; me.pos.y = h + 0.1; me.vel.x = me.vel.y = me.vel.z = 0;
    g.soldier.pos.set(x, h + 0.2, z);
    g.soldier.yaw = Math.atan2(-(lookX - x), -(lookZ - z)); g.soldier.pitch = pitch;
    me.hp = me.maxHp = 99999; me.lastHurt = -99;
    await new Promise((r) => setTimeout(r, 3500));
    return h;
  }, { x, z, lookX, lookZ, pitch });
  const measure = () => page.evaluate(async () => {
    const r = window.starfall.game.renderer;
    const frames = [];
    let last = performance.now();
    await new Promise((res) => { let n = 0; const f = () => { const now = performance.now(); frames.push(now - last); last = now; if (++n < 30) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
    frames.shift(); frames.sort((a, b) => a - b);
    return { calls: r.info.render.calls, triangles: r.info.render.triangles, medianMs: Math.round(frames[frames.length >> 1]) };
  });
  const shot = async (name) => { await page.screenshot({ path: path.join(out, `${mode}-${name}.png`) }); };
  const R = { errors };
  R.kit = await page.evaluate(() => { let n = 0; window.starfall.game.scene.traverse((o) => { if (o.name?.startsWith('kit:')) n++; }); return n; });

  // Static cost of every outpost (all of them, culled or not): meshes (about the draw calls) and triangles, deterministic.
  R.outpostsStatic = await page.evaluate(() => {
    const grp = window.starfall.game.scene.getObjectByName('outposts');
    let meshes = 0, tris = 0, kit = 0;
    grp.traverse((o) => {
      if (!o.isMesh || o.name?.startsWith('outpost-tufts')) return;
      meshes++;
      const gm = o.geometry, t = (gm.index ? gm.index.count : gm.attributes.position.count) / 3;
      tris += t * (o.isInstancedMesh ? o.count : 1);
      if (o.name === 'kit:props') kit++;
    });
    return { meshes, kitMeshes: kit, triangles: Math.round(tris) };
  });
  // ---- the camp: an outpost's crates, and its clearing dressing (the extras) looked at from inside
  const info = await page.evaluate(async () => {
    const g = window.starfall.game, { outpostExtras } = await import('/src/propkit-logic.js');
    const blocked = (o) => (x, z, pad) => o.pieces.some((p) => { const dx = x - p.x, dz = z - p.z, c = Math.cos(p.yaw), s = Math.sin(p.yaw); return Math.abs(dx * c - dz * s) < p.hx + pad && Math.abs(dx * s + dz * c) < p.hz + pad; });
    return g.map.outposts.map((o) => ({ id: o.id, x: o.x, z: o.z, crates: o.pieces.filter((p) => p.k === 'crate' && !p.y).map((p) => [p.x, p.z]), extras: outpostExtras(o, blocked(o)).map((e) => [e.x, e.z, e.name]) }));
  });
  for (const oi of [0, 1]) {
    const o = info[oi] ?? info[0], sfx = oi ? `-${oi + 1}` : '';
    R[`outpost${sfx}`] = { id: o.id, crates: o.crates.length, extras: o.extras };
    const away = (px, pz, d) => { const dx = px - o.x, dz = pz - o.z, l = Math.hypot(dx, dz) || 1; return [px + (dx / l) * d, pz + (dz / l) * d]; };
    const [cx, cz] = o.crates[0] ?? [o.x, o.z];
    let [sx, sz] = away(cx, cz, 4.5);
    await stand(sx, sz, cx, cz, -0.18);
    R[`camp${sfx}`] = await measure();
    await shot(`camp${sfx}`);
    const [ex, ez] = o.extras[0] ?? [o.x + 8, o.z];
    const k = 6 / Math.max(1, Math.hypot(o.x - ex, o.z - ez));
    [sx, sz] = [ex + (o.x - ex) * k, ez + (o.z - ez) * k];
    await stand(sx, sz, ex, ez, -0.2);
    R[`camp-dressing${sfx}`] = await measure();
    await shot(`camp-dressing${sfx}`);
  }
  const o = info[0];

  // ---- pickups and deployed items, 3.5 m in front of the player on flat ground near the outpost
  const px = o.x + 40, pz = o.z, h = await stand(px, pz, px + 10, pz + 0.3, -0.3);
  await page.evaluate(({ px, pz, h }) => {
    const g = window.starfall.game;
    const kinds = ['crate', 'kill', 'supply', 'backpack'];
    kinds.forEach((kind, i) => g.onMessage({ t: 'loot', id: 9100 + i, kind, x: px + 3.6, y: h, z: pz + (i - 1.5) * 1.5, items: [{ tier: 1 + i }] }));
    const until = (g.time ?? 0) + 600;
    g.onMessage({ t: 'ability', base: 'utility.mine', x: px + 2.2, y: h, z: pz - 2.6, until, p: g.myId, d: [1, 0, 0] });
    g.onMessage({ t: 'ability', base: 'utility.stim', x: px + 2.2, y: h, z: pz + 2.6, p: g.myId });
    g.effects.addProjectile({ id: 9200, kind: 'grenade', pos: [px + 2.4, h + 1.4, pz + 0.2], vel: [0.001, 0, 0.001], team: 0 });
  }, { px, pz, h });
  await page.waitForTimeout(600);
  R.pickups = await measure();
  await shot('pickups');
  await page.evaluate(({ px, pz, h }) => { window.starfall.game.onMessage({ t: 'ability', base: 'utility.repair', x: px + 2.2, y: h, z: pz + 1.4, p: window.starfall.game.myId }); }, { px, pz, h });
  await page.waitForTimeout(300);
  await shot('pickups-repair');
  results[mode] = R;
  await page.close();

  // ---- the city assets in the gallery
  for (const [name, hash] of [['stall', 'unbound/Market%20stall'], ['shack', 'unbound/Scrap%20shack'], ['gate', 'aurex/Gate'], ['pad', 'aurex/Landing%20pad%20%2B%20shuttle'], ['containers', 'unbound/Container%20home']]) {
    const gp = await browser.newPage({ viewport: { width: 1100, height: 700 } });
    await gp.goto(`${base}gallery.html${flag ? '?procprops' : ''}#${hash}`);
    await gp.waitForTimeout(3500);
    await gp.screenshot({ path: path.join(out, `${mode}-city-${name}.png`) });
    await gp.close();
  }
}
await browser.close();
server.kill();
fs.writeFileSync(path.join(out, `bench-${quality}.json`), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
