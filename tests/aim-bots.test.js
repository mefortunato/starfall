// Bots in aim mode (DESIGN §17.17, A.3): the skill model (reaction, spread by range and target speed, tracking, skill), real
// shots through match.aim.fire only (no refused spam), grenades on a ballistic arc, determinism, and the mode choice.
// Arena: a bot shooter b on flat ground with an enemy soldier e `gap` m along +x (huge hp); every other soldier is out.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, PROJECTILES } from '../shared/game/data.js';
import { COMBAT } from '../shared/game/combat-data.js';
import { AIM_BOT } from '../shared/game/aim-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { aimTick, throwGrenade, aimBotStats, modeRoll, aimShare, arcDir, crosshair } from '../shared/game/bot-aim.js';

COMBAT.pvpDamage = 1;
const DT = 0.05;

function arena({ gap = 20, seed = 9, skill = 0.5, combat = 'aim' } = {}) {
  const m = new Match({ seed, soldiers: 3, systems: [...SYSTEMS], settings: { combat } });
  for (let i = 0; i < MATCH.firstSpawnTime * 20 + 60; i++) m.tick(DT);
  const flat = (x0, z0) => { const h = m.terrain.heightAt(x0, z0); for (let dx = 0; dx <= 40; dx += 5) for (let dz = -3; dz <= 30; dz += 5) if (Math.abs(m.terrain.heightAt(x0 + dx, z0 + dz) - h) > 0.35) return false; return true; };
  let x0 = null, z0 = null;
  search: for (let z = -250; z <= 250; z += 10) for (let x = -250; x <= 250; x += 10) if (Math.hypot(x, z) < m.map.radius - 80 && flat(x, z)) { x0 = x; z0 = z; break search; }
  assert.notEqual(x0, null, 'a level patch exists');
  const soldiers = [...m.players.values()].filter((q) => q.role === 'soldier');
  const b = soldiers.find((q) => q.team === 0), e = soldiers.find((q) => q.team === 1);
  const bot = b.bot;
  for (const q of soldiers) if (q !== b && q !== e) { q.alive = false; q.respawnAt = 1e9; q.bot = null; }
  for (const q of [b, e]) if (!q.alive) m.spawn(q);
  e.bot = null;
  e.hp = e.maxHp = 1e7;
  b.hp = b.maxHp = 1e7;
  const stand = (q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; q.spawnedAt = -99; };
  stand(b, x0, z0); stand(e, x0 + gap, z0);
  bot.skill = skill;
  b.arsenal.items = [...new Set([...b.arsenal.items, 'pistol'])];
  b.arsenal.cur = 'pistol'; b.arsenal.ammo.pistol = Infinity; b.arsenal.reloading = null; b.arsenal.nextFire = 0;
  m.combat.setTarget(b, m.combat.idOf(e));
  assert.equal(m.combat.engage(b, m.combat.idOf(e)), null);
  const A = {
    m, b, e, bot, x0, z0, stand,
    /** One step without the bots' own decisions: time, history, the aim bot, projectiles; mover(t) moves e first. */
    step(n = 1, mover = null) {
      for (let i = 0; i < n; i++) {
        m.time += DT;
        if (mover) mover(m.time);
        m.hook('afterMove', DT);
        if (m.combat.engagedOf(b) !== m.combat.idOf(e)) m.combat.engage(b, m.combat.idOf(e));
        aimTick(bot, DT);
        m.updateProjectiles(DT);
      }
    },
    acc() { const s = m.aim.stats(b); return { shots: s.shots, hits: s.hits, rate: s.shots ? s.hits / s.shots : 0, rejected: s.rejected }; },
  };
  return A;
}

/** e strafes along z at speed v (back and forth over 24 m). */
const strafer = (A, v) => (t) => {
  const span = 24, ph = (t * v) % (2 * span), z = ph < span ? ph : 2 * span - ph;
  A.e.pos.z = A.z0 + z; A.e.pos.y = A.m.terrain.heightAt(A.e.pos.x, A.e.pos.z) + 0.2;
  A.e.vel.x = 0; A.e.vel.z = ph < span ? v : -v;
};

test('a bot in aim mode fires only through match.aim.fire, at the weapon rate, with no refused shots', () => {
  const A = arena({ gap: 15 });
  let calls = 0;
  const fire = A.m.aim.fire;
  A.m.aim.fire = (...args) => { calls++; return fire(...args); };
  A.step(20 * 20);
  const s = A.acc();
  assert.ok(s.shots > 20, `shots ${s.shots}`);
  assert.equal(calls, s.shots + s.rejected, 'every shot went through match.aim.fire');
  assert.equal(s.rejected, 0, 'no refused spam');
  assert.deepEqual(aimBotStats(A.bot).refused, {});
  // At most one shot per attack interval (pistol 0.429 s): 20 s → under 48.
  assert.ok(s.shots <= Math.ceil(20 / 0.429) + 1, `shots ${s.shots}`);
  // No auto-attack in aim mode: nothing but shots hurt e.
  assert.ok(s.hits > 0);
});

