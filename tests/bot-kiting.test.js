// Kiting and the ranged stall detector (N.2b, DESIGN §17.2): a ranged bot runs from a melee foe that closes in (towards
// cover when there is some), then stands to settle and shoot; one that moves with a target in range without firing
// stands and shoots. Numbers: BOT_KITE in shared/game/bots-data.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, WEAPONS } from '../shared/game/data.js';
import { makeArsenal } from '../shared/game/arsenal.js';
import { WEAPON_COMBAT } from '../shared/game/combat-data.js';
import { ALIENS } from '../shared/game/aliens-data.js';
import { settleOf } from '../shared/game/melee-data.js';
import { BOT_KITE as BK } from '../shared/game/bots-data.js';
import { botStats } from '../shared/game/bot-camps.js';

const run = (m, seconds, each) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) { m.tick(0.05); each?.(i); } };
const flatD = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** A frozen match: `p` is a skill-1 team-0 bot on open flat ground, `foes` are brainless team-1 soldiers to place. */
function arena({ seed = 7, weapon = 'carbine' } = {}) {
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ seed, soldiers: 4, settings: { lanes: false, opening: false, outposts: false, camps: false, combat: 'tab' } });
  run(m, MATCH.firstSpawnTime + 1);
  for (const t of m.teams) { t.ai.update = () => {}; t.order = null; }
  const far = (x, z) => Math.hypot(x, z) < m.map.radius - 80 && (m.map.nests ?? []).every((n) => Math.hypot(n.x - x, n.z - z) > 110)
    && m.map.bases.every((b) => Math.hypot(b.x - x, b.z - z) > 120);
  const eye = (x, z) => [x, m.terrain.heightAt(x, z) + 1.6, z];
  const flat = (x0, z0) => [-40, -20, 0, 20, 40].every((d) => Math.abs(m.terrain.heightAt(x0 + d, z0) - m.terrain.heightAt(x0, z0)) < 1.2
    && Math.abs(m.terrain.heightAt(x0, z0 + d) - m.terrain.heightAt(x0, z0)) < 1.2);
  const open = (x0, z0) => [[40, 0], [-40, 0], [0, 40], [0, -40], [30, 30], [-30, -30]].every(([dx, dz]) => m.los(eye(x0, z0), eye(x0 + dx, z0 + dz)));
  let x0 = null, z0 = null;
  search: for (let z = -440; z <= 440; z += 10) for (let x = -440; x <= 440; x += 10) if (far(x, z) && flat(x, z) && open(x, z)) { x0 = x; z0 = z; break search; }
  assert.ok(x0 !== null, 'found an open flat spot');
  const all = [...m.players.values()].filter((q) => q.role === 'soldier');
  const p = all.find((q) => q.team === 0);
  const foes = all.filter((q) => q.team === 1);
  for (const q of all) if (q !== p) { if (!q.alive) m.spawn(q); q.bot = null; q.alive = false; q.respawnAt = 1e9; }
  const stand = (q, x, z) => {
    q.alive = true; q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; q.spawnedAt = -99; q.hp = q.maxHp;
  };
  stand(p, x0, z0);
  p.prof = null; m.refreshStats(p);
  Object.assign(p.bot, { skill: 1, role: 'attack', hunt: null, trip: null, style: 'rifleman' });
  arm(m, p, weapon);
  p.hp = p.maxHp = 1e4;
  m.time += 2;
  return { m, p, foes, stand, x0, z0 };
}
function arm(m, q, weapon) {
  q.arsenal = makeArsenal({ primary: weapon === 'pistol' ? null : weapon }, m.statsOf(q));
  for (const w of q.arsenal.items) q.arsenal.ammo[w] = WEAPONS[w].count ?? WEAPONS[w].mag ?? Infinity;
  q.arsenal.cur = weapon;
}

// ---------------------------------------------------------------- who is kited

