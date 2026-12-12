// V.5 combat VFX evidence: drives the real client (solo, headless Chromium), triggers each effect through the game's own
// paths and saves unpaused frame sequences (the render loop keeps running; effect time runs at --slow x real time so a
// 70 ms muzzle flash spans several screenshots) plus renderer counts per preset during a fight.
//   node artifacts/step5-vfx/capture.mjs [--port 4415] [--quality medium] [--slow 0.12] [--frames 8] [--only fire,rocket,...] [--stats-only]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const port = Number(opt('port', 4415)), quality = opt('quality', 'medium'), slow = Number(opt('slow', 0.12)), frames = Number(opt('frames', 8));
const only = opt('only', '') ? opt('only', '').split(',') : null;
const statsOnly = args.includes('--stats-only');
const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '../..');
const base = `http://localhost:${port}`;
const { chromium } = createRequire(import.meta.url)('playwright');
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 500)); }
mkdirSync(path.join(here, 'frames'), { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(base);
await page.evaluate((q) => { for (const [k, v] of Object.entries({ role: 'soldier', team: 0, size: 3, nolock: true })) localStorage.setItem(`starfall.${k}`, JSON.stringify(v)); localStorage.setItem('starfall.quality', q); }, quality);
await page.goto(`${base}/?solo`);
await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
await page.waitForTimeout(3000);
await page.keyboard.press('Space');
const ff = (s) => page.evaluate((s) => { const m = window.starfall.game.net.match; for (let i = 0; i < s * 20 && !m.over; i++) m.tick(0.05); }, s);
await ff(60);
await page.waitForTimeout(500);

// Staging: 'open' = on the grass 60 m in front of our stronghold facing the middle of the map; 'base' = beside it facing it.
const stage = (kind) => page.evaluate((kind) => {
  const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
  const s = m.teams[me.team].stronghold, len = Math.hypot(s.x, s.z);
  const k = (kind === 'base' ? 26 : kind === 'far' ? 115 : 60) / len;
  const tx = s.x - s.x * k, tz = s.z - s.z * k, ty = m.terrain.heightAt(tx, tz) + 0.3;
  const look = kind !== 'open' ? Math.atan2(s.x - tx, s.z - tz) : Math.atan2(-s.x, -s.z);
  me.maxHp = me.hp = 9000; me.pos.x = tx; me.pos.y = ty; me.pos.z = tz;
  g.soldier.pos.set(tx, ty, tz); g.soldier.yaw = look + Math.PI;
  for (const p of m.players.values()) if (p.bot && p.id !== me.id) { p.bot = null; p.pos.x += 400; }
}, kind);
await stage('open');
await page.waitForTimeout(1500);
// Slow effect time (the loop itself keeps running every frame).
await page.evaluate((f) => {
  const g = window.starfall.game, fx = g.effects, orig = fx.update.bind(fx);
  fx.update = (dt) => orig(dt * (window.__slow ?? f));
  window.__slow = f;
}, slow);

const SCENES = {
  // Rifle and pistol: a real enemy soldier ahead, the auto-attack does the shooting through the normal event path.
  async fire(weapon) {
    await page.evaluate(async (weapon) => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      const foe = [...m.players.values()].find((q) => q.team !== me.team && q.role === 'soldier');
      if (!foe.alive) m.spawn(foe);
      foe.bot = null;
      const fx = -Math.sin(g.soldier.yaw), fz = -Math.cos(g.soldier.yaw);
      foe.pos.x = me.pos.x + fx * 11; foe.pos.z = me.pos.z + fz * 11; foe.pos.y = m.terrain.heightAt(foe.pos.x, foe.pos.z) + 0.2;
      foe.hp = foe.maxHp = 9000; foe.spawnedAt = -99;
      g.soldier.select(weapon);
      g.net.send({ t: 'target', id: `p${foe.id}` }); g.net.send({ t: 'attack', on: true });
      for (let i = 0; i < 4; i++) m.tick(0.05);
    }, weapon);
  },
  async rocket() {
    await page.evaluate(() => {
      const g = window.starfall.game, c = g.camera, fx = g.effects;
      const d = c.getWorldDirection(new c.position.constructor()); d.y = 0; d.normalize();
      const o = [c.position.x + d.x * 3, c.position.y - 0.4, c.position.z + d.z * 3];
      const tgt = [c.position.x + d.x * 26, 0, c.position.z + d.z * 26]; tgt[1] = g.terrain.heightAt(tgt[0], tgt[2]) + 0.4;
      const v = [d.x * 55, 0, d.z * 55];
      fx.muzzle(o, 'launcher');
      fx.addProjectile({ id: 9001, kind: 'rocket', team: g.team, pos: o, vel: v });
      window.__boom = { at: tgt, t: (26 - 3) / 55 };
      const poll = () => { const p = fx.projectiles.get(9001); if (p && Math.hypot(p.pos[0] - tgt[0], p.pos[2] - tgt[2]) < 3) { fx.removeProjectile(9001); fx.explosion(tgt, 3.5); } else if (p) requestAnimationFrame(poll); };
      requestAnimationFrame(poll);
    });
  },
  async melee() {
    await page.evaluate(() => {
      const g = window.starfall.game, c = g.camera, fx = g.effects;
      const d = c.getWorldDirection(new c.position.constructor()); d.y = 0; d.normalize();
      const p = g.soldier.pos;
      const a = [p.x + d.x * 1.2, p.y + 1.3, p.z + d.z * 1.2], b = [p.x + d.x * 3.6, p.y + 1.2, p.z + d.z * 3.6];
      fx.swing(a, b, 'arcblade', true);
      setTimeout(() => fx.swing([a[0] + d.z * 2, a[1], a[2] - d.x * 2], [b[0] + d.z * 2, b[1], b[2] - d.x * 2], 'breaker', true), 20);
    });
  },
  async heal() {
    await page.evaluate(() => {
      const g = window.starfall.game, c = g.camera, fx = g.effects;
      const d = c.getWorldDirection(new c.position.constructor()); d.y = 0; d.normalize();
      const p = g.soldier.pos, at = [p.x + d.x * 5, p.y + 1.1, p.z + d.z * 5];
      fx.beam([p.x, p.y + 1.3, p.z], at); fx.heal(at);
    });
  },
  async vey() {
    // The real message path: a Tyrant's slam (the telegraph disc comes from the aliens view; here the same call it makes, then the blast).
    await page.evaluate(() => {
      const g = window.starfall.game, c = g.camera, fx = g.effects;
      const d = c.getWorldDirection(new c.position.constructor()); d.y = 0; d.normalize();
      const p = g.soldier.pos, x = p.x + d.x * 14, z = p.z + d.z * 14, y = g.terrain.heightAt(x, z);
      fx.vfx.telegraph(x, y, z, 11, 1.3);
      const al = g.systems.find((s) => s.id === 'aliens');
      setTimeout(() => al.messages.alienatk({ t: 'alienatk', id: 'a1', kind: 'slam', x, y: y + 4, z, tx: x, ty: y, tz: z }), 1300 / (window.__slow || 1));
    });
  },
  async structure() {
    if (!(await page.evaluate(() => window.starfall.game.soldier.alive))) { await page.keyboard.press('Space'); await ff(3); await page.waitForTimeout(800); }
    await stage('far');
    await page.waitForTimeout(1200);
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match;
      const mine = [...g.structures.values()].filter((s) => s.data.team === g.team);
      for (const s of mine) { s.data.maxHp = s.data.maxHp || 1000; s.data.hp = s.data.maxHp * (s.data.type === 'stronghold' ? 0.22 : 0.5); s.data.progress = 1; }
      window.__dmg = mine.length;
      setInterval(() => { const me = m.players.get(g.myId); if (me?.alive) { me.hp = me.maxHp = 90000; } }, 100);
    });
  },
};

