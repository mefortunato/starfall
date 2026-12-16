#!/usr/bin/env node
// Q.11 before/after: drives the real client in headless Chromium (software GL) and photographs two outposts from outside the
// walls and from a doorway, plus a high view of one, with renderer.info numbers. "before" = `?procvillage` (the procedural
// outposts), "after" = the Medieval Village MegaKit.
//   node tools/village/shots.mjs [--port 6320] [--out artifacts/stepQ11] [--modes before,after] [--seed 7] [--quality medium]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', 6320)), out = path.resolve(arg('out', 'artifacts/stepQ11'));
const quality = arg('quality', 'medium'), seed = arg('seed', '');
fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');
const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(port), FEEDBACK_DIR: fs.mkdtempSync('/tmp/village-') }, stdio: 'ignore' });
process.on('exit', () => server.kill());
const base = `http://localhost:${port}/`;
for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) break; } catch { /* wait */ } await new Promise((r) => setTimeout(r, 500)); }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = {};
for (const mode of arg('modes', 'before,after').split(',')) {
  const flag = mode === 'before' ? '&procvillage' : '';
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
  await page.goto(`${base}?solo${seed ? `&seed=${seed}` : ''}${flag}`);
  await page.waitForFunction(() => window.starfall?.game?.net?.match, null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.keyboard.press('Space');
  for (let i = 0; i < 8 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
  await page.waitForTimeout(1500);
  await page.addStyleTag({ content: 'body > *:not(#game):not(script) { visibility: hidden !important; }' });
  const stand = (x, y, z, lookX, lookY, lookZ) => page.evaluate(async ({ x, y, z, lookX, lookY, lookZ }) => {
    const g = window.starfall.game, me = g.net.match.players.get(g.myId);
    g.soldier.rig.zoomTarget = g.soldier.rig.dist = 0;
    const h = g.terrain?.heightAt?.(x, z) ?? g.world.terrain.heightAt(x, z);
    me.pos.x = x; me.pos.z = z; me.pos.y = h + 0.1 + y; me.vel.x = me.vel.y = me.vel.z = 0;
    g.soldier.pos.set(x, h + 0.2 + y, z);
    g.soldier.yaw = Math.atan2(-(lookX - x), -(lookZ - z));
    g.soldier.pitch = Math.atan2(lookY - (h + 1.7 + y), Math.hypot(lookX - x, lookZ - z));
    me.hp = me.maxHp = 99999; me.lastHurt = -99;
    await new Promise((r) => setTimeout(r, 3000));
    return h;
  }, { x, y, z, lookX, lookY, lookZ });
  const measure = () => page.evaluate(async () => {
    const r = window.starfall.game.renderer;
    return { calls: r.info.render.calls, triangles: r.info.render.triangles };
  });
  const R = { errors };
  R.outpostsStatic = await page.evaluate(() => {
    const grp = window.starfall.game.scene.getObjectByName('outposts');
    let meshes = 0, tris = 0, village = 0;
    const per = {};
    grp.traverse((o) => {
      if (!o.isMesh || o.name?.startsWith('outpost-tufts')) return;
      meshes++;
      const gm = o.geometry, t = (gm.index ? gm.index.count : gm.attributes.position.count) / 3;
      tris += t * (o.isInstancedMesh ? o.count : 1);
      if (o.name === 'kit:village') village++;
    });
    return { meshes, villageMeshes: village, triangles: Math.round(tris), outposts: window.starfall.game.map.outposts.length };
  });
  const outposts = await page.evaluate(() => window.starfall.game.map.outposts.map((o) => ({ id: o.id, x: o.x, z: o.z, doors: o.pieces.filter((p) => p.door).map((p) => [p.x, p.z, p.yaw, p.door.dx]), blds: o.pieces.filter((p) => p.bld).map((p) => [p.bld.x, p.bld.z]) })));
  for (const oi of [0, 1]) {
    const o = outposts[oi] ?? outposts[0];
    R[`outpost${oi + 1}`] = o.id;
    const L = Math.hypot(o.x, o.z) || 1, ux = o.x / L, uz = o.z / L;
    // outside, 26 m back from the centre along the map-centre side, looking at the middle
    await stand(o.x - ux * 28, 2.5, o.z - uz * 28, o.x, 2, o.z);
    R[`front${oi + 1}`] = await measure();
    await page.screenshot({ path: path.join(out, `${mode}-outpost${oi + 1}-front.png`) });
    // high view across the compound
    await stand(o.x + uz * 24, 12, o.z - ux * 24, o.x, 0, o.z);
    await page.screenshot({ path: path.join(out, `${mode}-outpost${oi + 1}-high.png`) });
    // at a doorway, looking in (after only: before has no doors)
    if (o.doors.length) {
      const [dx, dz, yaw] = o.doors[0];
      const nx = Math.sin(yaw), nz = Math.cos(yaw);
      await stand(dx + nx * 6, 0, dz + nz * 6, dx - nx * 2, 1.4, dz - nz * 2);
      await page.screenshot({ path: path.join(out, `${mode}-outpost${oi + 1}-door.png`) });
    }
  }
  results[mode] = R;
  await page.close();
}
await browser.close();
server.kill();
fs.writeFileSync(path.join(out, `bench-${quality}.json`), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