test('only melee foes it can outrun are kited, and only with a ranged weapon that has a kite range', () => {
  const { m, p, foes } = arena();
  const b = p.bot;
  const ent = (type) => ({ kind: 'entity', obj: { def: ALIENS[type] }, pos: p.pos });
  assert.equal(b.meleeFoe(ent('carapace')), true, 'a Carapace is slow enough');
  assert.equal(b.meleeFoe(ent('warden')), true);
  assert.equal(b.meleeFoe(ent('hoarfur')), true);
  assert.equal(b.meleeFoe(ent('gloomtoad')), false, 'a Gloomtoad is ranged');
  assert.equal(b.meleeFoe(ent('skitter')), false, 'a Skitter is too fast to run from');
  assert.equal(b.meleeFoe(ent('spitter')), false, 'a Spitter is ranged');
  const q = foes[0];
  arm(m, q, 'arcblade');
  assert.equal(b.meleeFoe({ kind: 'player', obj: q, pos: q.pos }), true, 'a soldier with a melee weapon in hand');
  arm(m, q, 'carbine');
  assert.equal(b.meleeFoe({ kind: 'player', obj: q, pos: q.pos }), false);
  assert.equal(BK.min.scatter, 0, 'the scattergun fights up close');
  arm(m, q, 'arcblade');
  assert.equal(b.kiteStep({ kind: 'player', obj: q, pos: q.pos }, 3, 'scatter'), null);
  assert.equal(b.kiteStep({ kind: 'player', obj: q, pos: q.pos }, BK.min.carbine + 1, 'carbine'), null, 'not while it is farther than the kite range');
});

// ---------------------------------------------------------------- disengage, re-settle, shoot

/** A carbine bot with a melee soldier at 4 m who keeps walking at it (moved by hand at walking speed). */
function chased(seconds = 8) {
  const { m, p, foes, stand, x0, z0 } = arena();
  const q = foes[0];
  stand(q, x0 + 4, z0);
  arm(m, q, 'arcblade');
  q.hp = q.maxHp = 1e5;
  const log = [];
  const sig = () => `${p.arsenal.lastShot}:${p.arsenal.ammo[p.arsenal.cur]}`; // an auto-attack or a special
  let shots = 0, last = sig();
  run(m, seconds, () => {
    const dx = p.pos.x - q.pos.x, dz = p.pos.z - q.pos.z, l = Math.hypot(dx, dz) || 1;
    if (l > 1.5) { q.pos.x += dx / l * 7 * 0.05 * 0.6; q.pos.z += dz / l * 7 * 0.05 * 0.6; q.pos.y = m.terrain.heightAt(q.pos.x, q.pos.z) + 0.2; } // slower than the bot's sprint
    if (sig() !== last) { shots++; last = sig(); }
    log.push({ t: m.time, d: flatD(p.pos, q.pos), kite: !!p.bot.kite, v: Math.hypot(p.vel.x, p.vel.z), shots, x: p.pos.x, z: p.pos.z });
  });
  return { m, p, q, log };
}

test('a ranged bot disengages from a closing melee foe, then stands to settle and shoots', () => {
  const { m, log } = chased();
  const k = log.findIndex((e) => e.kite);
  assert.ok(k >= 0 && log[k].t - log[0].t < 1, 'starts running at once');
  const end = log.findIndex((e, i) => i > k && !e.kite);
  assert.ok(end > k, 'the run ends');
  assert.ok(Math.max(...log.slice(k, end + 1).map((e) => e.d)) > 10, `opens the gap (${Math.max(...log.slice(k, end + 1).map((e) => e.d)).toFixed(1)} m)`);
  // Re-settle: it stands still after the run, long enough to shoot.
  const after = log.slice(end, end + Math.round(BK.hold * 20) - 2);
  assert.ok(after.filter((e) => e.v < 1).length > after.length / 2, 'stands still after the run');
  const fired = log[log.length - 1].shots;
  assert.ok(fired > 0, `fired ${fired} times`);
  assert.ok(log.slice(0, end).every((e) => e.shots === 0) || settleOf('carbine') < BK.run, 'no shots on the run');
  assert.ok(botStats(m).kites >= 1);
});