const sheet = [];
async function sequence(name, trigger, arg, n = frames, gap = 0, slowTo = slow, clipY = 120) {
  if (only && !only.includes(name)) return;
  await page.evaluate((v) => { window.__slow = v; }, slowTo);
  await page.waitForTimeout(600);
  await trigger(arg);
  const files = [];
  for (let i = 0; i < n; i++) {
    const f = `${name}-${String(i).padStart(2, '0')}.png`;
    await page.screenshot({ path: path.join(here, 'frames', f), clip: clipY < 0 ? { x: 0, y: 0, width: 1280, height: 720 } : { x: 240, y: clipY, width: 800, height: 450 } });
    files.push(f);
    if (gap) await page.waitForTimeout(gap);
  }
  sheet.push({ name, files });
  console.log('captured', name, files.length);
}

if (!statsOnly) {
  await sequence('rifle', SCENES.fire, 'carbine', 10, 0, 0.02);
  await page.evaluate(() => window.starfall.game.net.send({ t: 'attack', on: false }));
  await sequence('pistol', SCENES.fire, 'pistol', 10, 0, 0.02);
  await page.evaluate(() => window.starfall.game.net.send({ t: 'attack', on: false }));
  await sequence('rocket', SCENES.rocket, null, 12);
  await sequence('melee', SCENES.melee, null, 8, 0, 0.05);
  await sequence('heal', SCENES.heal, null, 8);
  await sequence('vey-telegraph', SCENES.vey, null, 12);
  await sequence('structure-damage', SCENES.structure, null, 8, 900, 1, -1);
  console.log('damage debug', JSON.stringify(await page.evaluate(() => { const fx = window.starfall.game.effects; return { list: fx.damaged?.map((q) => [q.d.type, Math.round(q.dist), Math.round(q.f * 100), q.d.hp, q.d.maxHp]), damaged: fx.damaged?.length, smokeLive: fx.vfx.smoke.live(fx.vfx.time), glows: (() => { const P = fx.vfx.glow, t = fx.vfx.time, out = []; for (let i = 0; i < P.used && out.length < 6; i++) { const age = t - P.data.aA[i * 4 + 3]; if (age >= 0 && age < P.data.aB[i * 4 + 3]) out.push([P.data.aA[i * 4], P.data.aA[i * 4 + 1], P.data.aA[i * 4 + 2], P.data.aD[i * 4], P.data.aE[i * 4 + 1]].map((v) => Math.round(v * 10) / 10)); } return out; })(), cam: [window.starfall.game.camera.position.x, window.starfall.game.camera.position.y, window.starfall.game.camera.position.z].map(Math.round), glowLive: fx.vfx.glow.live(fx.vfx.time), hasGame: !!fx.game }; })));
  writeFileSync(path.join(here, 'sheet.json'), JSON.stringify(sheet, null, 2));
}

