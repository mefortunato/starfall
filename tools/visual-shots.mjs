// Repeatable beauty shots for art passes: same seed, same match time, same cameras, so two runs compare directly.
//
//   node tools/visual-shots.mjs --out <dir> [--quality high] [--only base,lane] [--port 3277] [--seed 1001] [--width 1120] [--height 630] [--scale 1] [--query '&proccreatures']
//
// Views: menu, base, stronghold, gate, lane, vista, field, skyline, characters, unbound, nest, lair and husk (Vey hives: a flank nest, the centre one, a cleared one), brood and broodhome (the Broodmother in her hive), tyrant and slam (the lair boss, walking and mid-windup), keyart (the menu background), spire-front/-door/-corner/-high/-far/-back (the Aurex stronghold), soldier, tps, commander. Renders in software in cloud sessions, so a
// frame takes seconds; read the pictures for looks, never for frame rate. Prints render counts per view.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const out = path.resolve(opt('out', 'smoke-out/visual'));
const port = Number(opt('port', 3277)), seed = Number(opt('seed', 1001));
const quality = opt('quality', 'high'), only = opt('only', '').split(',').filter(Boolean);
const viewport = { width: Number(opt('width', 1120)), height: Number(opt('height', 630)) };
const want = (n) => !only.length || only.includes(n);
mkdirSync(out, { recursive: true });

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://localhost:${port}`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
async function open(role, query) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: Number(opt('scale', 1)) });
  page.on('pageerror', (e) => { console.error('page error:', e.stack || e.message); process.exit(1); });
  page.on('console', (m) => { if (m.type() === 'error' || /TSL|THREE/.test(m.text())) errors.push(m.text().slice(0, 600)); });
  await page.addInitScript(([r, s, q]) => {
    const set = (k, v) => localStorage.setItem(`starfall.${k}`, JSON.stringify(v));
    set('tips', { soldier: 1, commander: 1 }); set('role', r); set('team', 0); set('size', 5); set('nolock', true); set('soloSeed', s - 1);
    localStorage.setItem('starfall.quality', q);
  }, [role, seed, quality]);
  await page.goto(`http://localhost:${port}/${query}${opt('query', '')}`);
  return page;
}
// Runs n game frames without drawing (chunks stream, trees and actors update), then draws a few: software rendering takes seconds a frame.
async function settle(page, n, drawn = 3) {
  await page.evaluate(() => { const po = window.starfall.game.post; po.realRender ||= po.render; po.render = () => {}; });
  await frames(page, n);
  await page.evaluate(() => { const po = window.starfall.game.post; po.render = po.realRender; });
  await frames(page, drawn);
  await page.evaluate(() => { window.starfall.game.post.render = () => {}; }); // hold the picture for the screenshot
}
const frames = (page, n) => page.evaluate((k) => new Promise((res) => { const f = () => (k-- > 0 ? requestAnimationFrame(f) : res()); f(); }), n);
async function shot(page, name) {
  await page.screenshot({ path: path.join(out, `${name}.png`), timeout: 120000 });
  const s = await page.evaluate(() => window.starfall?.renderStats?.() ?? null);
  console.log(name, s ? JSON.stringify(s).slice(0, 260) : '');
}
const inGame = (page) => page.waitForFunction(() => {
  const g = window.starfall?.game; if (!g?.net?.match?.players?.size) return false;
  g.post.realRender ||= g.post.render; g.post.render = () => {}; return true;
}, null, { timeout: 180000, polling: 50 });
const ff = (page, s) => page.evaluate((n) => { const m = window.starfall.game.net.match; for (let i = 0; i < n * 20 && !m.over; i++) m.tick(0.05); }, s);

if (want('menu')) { const page = await open('soldier', ''); await page.waitForTimeout(9000); await shot(page, 'menu'); await page.close(); }

