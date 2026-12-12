#!/usr/bin/env node
// Q.7 before/after: drives the real client in headless Chromium (software GL) through a solo match, spawns each creature type
// (Vey and pets) in front of the camera through the in-page match, and takes screenshots at idle, walk, attack and death,
// plus a 20-creature scene with renderer.info numbers. "before" = `?proccreatures`, "after" = the ready-made models.
//   NODE_PATH=<dir with playwright> node tools/creatures/shots.mjs [--port 6410] [--out artifacts/stepQ7] [--modes before,after]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', 6410)), out = path.resolve(arg('out', 'artifacts/stepQ7'));
const quality = arg('quality', 'medium');
fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');
const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(port), FEEDBACK_DIR: fs.mkdtempSync('/tmp/creatures-') }, stdio: 'ignore' });
process.on('exit', () => server.kill());
const base = `http://localhost:${port}/`;
for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) break; } catch { /* wait */ } await new Promise((r) => setTimeout(r, 500)); }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = {};
for (const mode of arg('modes', 'before,after').split(',')) {
  const flag = mode === 'before' ? '&proccreatures' : '';
  const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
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
  const R = { errors };
  const stand = (x, z, yaw, lookAt = null) => page.evaluate(async ({ x, z, yaw, lookAt }) => {
    const g = window.starfall.game, me = g.net.match.players.get(g.myId);
    g.soldier.rig.zoomTarget = g.soldier.rig.dist = 5;   // third person, so the creatures in front and the player are both in view
    const h = g.world.terrain.heightAt(x, z);
    me.pos.x = x; me.pos.z = z; me.pos.y = h + 0.1; me.vel.x = me.vel.y = me.vel.z = 0;
    g.soldier.pos.set(x, h + 0.2, z);
    g.soldier.yaw = yaw; g.soldier.pitch = 0.05;
    if (lookAt) {   // aim at the middle of the creature, whatever the slope
      const ah = g.world.terrain.heightAt(lookAt.x, lookAt.z), dx = lookAt.x - x, dz = lookAt.z - z;
      g.soldier.yaw = Math.atan2(-dx, -dz);
      g.soldier.pitch = Math.atan2(ah + lookAt.h * 0.5 - (h + 2.4), Math.hypot(dx, dz));
    }
    me.hp = me.maxHp = 99999; me.lastHurt = -99;
    return h;
  }, { x, z, yaw, lookAt });
  const measure = () => page.evaluate(async () => {
    const r = window.starfall.game.renderer;
    const frames = [];
    let last = performance.now();
    await new Promise((res) => { let n = 0; const f = () => { const now = performance.now(); frames.push(now - last); last = now; if (++n < 20) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
    frames.shift(); frames.sort((a, b) => a - b);
    return { calls: r.info.render.calls, triangles: r.info.render.triangles, medianMs: Math.round(frames[frames.length >> 1]) };
  });
  const shot = (name) => page.screenshot({ path: path.join(out, `${mode}-${name}.png`) });
  const clear = () => page.evaluate(() => { const m = window.starfall.game.net.match; for (const a of [...m.aliens.list()]) m.aliens.despawn(a); for (const p of [...m.pets.list()]) m.pets.despawn(p); });
  // A quiet spot: the middle of the map, away from both bases (and their turrets, which would keep shooting the creatures).
  // (found from the map: the point farthest from everything with an x and z on it: nests, outposts, bases, wells, camps, fields)
  const x0 = process.argv.includes('--x') ? [Number(arg('x', 0)), Number(arg('z', 0))] : await page.evaluate(() => {
    const g = window.starfall.game, m = g.net.match, map = m.map || g.map;
    const pts = [];
    const walk = (o, d) => { if (!o || d > 3) return; if (Array.isArray(o)) { for (const v of o) { if (v && Number.isFinite(v.x) && Number.isFinite(v.z)) pts.push([v.x, v.z]); else walk(v, d + 1); } } else if (typeof o === 'object') for (const k of Object.keys(o)) if (k !== 'terrain' && k !== 'heights') walk(o[k], d + 1); };
    walk(map, 0);
    const half = (map.radius ?? 400) * 0.6;
    let best = [0, 0], bd = -1;
    for (let x = -half; x <= half; x += 25) for (let z = -half; z <= half; z += 25) {
      const T = g.world.terrain, h0 = T.heightAt(x, z);
      if (h0 < 3 || h0 > 20 || Math.abs(T.heightAt(x + 12, z) - h0) > 1.2 || Math.abs(T.heightAt(x, z + 12) - h0) > 1.2) continue;   // flat meadow, not a pond, beach or mountain
      let d = 1e9; for (const [px, pz] of pts) d = Math.min(d, Math.hypot(px - x, pz - z));
      if (d > bd) { bd = d; best = [x, z]; }
    }
    return best;
  });
  R.spot = x0;
  // facing +x: yaw such that forward = +x (the soldier looks along -z at yaw 0, so yaw = -pi/2 turns to +x)
  const YAW = -Math.PI / 2;
  await stand(x0[0], x0[1], YAW);
  R.kit = await page.evaluate(() => { let n = 0; window.starfall.game.scene.traverse((o) => { if (o.isSkinnedMesh) n++; }); return n; });

  // ---- each type on its own, 9 m ahead, left to right
  const TYPES = ['skitter', 'spitter', 'carapace', 'broodmother', 'warden', 'tyrant'];
  await clear();
  const crowdOnly = process.argv.includes('--crowd-only');
  for (let i = 0; i < (crowdOnly ? 0 : TYPES.length); i++) {
    await clear();
    const dist = TYPES[i] === 'tyrant' ? 20 : TYPES[i] === 'broodmother' ? 11 : TYPES[i] === 'warden' ? 9 : 7;
    await page.evaluate(({ t, x, z, d }) => { const m = window.starfall.game.net.match; const a = m.aliens.spawn(t, x + d, z + 2); a.def = { ...a.def, aggro: 0 }; }, { t: TYPES[i], x: x0[0], z: x0[1], d: dist });
    await stand(x0[0], x0[1], YAW, { x: x0[0] + dist, z: x0[1] + 2, h: dist > 15 ? 5 : 2 });
    await page.waitForTimeout(2500);
    await shot(`type-${TYPES[i]}`);
  }
  // ---- pets beside the player
  await clear();
  for (const [prof, kind] of crowdOnly ? [] : [['beastcaller', 'beast'], ['dronewright', 'drone']]) {
    await clear();
    R[`summon-${kind}`] = await page.evaluate(({ prof, kind }) => { const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId); me.prof = prof; const r = m.pets.summon(me, kind); return r.error ?? 'ok'; }, { prof, kind });
    await stand(x0[0], x0[1], YAW);
    await page.waitForTimeout(2500);
    await shot(`pet-${kind}`);
  }
  // ---- 20 creatures in view: cost
  await clear();
  await page.evaluate(({ x, z }) => {
    const m = window.starfall.game.net.match;
    const mix = ['skitter', 'skitter', 'skitter', 'skitter', 'skitter', 'skitter', 'spitter', 'spitter', 'spitter', 'spitter', 'carapace', 'carapace', 'carapace', 'warden', 'broodmother', 'skitter', 'spitter', 'carapace', 'skitter', 'spitter'];
    mix.forEach((t, i) => { const row = Math.floor(i / 5), col = i % 5; const a = m.aliens.spawn(t, x + 14 + row * 7, z + (col - 2) * 6); a.def = { ...a.def, aggro: 0 }; });
  }, { x: x0[0], z: x0[1] });
  await stand(x0[0], x0[1], YAW);
  await page.waitForTimeout(2500);
  // Cost of the creatures alone: the same frame with and without them (the scene around them is identical).
  const cost = async (withIt) => { await page.evaluate((v) => { for (const n of ['aliens', 'pets']) { const o = window.starfall.game.scene.getObjectByName(n); if (o) o.visible = v; } }, withIt); return measure(); };
  R.crowdWith = await cost(true);
  R.crowdWithout = await cost(false);
  await page.evaluate(() => { for (const n of ['aliens', 'pets']) { const o = window.starfall.game.scene.getObjectByName(n); if (o) o.visible = true; } });
  R.crowd = {
    drawCalls: R.crowdWith.calls - R.crowdWithout.calls, triangles: R.crowdWith.triangles - R.crowdWithout.triangles,
    medianMsWith: R.crowdWith.medianMs, medianMsWithout: R.crowdWithout.medianMs,
  };
  R.crowd.skinned = await page.evaluate(() => { let n = 0; window.starfall.game.scene.traverse((o) => { if (o.isSkinnedMesh && o.visible) n++; }); return n; });
  await shot('crowd');
  // ---- let them fight: wake them and stand still for a while, then take two shots
  await page.evaluate(() => { for (const a of window.starfall.game.net.match.aliens.list()) a.def = { ...a.def, aggro: 40 }; });
  await page.waitForTimeout(5000);
  await shot('crowd-fight');
  R.alive = await page.evaluate(() => { const g = window.starfall.game; return g.net.match.players.get(g.myId).alive; });
  results[mode] = R;
  fs.writeFileSync(path.join(out, `bench-${quality}.json`), JSON.stringify(results, null, 2));
  await page.close();
}
fs.writeFileSync(path.join(out, `bench-${quality}.json`), JSON.stringify(results, null, 2));
await browser.close();
server.kill();
console.log(JSON.stringify(results, null, 2));