// Render stats per preset during a fight: real auto-attack at full speed plus a blast and a structure on fire.
const stats = {};
await page.evaluate(() => { window.__slow = 1; });
for (const preset of args.includes('--no-stats') ? [] : ['low', 'medium', 'high']) {
  await page.evaluate((p) => window.starfall.setQuality(p), preset);
  await page.waitForTimeout(1500);
  await SCENES.fire('carbine');
  await page.evaluate(() => {
    const g = window.starfall.game, c = g.camera, fx = g.effects;
    const d = c.getWorldDirection(new c.position.constructor()); d.y = 0; d.normalize();
    window.__peak = { calls: 0, triangles: 0, live: 0 };
    window.__burst = setInterval(() => {
      const t = [c.position.x + d.x * (12 + Math.random() * 10), 0, c.position.z + d.z * (12 + Math.random() * 10)]; t[1] = g.terrain.heightAt(t[0], t[2]) + 0.4;
      fx.explosion(t, 3.5);
      const a = [c.position.x + d.x * 2, c.position.y - 0.3, c.position.z + d.z * 2];
      for (let i = 0; i < 4; i++) fx.tracer(a, [t[0] + i, t[1] + 1, t[2]], 'carbine');
      fx.swing(a, [a[0] + d.x * 2, a[1], a[2] + d.z * 2], 'breaker', true);
      fx.heal(t);
    }, 300);
    window.__sample = setInterval(() => {
      const s = window.starfall.renderStats(); if (!s) return;
      window.__peak.calls = Math.max(window.__peak.calls, s.calls); window.__peak.triangles = Math.max(window.__peak.triangles, s.triangles);
      window.__peak.live = Math.max(window.__peak.live, fx.vfx.glow.live(fx.vfx.time) + fx.vfx.smoke.live(fx.vfx.time));
    }, 100);
  });
  await page.waitForTimeout(5000);
  const r = await page.evaluate(() => {
    clearInterval(window.__burst); clearInterval(window.__sample);
    const s = window.starfall.renderStats(), q = window.starfall.game.effects.vfx.q;
    return { idle: null, peak: window.__peak, last: s, pools: window.starfall.game.effects.vfx.pools.map((p) => `${p.used}/${p.cap}`) };
  });
  await page.waitForTimeout(3500); // let it settle, then an idle reading
  r.idle = await page.evaluate(() => window.starfall.renderStats());
  stats[preset] = r;
  console.log(preset, JSON.stringify({ peakCalls: r.peak.calls, peakTris: r.peak.triangles, liveParticlesPeak: r.peak.live, idleCalls: r.idle?.calls, idleTris: r.idle?.triangles, pools: r.pools }));
}
if (!args.includes('--no-stats')) writeFileSync(path.join(here, 'stats.json'), JSON.stringify(stats, null, 2));
console.log('errors:', errors.length ? errors.slice(0, 10) : 'none');
await browser.close();
server.kill();