// The menu background's squad. at: metres ahead of the camera and to its right; turn: radians away from facing the camera; speed: m/s; t: seconds walked (the stride).
const KEYART = [
  { race: 'terran', sex: 'male', worn: 'weave', tier: 3, weapon: 'carbine', at: [3.5, 0.72], turn: -0.55, pitch: -0.12, speed: 1.6, t: 1.5 },
  { race: 'graven', sex: 'male', worn: 'graven', tier: 3, weapon: 'scatter', at: [4.3, 2.2], turn: -0.45, pitch: -0.2 },
  { race: 'kestrel', sex: 'female', worn: 'kestrel', tier: 2, weapon: 'rail', at: [4.9, -1.25], turn: -0.7, pitch: -0.12 },
  { race: 'lumen', sex: 'female', worn: 'lumen', tier: 3, weapon: 'carbine', at: [5.1, -0.05], turn: -0.35, pitch: -0.15, speed: 1.6, t: 1.7 },
];
const free = ['base', 'stronghold', 'gate', 'lane', 'vista', 'field', 'skyline', 'characters', 'unbound', 'nest', 'lair', 'husk', 'brood', 'broodhome', 'tyrant', 'slam', 'beasts', 'pets', 'keyart', 'spire-front', 'spire-door', 'spire-corner', 'spire-high', 'spire-far', 'spire-back'].filter(want);
if (free.length) {
  const page = await open('soldier', '?solo&nofog');
  await inGame(page); await ff(page, Number(opt('time', 200)));
  await page.evaluate(() => {
    const g = window.starfall.game;
    g.spectate = (cam) => { const v = window.__view; if (!v) return; cam.position.set(...v.p); cam.lookAt(...v.l); if (v.fov && cam.fov !== v.fov) { cam.fov = v.fov; cam.updateProjectionMatrix(); } cam.updateMatrixWorld(); };
    for (const id of ['hud']) document.getElementById(id).style.visibility = 'hidden';
    const st = document.createElement('style'); st.textContent = '#hud,#hud *, body > :not(canvas):not(script){visibility:hidden!important}'; document.head.append(st);
  });
  for (const name of free) {
    await page.evaluate(async ([n, cast]) => {
      const g = window.starfall.game, T = g.terrain, T_ = (x, z) => T.heightAt(x, z), [a, b] = g.map.bases;
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
      const at = (f, side, h) => { const x = a.x + ux * f - uz * side, z = a.z + uz * f + ux * side; return [x, T.heightAt(x, z) + h, z]; };
      const views = {
        base: [at(62, 30, 9), at(0, 0, 9)],
        stronghold: [at(30, 16, 2), at(0, 0, 11)],
        gate: [at(-20, 30, 10), at(90, -10, 6)],
        lane: [at(150, 20, 2.2), at(215, 10, 4)],
        vista: [at(len / 2 - 90, 30, 26), at(len / 2, 0, 4)],
        field: [at(len / 2 - 26, 14, 3), at(len / 2, 0, 9)],
        unbound: [at(len - 34, 18, 2.2), at(len, 0, 9)],
        'spire-front': [at(34, 0, 1.8), at(0, 0, 13)],
        'spire-door': [at(17, 5, 1.8), at(9, 0, 4)],
        'spire-corner': [at(24, 24, 3), at(0, 0, 13)],
        'spire-high': [at(34, -26, 38), at(0, 0, 12)],
        'spire-far': [at(150, 12, 6), at(0, 0, 14)],
        'spire-back': [at(-24, -18, 6), at(0, 0, 14)],
        skyline: [at(len / 2 - 40, 0, 3), at(len / 2 - 140, 40, 30)],
      };
      if (['nest', 'lair', 'husk'].includes(n)) {
        const h = g.net.match.map.nests.find((o) => o.kind === (n === 'lair' ? 'lair' : 'flank')), R = n === 'lair' ? 10 : 6, y = T.heightAt(h.x, h.z);
        if (n === 'husk') g.net.match.broadcast({ t: 'nest', id: h.id, alive: false, x: h.x, z: h.z });
        const side = n === 'lair' ? -1 : 1, x = h.x - R * 2.6 * side, z = h.z + R * 1.9 * side; // the lair from its sunny side
        views[n] = [[x, Math.max(T.heightAt(x, z) + 1.7, y + R * 0.75), z], [h.x, y + R * 0.35, h.z], 50];
      }
      if (n === 'brood' || n === 'broodhome') { // the Broodmother in the mouth of a flank or home hive, from a soldier's height
        const kind = n === 'brood' ? 'flank' : 'home', h = g.net.match.map.nests.find((o) => o.kind === kind), R = kind === 'flank' ? 6 : 4.5, y = T.heightAt(h.x, h.z);
        const x = h.x - R * 1.9, z = h.z - R * 1.5; views[n] = [[x, Math.max(T.heightAt(x, z) + 1.7, y + R * 0.6), z], [h.x, y + R * 0.8, h.z], 50];
      }
      if (n === 'tyrant' || n === 'slam') { // its own copy of the model, posed, beside a soldier-high camera
        const { getCreatureKit } = await import('/src/creatures.js'), kit = getCreatureKit();
        const h = g.net.match.map.nests.find((o) => o.kind === 'lair'), X = h.x + 17, Z = h.z - 13, rig = window.__rig ||= kit.create('tyrant');
        g.scene.add(rig.root); rig.root.position.set(X, T.heightAt(X, Z), Z); rig.root.rotation.y = Math.atan2(-9, 6);
        if (n === 'tyrant') { rig.setLocomotion(3); rig.update(0.3); } else { rig.tell(1.3); rig.setGlow(1); rig.update(1.3); }
        const x = X + 9, z = Z - 6; views[n] = [[x, T.heightAt(x, z) + 1.7, z], [X, T.heightAt(X, Z) + 3.1, Z], 50];
      }
      if (n === 'beasts' || n === 'pets') { // copies of the models in a row: the camp's creatures, or two owners' pets of every rank
        const { getCreatureKit } = await import('/src/creatures.js'), { buildKitPet, dress } = await import('/src/systems/pets.js'), kit = getCreatureKit(), [X, , Z] = at(150, 34, 0);
        for (const o of window.__row ?? []) g.scene.remove(o); window.__row = [];
        const row = n === 'beasts' ? [['sporecap', -4.5], ['gloomtoad', -1.8], ['gravelmaw', 2], ['hoarfur', 6.5]] : [['beast', -4, 1, '#ff8a3c'], ['beast', -1.6, 2, '#38c7ff'], ['beast', 1.4, 3, '#58d868'], ['drone', 3.8, 1, '#ff8a3c'], ['drone', 5.6, 3, '#38c7ff']];
        for (const [kind, off, rank, colour] of row) {
          const m = rank ? buildKitPet(kind, colour) : null, rig = m?.kit ?? kit.create(kind); if (rank) dress(m, kind, rank, colour);
          const x = X + ux * off, z = Z + uz * off; rig.root.position.set(x, T.heightAt(x, z) + (kind === 'drone' ? 1.2 : 0), z); rig.root.rotation.y = Math.atan2(-uz, ux) + 0.5; rig.setLocomotion(kind === 'gloomtoad' ? 0 : 2); rig.update(0.2); g.scene.add(rig.root); window.__row.push(rig.root);
        }
        const D = n === 'beasts' ? 9.5 : 6, x = X + ux + uz * D, z = Z + uz - ux * D; views[n] = [[x, T.heightAt(x, z) + 1.7, z], [X + ux, T.heightAt(X, Z) + (n === 'beasts' ? 1.6 : 0.8), Z + uz], 52];
      }
      if (n === 'keyart') { // the menu background: a squad on a rise, looking at the ringed planet (--time 40 --width 1920 --height 1080)
        const dir = [-0.675, -0.738], right = [0.738, -0.675], [x, , z] = at(len / 2 - 40, 0, 0);
        const stand = (f, r, h = 0) => { const X = x + dir[0] * f + right[0] * r, Z = z + dir[1] * f + right[1] * r; return [X, T.heightAt(X, Z) + h, Z]; };
        const { QCharacter } = await import('/src/q-character.js'), { gunModel } = await import('/src/viewmodel.js'), { fullSetWorn } = await import('/src/gear-data.js');
        for (const o of [...g.bodies.values(), { character: g.myBody }]) o.character.group.traverse((k) => k.layers.disableAll()); // the match's own soldiers stay out of it
        const DT = 1 / 60, face = Math.atan2(-dir[0], -dir[1]);
        for (const s of cast) {
          const c = new QCharacter(s.race, '#ffcf5a', null, { faction: 'aurex', seed: 'keyart', prefs: { body: s.sex, helm: 'closed' }, worn: fullSetWorn(s.worn, s.tier) });
          while (!c.q) await new Promise((r) => setTimeout(r, 20));
          await c.dressed; c.setWeapon(gunModel(s.weapon, 0, s.tier)); g.scene.add(c.group);
          // walk or stand for a moment, ending on the mark: the same stride every time
          const [X, , Z] = stand(...s.at), a = face + s.turn, v = s.speed || 0, T = s.t ?? 1.5; c.group.rotation.y = a;
          for (let t = T; t >= 0; t -= DT) { const x = X - Math.sin(a) * v * t, z = Z - Math.cos(a) * v * t; c.group.position.set(x, T_(x, z), z); c.animate(DT, 0, false, { real: true, pitch: s.pitch || 0, groundAt: T_ }); }
          c.setLod(0);
        }
        g.scene.traverse((o) => { if (o.geometry?.parameters?.height === 80) o.layers.disableAll(); }); // the fields' beams
        views.keyart = [stand(0, 0, 0.95), stand(60, -2, 17), 50];
      }
      if (n === 'characters') {
        const bs = [...g.bodies.values()].filter((o) => o.alive); let best = null, bd = 1e9;
        for (const p of bs) for (const q of bs) { const d = p === q ? 1e9 : p.pos.distanceTo(q.pos); if (d < bd) { bd = d; best = p; } }
        const p = best.pos; views.characters = [[p.x + 3.4, T.heightAt(p.x + 3.4, p.z + 3) + 1.7, p.z + 3], [p.x, p.y + 1.2, p.z]];
      }
      window.__view = { p: views[n][0], l: views[n][1], fov: views[n][2] };
    }, [name, KEYART]);
    await settle(page, 90); await shot(page, name);
  }
  await page.close();
}
if (['soldier', 'tps'].some(want)) {
  const page = await open('soldier', '?solo');
  await inGame(page); await ff(page, 60);
  await page.waitForFunction(() => window.starfall.game.mode === 'dead'); await page.keyboard.press('Space');
  await page.waitForFunction(() => window.starfall.game.mode === 'soldier', null, { timeout: 120000 }); await settle(page, 60);
  if (want('soldier')) await shot(page, 'soldier');
  if (want('tps')) { await page.evaluate(() => { const r = window.starfall.game.soldier.rig; for (const k of ['dist', 'distance', 'zoom']) if (k in r) r[k] = 5; }); await settle(page, 30); await shot(page, 'tps'); }
  await page.close();
}
if (want('commander')) {
  const page = await open('commander', '?solo&nofog');
  await inGame(page); await ff(page, 200); await settle(page, 60); await shot(page, 'commander'); await page.close();
}
console.log([...new Set(errors)].slice(0, 12).join('\n') || 'no page errors');
await browser.close();
process.exit(0);