test('reloads instead of firing an empty magazine (no refused shots)', () => {
  const A = arena({ gap: 12 });
  A.b.arsenal.ammo.pistol = 3;
  A.step(20 * 10);
  const s = A.acc();
  assert.ok(s.shots > 6, `kept firing after reloads (${s.shots})`);
  assert.equal(s.rejected, 0);
});

test('the first shot on a new target waits for the reaction time', () => {
  for (const skill of [0.2, 0.9]) {
    const A = arena({ gap: 12, skill });
    const react = AIM_BOT.reaction[0] + (1 - skill) * AIM_BOT.reaction[1];
    let first = null;
    const t0 = A.m.time;
    for (let i = 0; i < 40 && first === null; i++) { A.step(); if (A.acc().shots > 0) first = A.m.time - t0; }
    assert.ok(first !== null, 'it fired');
    assert.ok(first >= react - 1e-6, `first shot at ${first.toFixed(2)} s, reaction ${react.toFixed(2)} s`);
    assert.ok(first <= react + 2 * DT + 1e-6, `not much later than the reaction (${first.toFixed(2)})`);
  }
});

const accuracy = (opts, seconds = 60, mover = null) => {
  let shots = 0, hits = 0;
  for (const seed of [3, 5, 9]) {
    const A = arena({ ...opts, seed });
    A.step(seconds * 20, mover && mover(A));
    shots += A.acc().shots; hits += A.acc().hits;
  }
  return hits / shots;
};

test('accuracy drops with range', () => {
  const near = accuracy({ gap: 8 }), far = accuracy({ gap: 38 });
  assert.ok(near > far + 0.15, `near ${near.toFixed(2)} vs far ${far.toFixed(2)}`);
  assert.ok(far > 0.02, 'far shots still hit sometimes');
});

test('accuracy drops with the target speed', () => {
  const still = accuracy({ gap: 20 }), moving = accuracy({ gap: 20 }, 60, (A) => strafer(A, 6.5));
  assert.ok(still > moving + 0.1, `still ${still.toFixed(2)} vs moving ${moving.toFixed(2)}`);
});

test('higher skill hits more', () => {
  const lo = accuracy({ gap: 25, skill: 0.05 }, 60, (A) => strafer(A, 4)), hi = accuracy({ gap: 25, skill: 1 }, 60, (A) => strafer(A, 4));
  assert.ok(hi > lo + 0.1, `skill 1 ${hi.toFixed(2)} vs skill 0.05 ${lo.toFixed(2)}`);
});

test('a share of shots goes for the head, more with skill', () => {
  const heads = (skill) => { const A = arena({ gap: 6, skill }); A.step(20 * 60); return A.m.aim.stats(A.b).heads / A.m.aim.stats(A.b).hits; };
  const lo = heads(0.05), hi = heads(1);
  assert.ok(hi > 0.15 && hi > lo, `head share skill 1 ${hi.toFixed(2)}, skill 0.05 ${lo.toFixed(2)}`);
});

test('a grenade is thrown on an arc and lands near the target', () => {
  for (const gap of [12, 18, 24]) {
    const A = arena({ gap, skill: 1 });
    A.b.arsenal.items.push('grenade'); A.b.arsenal.ammo.grenade = 2;
    const booms = [];
    const explode = A.m.explode.bind(A.m);
    A.m.explode = (pr, at) => { booms.push(at); return explode(pr, at); };
    A.step(20); // tracked, past the reaction time
    A.b.arsenal.nextFire = 0;
    const hp = A.e.hp;
    const res = throwGrenade(A.bot, A.m.combat.idOf(A.e));
    assert.ok(res?.ok, `thrown at ${gap} m`);
    assert.equal(A.b.arsenal.cur, 'pistol', 'back to the weapon it held');
    A.step(20 * 3);
    assert.equal(booms.length, 1, 'it exploded');
    const off = Math.hypot(booms[0][0] - A.e.pos.x, booms[0][2] - A.e.pos.z);
    assert.ok(off < PROJECTILES.grenade.splash, `landed ${off.toFixed(1)} m from the target at ${gap} m`);
    assert.ok(A.e.hp < hp, 'the blast hurt it');
  }
  // The arc helper: straight for rockets, out of reach beyond the grenade's range.
  assert.deepEqual(arcDir('rocket', [0, 0, 0], [10, 0, 0]), [1, 0, 0]);
  assert.equal(arcDir('grenade', [0, 0, 0], [200, 0, 0]), null);
  const d = arcDir('grenade', [0, 0, 0], [20, 0, 0]);
  assert.ok(d[1] > 0.1 && Math.abs(Math.hypot(...d) - 1) < 1e-9, 'aims up, unit length');
});