test('kiting is deterministic', () => {
  const a = chased(5).log.map((e) => [e.x.toFixed(4), e.z.toFixed(4), e.shots]);
  const b = chased(5).log.map((e) => [e.x.toFixed(4), e.z.toFixed(4), e.shots]);
  assert.deepEqual(a, b);
});

test('the run goes towards a spot the foe cannot fully see when there is one', () => {
  const { m, p, foes, stand, x0, z0 } = arena();
  const q = foes[0];
  stand(q, x0 + 4, z0);
  arm(m, q, 'arcblade');
  // Pretend something hides the spot 10 m out at the second direction from the left (the foe's sight line to it is cut).
  const off = -BK.spread + (2 * BK.spread * 1) / (BK.dirs - 1);
  const ax = -1, az = 0, c = Math.cos(off), s = Math.sin(off);
  const hid = { x: x0 + (ax * c - az * s) * BK.probe, z: z0 + (ax * s + az * c) * BK.probe };
  const los = m.los.bind(m);
  m.los = (a, b, ign) => (Math.abs(a[0] - q.pos.x) < 1e-6 && Math.abs(b[0] - hid.x) < 0.05 && Math.abs(b[2] - hid.z) < 0.05 ? false : los(a, b, ign));
  const t = m.combat.resolve(`p${q.id}`);
  const k = p.bot.kiteStep(t, 4, 'carbine');
  assert.ok(k, 'kites');
  assert.ok(Math.abs(k.x - (ax * c - az * s)) < 1e-6 && Math.abs(k.z - (ax * s + az * c)) < 1e-6, 'towards the hidden spot');
  assert.equal(botStats(m).kiteCover, 1);
  // Without cover it runs straight away.
  m.los = los;
  p.bot.kite = null; p.bot.standUntil = 0;
  const k2 = p.bot.kiteStep(t, 4, 'carbine');
  assert.ok(Math.abs(k2.x - ax) < 1e-6 && Math.abs(k2.z - az) < 1e-6, 'straight away');
});

// ---------------------------------------------------------------- the stall detector

test('stall detector: backing off from a foe that follows, it stands and shoots instead of never firing', () => {
  const { m, p, foes, stand, x0, z0 } = arena({ weapon: 'rail' });
  p.bot.style = 'marksman';
  const q = foes[0];
  stand(q, x0 + 40, z0);
  arm(m, q, 'carbine');
  q.hp = q.maxHp = 1e5;
  const gap = 40;
  const sig = () => `${p.arsenal.lastShot}:${p.arsenal.ammo.rail}`;
  let shots = 0, last = sig();
  run(m, 8, () => {
    // The foe keeps the gap: wherever the bot backs off to, it follows.
    const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, l = Math.hypot(dx, dz) || 1;
    q.pos.x = p.pos.x + dx / l * gap; q.pos.z = p.pos.z + dz / l * gap; q.pos.y = m.terrain.heightAt(q.pos.x, q.pos.z) + 0.2;
    if (sig() !== last) { shots++; last = sig(); }
  });
  const st = botStats(m);
  assert.ok(st.stalls >= 1, `stalls broken ${st.stalls}`);
  assert.ok(shots >= 1, `fired ${shots} times`);
  assert.ok(st.stallSeconds < BK.stall.time * 2, `stall seconds stay low (${st.stallSeconds.toFixed(1)})`);
  assert.ok(gap < WEAPON_COMBAT.rail.range);
});

test('backing off from a foe that stands is progress, not a stall', () => {
  const { m, p, foes, stand, x0, z0 } = arena({ weapon: 'rail' });
  p.bot.style = 'marksman';
  const q = foes[0];
  stand(q, x0 + 40, z0);
  arm(m, q, 'carbine');
  q.hp = q.maxHp = 1e5;
  run(m, 4);
  assert.equal(botStats(m).stalls, 0);
  assert.ok(flatD(p.pos, q.pos) > 50, `backed off to ${flatD(p.pos, q.pos).toFixed(1)} m`);
});
