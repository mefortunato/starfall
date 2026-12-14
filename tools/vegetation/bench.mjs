#!/usr/bin/env node
// Q.6 / Q.6b before/after: drives the real client in headless Chromium (software GL), takes screenshots of a forest and a rock area
// and records renderer.info numbers and the frame time. "before" = `?procveg` (procedural trees and flora), "after" = the kit.
//   NODE_PATH=<dir with playwright> node tools/vegetation/bench.mjs [--port 6210] [--out artifacts/stepQ6]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', 6210)), out = path.resolve(arg('out', 'artifacts/stepQ6'));
const quality = arg('quality', 'medium');
fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');
const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(port), FEEDBACK_DIR: fs.mkdtempSync('/tmp/veg-') }, stdio: 'ignore' });
process.on('exit', () => server.kill());
const base = `http://localhost:${port}/`;
for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) break; } catch { /* wait */ } await new Promise((r) => setTimeout(r, 500)); }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = {};
for (const mode of arg('modes', 'before,after').split(',')) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base);
  await page.evaluate((q) => {
    localStorage.setItem('starfall.tips', JSON.stringify({ soldier: 1, commander: 1 }));
    localStorage.setItem('starfall.role', JSON.stringify('soldier'));
    localStorage.setItem('starfall.quality', q);
    localStorage.setItem('starfall.nolock', 'true');
  }, quality);
  await page.goto(`${base}?solo${mode === 'before' ? '&procveg' : ''}`);
  await page.waitForFunction(() => window.starfall?.game?.net?.match, null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.keyboard.press('Space');
  for (let i = 0; i < 8 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
  await page.waitForTimeout(1500);
  const spots = await page.evaluate(async () => {
    const g = window.starfall.game, w = g.world, t = g.terrain ?? w.terrain;
    // Find the grove-densest and the rockiest point near the middle of the map by sampling the real placement code.
    const best = { forest: { n: -1 }, rocks: { n: -1 }, meadow: { n: -1 } };
    for (let x = -400; x <= 400; x += 40) for (let z = -400; z <= 400; z += 40) {
      if (Math.hypot(x, z) > (t.arena?.radius ?? 600) - 120) continue;
      let trees = 0, rocks = 0, tufts = 0;
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const cx = Math.floor(x / 32) + dx, cz = Math.floor(z / 32) + dz;
        trees += w.trees.chunkTrees(cx, cz).length;
        const items = w.flora.chunkItems(cx, cz);
        rocks += items.filter((i) => i.kind >= 2).length;
        tufts += items.filter((i) => i.kind < 2).length;
      }
      // Meadow: open ground (few trees) with the most grass, bushes and flowers.
      const meadow = trees <= 2 ? tufts : -1;
      if (meadow > best.meadow.n) best.meadow = { n: meadow, x, z };
      if (trees > best.forest.n) best.forest = { n: trees, x, z };
      if (rocks > best.rocks.n) best.rocks = { n: rocks, x, z };
    }
    // Close-up: stand 9 m from the middle tree of the forest spot, to judge the models themselves (not part of the budget).
    const list = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) list.push(...w.trees.chunkTrees(Math.floor(best.forest.x / 32) + dx, Math.floor(best.forest.z / 32) + dz));
    list.sort((a, b) => Math.hypot(a.x - best.forest.x, a.z - best.forest.z) - Math.hypot(b.x - best.forest.x, b.z - best.forest.z));
    if (list[0]) best.closeup = { n: 0, x: list[0].x + 9, z: list[0].z, yaw: Math.PI / 2 };
    return best;
  });
  const shots = {};
  for (const [name, spot] of Object.entries(spots)) {
    shots[name] = await page.evaluate(async ({ x, z, yaw }) => {
      const g = window.starfall.game, me = g.net.match.players.get(g.myId);
      const h = g.terrain?.heightAt?.(x, z) ?? g.world.terrain.heightAt(x, z);
      me.pos.x = x; me.pos.z = z; me.pos.y = h + 0.1; me.vel.x = me.vel.y = me.vel.z = 0;
      g.soldier.pos.set(x, h + 0.2, z);
      if (yaw !== undefined) g.soldier.yaw = yaw;
      me.hp = me.maxHp = 99999; me.lastHurt = -99;
      await new Promise((r) => setTimeout(r, 3500));
      const r = g.renderer;
      const frames = [];
      let last = performance.now();
      await new Promise((res) => { let n = 0; const f = () => { const now = performance.now(); frames.push(now - last); last = now; if (++n < 40) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
      frames.shift();
      frames.sort((a, b) => a - b);
      const info = window.starfall.renderStats?.() ?? null;
      const parts = [];
      g.scene.traverse((o) => { if (o.isInstancedMesh && o.visible && o.count) { const gm = o.geometry; parts.push([o.name || o.parent?.name, o.count, Math.round((gm.index ? gm.index.count : gm.attributes.position.count) / 3 * o.count)]); } });
      parts.sort((a, b) => b[2] - a[2]);
      return { top: parts.slice(0, 8), calls: r?.info?.render?.calls ?? null, triangles: r?.info?.render?.triangles ?? null, medianMs: frames[frames.length >> 1], stats: info, trees: g.world.trees.stats().total, flora: g.world.flora.stats().total, kit: !!g.world.trees.kit };
    }, spot);
    await page.screenshot({ path: path.join(out, `${mode}-${name}.png`) });
  }
  results[mode] = { spots, shots, errors: errors.slice(0, 5) };
  await page.close();
}
await browser.close();
server.kill();
fs.writeFileSync(path.join(out, `bench-${quality}-${arg('modes', 'before,after').replace(',', '-')}.json`), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