test('melee: swings when in reach, not from afar', () => {
  const A = arena({ gap: 12, skill: 1 });
  A.b.arsenal.items.push('blade'); A.b.arsenal.cur = 'blade'; A.b.arsenal.ammo.blade = Infinity; A.b.arsenal.nextFire = 0;
  A.step(20 * 3);
  assert.equal(A.acc().shots, 0, 'out of reach: no swings');
  A.stand(A.e, A.x0 + 1.6, A.z0);
  A.step(20 * 6);
  const s = A.acc();
  assert.ok(s.shots >= 2 && s.hits >= 1, `swings ${s.shots}, hits ${s.hits}`);
  assert.equal(s.rejected, 0);
});

test('the Mender aims at the friend it mends', () => {
  const A = arena({ gap: 8, skill: 1 });
  const f = [...A.m.players.values()].find((q) => q.team === 0 && q !== A.b && q.role === 'soldier');
  A.m.spawn(f); f.bot = null;
  A.stand(f, A.x0 + 6, A.z0 + 2);
  f.hp = f.maxHp * 0.4;
  A.b.arsenal.items.push('mender'); A.b.arsenal.cur = 'mender'; A.b.arsenal.ammo.mender = Infinity; A.b.arsenal.nextFire = 0;
  assert.equal(A.m.combat.engage(A.b, A.m.combat.idOf(f)), null);
  const hp = f.hp;
  for (let i = 0; i < 20 * 8; i++) { A.m.time += DT; A.m.hook('afterMove', DT); aimTick(A.bot, DT); }
  assert.ok(f.hp > hp, `healed ${hp} → ${f.hp}`);
  assert.equal(A.acc().rejected, 0);
});

test('actions in aim mode take the target under the crosshair, else the fallback', () => {
  const A = arena({ gap: 15, skill: 1 });
  A.step(20);
  const eid = A.m.combat.idOf(A.e);
  assert.equal(crosshair(A.bot, 'pistol.quickdraw', 'fallback'), eid, 'the tracked aim is on e');
  A.bot.aimS.dir = [0, 1, 0];
  assert.equal(crosshair(A.bot, 'pistol.quickdraw', 'fallback'), 'fallback');
});

test('determinism: the same seed gives the same aim stats', () => {
  const run = () => {
    const m = new Match({ seed: 21, soldiers: 2, systems: [...SYSTEMS], settings: { combat: 'aim' } });
    for (let i = 0; i < 20 * 150; i++) m.tick(DT);
    return JSON.stringify(m.aim.report());
  };
  const a = run(), b = run();
  assert.equal(a, b);
  assert.ok(JSON.parse(a).totals.shots > 0, 'bots shot');
});

test('mode choice: a fixed roll on the id against AIM_BOT.share (settings.aimBots overrides); forced settings win', () => {
  const modes = (settings) => {
    const m = new Match({ seed: 5, soldiers: 8, systems: [...SYSTEMS], settings });
    for (let i = 0; i < 20 * (MATCH.firstSpawnTime + 4); i++) m.tick(DT);
    const bots = [...m.players.values()].filter((p) => p.bot && p.role === 'soldier');
    return { m, bots, on: bots.filter((p) => m.aim.mode(p)) };
  };
  const d = modes({});
  assert.equal(aimShare(d.m), AIM_BOT.share);
  assert.deepEqual(d.on.map((p) => p.id), d.bots.filter((p) => modeRoll(p.id) < AIM_BOT.share).map((p) => p.id));
  assert.ok(d.on.length > 0 && d.on.length < d.bots.length, `${d.on.length} of ${d.bots.length}`);
  assert.ok(Math.abs(d.on.length / d.bots.length - AIM_BOT.share) <= 0.15, 'about the share');
  // Kept for the match: a dead bot respawns in the same mode.
  const p = d.on[0];
  d.m.damagePlayer(p, 1e9, null, null);
  for (let i = 0; i < 20 * 20 && !p.alive; i++) d.m.tick(DT);
  assert.ok(p.alive && d.m.aim.mode(p), 'same mode after a respawn');

  assert.equal(modes({ aimBots: 0 }).on.length, 0);
  const all = modes({ aimBots: 1 });
  assert.equal(all.on.length, all.bots.length);
  const tab = modes({ combat: 'tab' }), aim = modes({ combat: 'aim' });
  assert.equal(tab.on.length, 0);
  assert.equal(aim.on.length, aim.bots.length);
});
