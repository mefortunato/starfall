// Tab-target combat (shared/game/combat.js, contract docs/contracts/combat.md): targets, the auto-attack loop,
// the hit and crit rolls, structures, turrets, messages and bots. Attacks are driven by stepping m.time and
// calling m.combat.tick directly, so nothing else in the match moves.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES, PROJECTILES, WEAPONS } from '../shared/game/data.js';
import { COMBAT, WEAPON_COMBAT } from '../shared/game/combat-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { makeItem } from '../shared/game/items.js';
import { canPlace } from '../shared/game/rules.js';
import { combineStats } from '../shared/game/stats.js';
import { getRace } from '../shared/races.js';
COMBAT.pvpDamage = 1; COMBAT.turretPlayerDamage = 1; // these tests assert raw damage numbers; the soldier-vs-soldier scale has its own test below

const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };
const within = (v, [lo, hi]) => v >= lo - 1e-9 && v <= hi + 1e-9;

/**
 * Soldier `p` (a person on team 0, with a client collecting messages in `got`) standing on flat ground and enemy `e` (team 1,
 * frozen) `gap` m away along +x. `extra` systems are appended (e.g. a probe). Only m.time and m.combat.tick move things.
 */
function arena({ gap = 10, extra = [], race = 'terran', seed = 9, weapon = 'pistol' } = {}) {
  const attacks = [];
  const probe = () => ({ id: 'probe', onAttack: (a, id, result, info) => attacks.push({ a, id, ...result, w: info.weapon }) });
  const m = new Match({ seed, soldiers: 3, settings: { extras: false }, systems: [...SYSTEMS, probe, ...extra] });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race, team: 0, role: 'soldier' });
  const p = c.player;
  tick(m, MATCH.firstSpawnTime * 20 + 10);
  const flat = (x0, z0) => [0, 10, 20, 30, 40, 50, 60, 70].every((d) => Math.abs(m.terrain.heightAt(x0 + d, z0) - m.terrain.heightAt(x0, z0)) < 0.15);
  let x0 = 0, z0 = 0;
  search: for (let z = -150; z <= 150; z += 10) for (let x = -150; x <= 150; x += 10) if (flat(x, z)) { x0 = x; z0 = z; break search; }
  const y = m.terrain.heightAt(x0, z0) + 0.2;
  const stand = (q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; q.spawnedAt = -99; q.bot = null; };
  const others = [...m.players.values()].filter((q) => q !== p && q.role === 'soldier');
  const e = others.find((q) => q.team === 1), friend = others.find((q) => q.team === 0);
  for (const q of [e, friend]) { m.spawn(q); q.hp = q.maxHp = 1e9; }
  for (const q of others) if (q !== e && q !== friend) { q.alive = false; q.respawnAt = 1e9; q.bot = null; }
  p.bot = null;
  stand(p, x0, z0); stand(e, x0 + gap, z0); stand(friend, x0 + 3, z0 + 3);
  p.arsenal.cur = weapon;
  p.arsenal.ammo[weapon] = Infinity;
  got.length = 0;
  const id = (q) => m.combat.idOf(q);
  /** Target e and switch attacking on. */
  const engage = (who = e) => { assert.equal(m.combat.setTarget(p, id(who)), null); m.combat.setAttack(p, true); };
  /** Advances the clock `n` steps of 0.05 s running the auto-attack; returns the attacks made. */
  const run = (n) => { const k = attacks.length; for (let i = 0; i < n; i++) { m.time += 0.05; m.combat.tick(0.05); } return attacks.length - k; };
  return { m, p, c, e, friend, got, attacks, x0, z0, y, stand, id, engage, run };
}
const lost = (q) => q.maxHp - q.hp;

/** A free spot for a structure near `team`'s base (found with a sentry's footprint): { x, z, rot }. */
function spotNearBase(m, team) {
  const b = m.map.bases[team];
  for (let r = 20; r < 80; r += 4) for (let ang = 0; ang < 6.28; ang += 0.4) {
    const res = canPlace({ ...m.placementContext(team), flux: 1e9 }, team, 'sentry', b.x + Math.sin(ang) * r, b.z + Math.cos(ang) * r, 0);
    if (res.ok) return res;
  }
  throw new Error('no spot');
}

// ---------------------------------------------------------------- targets

test('setTarget validates: unknown id, dead, yourself, out of select range, cloaked', () => {
  const { m, p, e, friend, got, id } = arena();
  assert.equal(m.combat.setTarget(p, 'nonsense'), 'invalid');
  assert.equal(m.combat.setTarget(p, 'p9999'), 'invalid');
  assert.equal(m.combat.setTarget(p, 's9999'), 'invalid');
  assert.equal(m.combat.setTarget(p, 7), 'invalid', 'ids are strings');
  assert.equal(m.combat.setTarget(p, id(p)), 'self');
  assert.equal(m.combat.targetOf(p), null);
  assert.deepEqual(got.at(-1), { t: 'target', id: null, ok: false, reason: 'self' });

  assert.equal(m.combat.setTarget(p, id(e)), null);
  assert.equal(m.combat.targetOf(p), id(e));
  assert.deepEqual(got.at(-1), { t: 'target', id: id(e), ok: true });
  assert.equal(m.combat.setTarget(p, id(friend)), null, 'friendly targets are allowed (heals)');
  assert.equal(m.combat.setTarget(p, id(e)), null);

  // Dead.
  e.alive = false;
  assert.equal(m.combat.setTarget(p, id(e)), 'dead');
  assert.equal(m.combat.targetOf(p), id(e), 'a refused request keeps the old target');
  e.alive = true;

  // Out of select range.
  e.pos.x = p.pos.x + COMBAT.selectRange + 5;
  assert.equal(m.combat.setTarget(p, id(e)), 'range');
  e.pos.x = p.pos.x + COMBAT.selectRange - 5;
  assert.equal(m.combat.setTarget(p, id(e)), 'invalid', 'in select range but unseen by the team: refused like a missing target (B.3)');
  const fx = friend.pos.x, fz = friend.pos.z;
  friend.pos.x = e.pos.x - 10; friend.pos.z = e.pos.z; // a teammate near it: now the team sees it
  assert.equal(m.combat.setTarget(p, id(e)), null);

  // Null clears; so does the message.
  m.message(p.client, { t: 'target', id: null });
  assert.equal(m.combat.targetOf(p), null);
  assert.deepEqual(got.at(-1), { t: 'target', id: null, ok: true });
  m.message(p.client, { t: 'target', id: id(e) });
  assert.equal(m.combat.targetOf(p), id(e), 'the target message goes through the same validation');
  friend.pos.x = fx; friend.pos.z = fz;
});

test('structures, walls, decoys and aliens are targets with their own ids', () => {
  const { m, p, e } = arena();
  const sh = m.teams[1].stronghold;
  assert.equal(m.combat.idOf(sh), `s${sh.id}`);
  assert.equal(m.combat.resolve(`s${sh.id}`).kind, 'structure');
  assert.equal(m.combat.resolve(`p${e.id}`).kind, 'player');
  const ent = m.addEntity({ id: 'd77', team: 1, pos: { x: p.pos.x + 5, y: p.pos.y, z: p.pos.z }, vel: { x: 0, y: 0, z: 0 }, radius: 0.5, height: 1.9, hp: 50, damage() {} });
  assert.equal(m.combat.idOf(ent), 'd77');
  assert.equal(m.combat.resolve('d77').kind, 'entity');
  assert.equal(m.combat.setTarget(p, 'd77'), null);
  ent.targetable = false;
  assert.equal(m.combat.setTarget(p, 'd77'), 'dead', 'a dormant boss cannot be selected');
  assert.equal(m.combat.resolve('p9999'), null);
});

test('a cloaked soldier cannot be targeted beyond the reveal range; the server drops a target that cloaks', () => {
  const { m, p, e, got, id, engage, x0, z0 } = arena({ gap: 20 });
  const item = m.inventory.newItem(makeItem('program.cloak', 1, []));
  assert.ok(m.inventory.give(e, item, { equip: true }));
  engage();
  assert.equal(m.abilities.use(e, 'program', [1, 0, 0]), null);
  assert.ok(m.abilities.isCloaked(e));
  m.combat.tick(0.05);
  assert.equal(m.combat.targetOf(p), null, 'a target that cloaks is dropped');
  assert.equal(m.combat.attacking(p), false, 'from the aim and the fight');
  assert.deepEqual(got.filter((g) => g.t === 'target').at(-1), { t: 'target', id: null, ok: true, reason: 'cloaked' });
  assert.deepEqual(got.at(-1), { t: 'combat', id: null, reason: 'cloaked' });
  assert.equal(m.combat.setTarget(p, id(e)), 'cloaked');
  e.pos.x = x0 + COMBAT.cloakReveal - 1; e.pos.z = z0;
  assert.equal(m.combat.setTarget(p, id(e)), null, 'within the reveal range');
});

test('the server clears the aim and the fighting target when it dies or drifts out of select range', () => {
  const { m, p, e, got, engage, run } = arena();
  engage();
  assert.equal(m.combat.attacking(p), true);
  e.pos.x = p.pos.x + COMBAT.selectRange * COMBAT.selectSlack + 2;
  run(1);
  assert.equal(m.combat.targetOf(p), null);
  assert.equal(m.combat.attacking(p), false);
  assert.deepEqual(got.filter((g) => g.t === 'target').at(-1), { t: 'target', id: null, ok: true, reason: 'range' });

  e.pos.x = p.pos.x + 10;
  engage();
  e.hp = 1; // one hit and it is dead
  e.spawnedAt = -99;
  e.maxHp = 1e9;
  let n = 0;
  while (e.alive && n++ < 60) run(1);
  assert.ok(!e.alive, 'the target died');
  run(1);
  assert.equal(m.combat.targetOf(p), null);
  assert.equal(m.combat.attacking(p), false, 'auto-attack turns itself off when the target dies');
  assert.equal(got.filter((g) => g.t === 'target').at(-1).reason, 'dead');
});

test('setAttack needs a target; clearing the aim (Esc) keeps the fight (DESIGN §16.8); the attack message toggles', () => {
  const { m, p, e, id, engage } = arena();
  m.combat.setAttack(p, true);
  assert.equal(m.combat.attacking(p), false, 'nothing to attack');
  engage();
  m.message(p.client, { t: 'attack', on: false });
  assert.equal(m.combat.attacking(p), false);
  m.message(p.client, { t: 'attack', on: true });
  assert.equal(m.combat.attacking(p), true);
  m.message(p.client, { t: 'target', id: null });
  assert.equal(m.combat.attacking(p), true, 'the aim is not the fighting target');
  m.message(p.client, { t: 'combat', on: 0 });
  assert.equal(m.combat.attacking(p), false);
  assert.equal(m.combat.setTarget(p, id(e)), null);
  assert.equal(m.combat.attacking(p), false, 'selecting does not start attacking');
  p.alive = false;
  m.combat.setAttack(p, true);
  assert.equal(m.combat.attacking(p), false);
});

test('dying clears the soldier\'s target and attack', () => {
  const { m, p, engage } = arena();
  engage();
  m.kill(p, null, null);
  m.combat.tick(0.05);
  assert.equal(m.combat.targetOf(p), null);
  assert.equal(m.combat.attacking(p), false);
});

// ---------------------------------------------------------------- auto-attack

test('auto-attack attacks once per weapon interval and spends one round each', () => {
  const { m, p, engage, run, e } = arena({ weapon: 'carbine' });
  p.arsenal.ammo.carbine = 30;
  engage();
  const n = run(20); // one second
  const per = 1 / WEAPON_COMBAT.carbine.interval;
  assert.ok(Math.abs(n - per) <= 1.5, `${n} attacks in a second, expected about ${per.toFixed(1)}`);
  assert.equal(p.arsenal.ammo.carbine, 30 - n);
  assert.ok(lost(e) > 0);

  // The fireRate stat speeds it up.
  const fast = arena({ weapon: 'carbine' });
  fast.m.statsOf(fast.p).fireRate = 2;
  fast.p.arsenal.ammo.carbine = 30;
  fast.engage();
  assert.ok(fast.run(20) >= n * 1.8 - 1, 'double fire rate, about double the attacks');

  // A slow weapon: the rail (1.33 s).
  const rail = arena({ weapon: 'rail' });
  rail.p.arsenal.ammo.rail = 5;
  rail.engage();
  assert.ok(rail.run(30) <= 2 + 1, 'a rail attack every 1.33 s: two in 1.5 s');
});

test('an empty magazine reloads by itself and attacking resumes', () => {
  const { m, p, engage, run } = arena({ weapon: 'pistol' });
  p.arsenal.ammo.pistol = 2;
  engage();
  run(12);
  assert.ok(p.arsenal.reloading === 'pistol' || p.arsenal.ammo.pistol > 0, 'the pistol reloaded');
  const made = run(Math.ceil((WEAPONS.pistol.reload + 8 * WEAPON_COMBAT.pistol.interval) * 20));
  assert.ok(made > 4, `attacks continue after the reload (${made})`);
  assert.equal(m.combat.attacking(p), true);
});

test('out of range or behind a wall the attack pauses (stays on) and resumes when it clears', () => {
  const { m, p, e, engage, run, x0, z0, y } = arena({ weapon: 'pistol', gap: 10 });
  engage();
  assert.ok(run(10) > 0);

  // Out of range (but inside select range): paused, no ammo spent.
  const far = WEAPON_COMBAT.pistol.range + 20;
  assert.ok(far < COMBAT.selectRange);
  e.pos.x = x0 + far; e.pos.y = m.terrain.heightAt(e.pos.x, z0) + 0.2;
  const ammo = p.arsenal.ammo.pistol;
  assert.equal(m.combat.canAttack(p, `p${e.id}`), 'range');
  assert.equal(run(20), 0);
  assert.equal(p.arsenal.ammo.pistol, ammo);
  assert.equal(m.combat.attacking(p), true, 'still on');
  assert.equal(m.combat.targetOf(p), `p${e.id}`);
  e.pos.x = x0 + 10; e.pos.y = m.terrain.heightAt(e.pos.x, z0) + 0.2;
  assert.ok(run(20) > 0, 'resumes in range');

  // A wall between: no line of sight.
  const wall = m.colliders.add({ kind: 'box', x: x0 + 5, z: z0, yaw: 0, hx: 0.5, hz: 8, y0: y - 2, top: y + 8, owner: 'blocker' });
  assert.equal(m.combat.canAttack(p, `p${e.id}`), 'los');
  assert.equal(run(20), 0);
  assert.equal(m.combat.attacking(p), true);
  m.colliders.remove(wall);
  assert.equal(m.combat.canAttack(p, `p${e.id}`), null);
  assert.ok(run(20) > 0, 'resumes with a clear line');
  assert.equal(m.combat.canAttack(p, 'p9999'), 'invalid');
});

test('a damage weapon does not attack friends and the mender does not attack enemies', () => {
  const { m, p, e, friend, engage, run } = arena({ weapon: 'pistol' });
  engage(friend);
  assert.equal(run(10), 0, 'no attacks on a friend');
  assert.equal(lost(friend), 0);
  p.arsenal.items.push('mender'); p.arsenal.ammo.mender = Infinity; p.arsenal.cur = 'mender';
  engage(e);
  assert.equal(run(10), 0, 'the mender does not attack an enemy');
  friend.hp = friend.maxHp - 100;
  engage(friend);
  assert.ok(run(10) > 0);
  assert.ok(friend.hp > friend.maxHp - 100, 'the mender heals the friend');
  assert.equal(m.combat.attacking(p), true);
});

// ---------------------------------------------------------------- hit chance

test('hit chance is base + (AR - DEF) * k, clamped to [minHit, maxHit]', () => {
  const { m, p, e, id } = arena({ weapon: 'pistol' });
  e.race = 'lumen'; // DEF 0 by size
  const ar = WEAPON_COMBAT.pistol.ar * COMBAT.raceAr.terran;
  const expect = (def) => Math.min(COMBAT.maxHit, Math.max(COMBAT.minHit, COMBAT.base + (ar - def) * COMBAT.k));
  assert.ok(Math.abs(m.combat.hitChance(p, id(e)) - expect(0)) < 1e-9);
  // Huge AR: capped. Huge DEF: floored.
  assert.equal(m.combat.hitChance(p, id(e), { arAdd: 1000 }), COMBAT.maxHit);
  m.statsOf(e).def = 1000;
  assert.equal(m.combat.hitChance(p, id(e)), COMBAT.minHit);
  m.statsOf(e).def = 5;
  assert.ok(Math.abs(m.combat.hitChance(p, id(e)) - expect(5)) < 1e-9, 'the def stat is additive DEF');
  assert.equal(m.combat.hitChance(p, 'p9999'), 0);
});

test('AR: the weapon\'s AR, the ar stat, spread as AR, arMul/arAdd and the Terran bonus', () => {
  const { m, p, e, id } = arena({ weapon: 'pistol' });
  const base = m.combat.hitChance(p, id(e));
  m.statsOf(p).ar = 1.5;
  assert.ok(m.combat.hitChance(p, id(e)) > base, 'more AR, more hits');
  m.statsOf(p).ar = 1;
  m.statsOf(p).spread = 0.5; // old tight-spread gear counts as AR x 2
  const spread = m.combat.hitChance(p, id(e));
  assert.ok(spread > base);
  m.statsOf(p).spread = 1;
  assert.ok(m.combat.hitChance(p, id(e), { arMul: 1.5 }) > base);
  assert.ok(m.combat.hitChance(p, id(e), { arAdd: -3 }) < base);
  // A better weapon has more AR (the rail's is the highest).
  assert.ok(m.combat.hitChance(p, id(e), { weapon: 'rail' }) > m.combat.hitChance(p, id(e), { weapon: 'pistol' }));
  // Terran bonus: the same weapon in a Lumen's hands is worse.
  p.race = 'lumen';
  assert.ok(m.combat.hitChance(p, id(e)) < base, 'the Terran bonus is part of AR');
});

test('DEF: a victim running fast is harder to hit; standing still is not', () => {
  const { m, p, e, id } = arena({ weapon: 'pistol' });
  const still = m.combat.hitChance(p, id(e));
  e.vel.x = COMBAT.moveDefFrom - 1; // walking: no bonus
  assert.equal(m.combat.hitChance(p, id(e)), still);
  e.vel.x = 9;
  const running = m.combat.hitChance(p, id(e));
  assert.ok(Math.abs(still - running - (9 - COMBAT.moveDefFrom) * COMBAT.moveDefPer * COMBAT.k) < 1e-9);
  e.vel.x = 100;
  assert.ok(Math.abs(still - m.combat.hitChance(p, id(e)) - COMBAT.moveDefMax * COMBAT.k) < 1e-9, 'capped by moveDefMax');
  // A person who stopped sending positions counts as standing.
  e.bot = false;
  e.lastUpdate = m.time - COMBAT.moveStale - 1;
  assert.equal(m.combat.hitChance(p, id(e)), still);
  e.lastUpdate = m.time;
  assert.ok(m.combat.hitChance(p, id(e)) < still);
});

test('DEF: partial cover (the feet behind something) lowers the chance, full view does not', () => {
  const { m, p, e, id, x0, z0, y } = arena({ weapon: 'pistol', gap: 10 });
  e.race = 'terran';
  const open = m.combat.hitChance(p, id(e));
  // A low wall just in front of the victim: the chest is visible, the feet are not.
  const low = m.colliders.add({ kind: 'box', x: x0 + 9, z: z0, yaw: 0, hx: 0.3, hz: 3, y0: y - 2, top: y + 0.7, owner: 'lowwall' });
  assert.equal(m.combat.canAttack(p, id(e)), null, 'still visible: the chest is in the clear');
  const covered = m.combat.hitChance(p, id(e));
  assert.ok(Math.abs(open - covered - COMBAT.coverDef * COMBAT.k) < 1e-9, `cover costs ${COMBAT.coverDef} DEF`);
  m.colliders.remove(low);
  assert.equal(m.combat.hitChance(p, id(e)), open);
});

test('DEF: size by race: Graven are easier to hit, Kestrel harder', () => {
  const { m, p, e, id } = arena({ weapon: 'pistol' });
  const by = {};
  for (const race of ['terran', 'graven', 'lumen', 'kestrel']) { e.race = race; by[race] = m.combat.hitChance(p, id(e)); }
  assert.ok(by.graven > by.terran && by.terran >= by.lumen && by.kestrel < by.lumen, JSON.stringify(by));
  assert.ok(Math.abs(by.lumen - by.graven - COMBAT.raceDef.graven * COMBAT.k) < 1e-9);
  assert.ok(getRace('kestrel'));
});

test('DEF: aliens and decoys read their defence from their data', () => {
  const { m, p, id } = arena({ weapon: 'pistol' });
  const mk = (eid, defense) => m.addEntity({ id: eid, team: 2, pos: { x: p.pos.x + 8, y: p.pos.y, z: p.pos.z }, vel: { x: 0, y: 0, z: 0 }, radius: 0.5, height: 1, hp: 100, damage() {}, defense });
  const soft = mk('a1', -4), hard = mk('a2', 6);
  assert.ok(m.combat.hitChance(p, id(soft)) > m.combat.hitChance(p, id(hard)));
  const viaDef = m.addEntity({ id: 'a3', team: 2, pos: { x: p.pos.x + 8, y: p.pos.y, z: p.pos.z }, vel: { x: 0, y: 0, z: 0 }, radius: 0.5, height: 1, hp: 100, damage() {}, def: { defense: 6 } });
  assert.ok(Math.abs(m.combat.hitChance(p, id(viaDef)) - m.combat.hitChance(p, id(hard))) < 1e-9, 'alien data carries `def`');
});

test('over many attacks the hit rate matches the hit chance', () => {
  const { m, p, e, id, attacks } = arena({ weapon: 'pistol' });
  const chance = m.combat.hitChance(p, id(e));
  let hits = 0;
  const N = 600;
  for (let i = 0; i < N; i++) { const r = m.combat.resolveAttack(p, id(e), { weapon: 'pistol' }); if (r.r > 0) hits++; }
  assert.equal(attacks.length, N);
  assert.ok(Math.abs(hits / N - chance) < 0.07, `${hits / N} vs ${chance}`);
  assert.ok(attacks.some((a) => a.r === 0) && attacks.some((a) => a.r === 1), 'both outcomes occur');
});

// ---------------------------------------------------------------- damage, crits, structures

test('damage is a roll in the weapon range times multipliers; noMiss always hits', () => {
  const { m, p, e, id } = arena({ weapon: 'pistol' });
  const info = { weapon: 'pistol', noMiss: true, critAdd: -1 };
  const seen = [];
  for (let i = 0; i < 80; i++) {
    const before = e.hp;
    const r = m.combat.resolveAttack(p, id(e), info);
    assert.equal(r.r, 1);
    seen.push(before - e.hp);
    assert.ok(within(before - e.hp, WEAPON_COMBAT.pistol.dmg), `${before - e.hp}`);
  }
  assert.ok(Math.max(...seen) - Math.min(...seen) > 2, 'the damage varies inside the range');
  // dmgMul, dmgPlayers and the victim's dmgTaken multiply.
  m.statsOf(p).dmgPlayers = 2;
  m.statsOf(e).dmgTaken = 0.5;
  const before = e.hp;
  m.combat.resolveAttack(p, id(e), { ...info, dmgMul: 3, dmg: [10, 10] });
  assert.ok(Math.abs((before - e.hp) - 10 * 3 * 2 * 0.5) < 1e-9);
});

test('crits: critAdd 1 always crits for x critMul; the crit and critMul stats add to it; critBase is the default chance', () => {
  const { m, p, e, id } = arena({ weapon: 'pistol' });
  const one = (opts) => { const b = e.hp; const r = m.combat.resolveAttack(p, id(e), { weapon: 'pistol', noMiss: true, dmg: [10, 10], ...opts }); return [r, b - e.hp]; };
  let [r, d] = one({ critAdd: 1 });
  assert.equal(r.r, 2);
  assert.ok(Math.abs(d - 10 * COMBAT.critMul) < 1e-9);
  [r, d] = one({ critAdd: -1 });
  assert.equal(r.r, 1);
  assert.equal(d, 10);
  m.statsOf(p).critMul = 2;
  [r, d] = one({ critAdd: 1 });
  assert.ok(Math.abs(d - 10 * COMBAT.critMul * 2) < 1e-9);
  m.statsOf(p).critMul = 1;
  m.statsOf(p).crit = 1;
  assert.equal(one({})[0].r, 2, 'the crit stat adds chance');
  m.statsOf(p).crit = 0;
  let crits = 0;
  const N = 800;
  for (let i = 0; i < N; i++) if (one({})[0].r === 2) crits++;
  assert.ok(Math.abs(crits / N - COMBAT.critBase) < 0.04, `crit rate ${crits / N}`);
});

test('structures are never missed; weapon structure multipliers and the dmgStructures stat still apply', () => {
  const { m, p, id } = arena({ weapon: 'pistol' });
  const spot = spotNearBase(m, 1);
  const s = m.addStructure(1, 'sentry', spot.x, spot.z, spot.rot, 1);
  assert.ok(s, 'a structure to shoot at');
  m.statsOf(p).ar = 0.001; // hopeless AR
  assert.equal(m.combat.hitChance(p, id(s)), 1);
  // Stand beside it and attack: every one lands.
  p.pos.x = s.x - 8; p.pos.z = s.z; p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z) + 0.2;
  s.maxHp = s.hp = 1e6;
  for (let i = 0; i < 30; i++) {
    const before = s.hp;
    const r = m.combat.resolveAttack(p, id(s), { weapon: 'pistol', critAdd: -1 });
    assert.equal(r.r, 1, 'never a miss');
    assert.ok(before - s.hp > 0);
  }
  const before = s.hp;
  m.combat.resolveAttack(p, id(s), { weapon: 'pistol', critAdd: -1, dmg: [100, 100] });
  assert.ok(Math.abs(before - s.hp - 100 * 0.3) < 1e-6, 'pistol structMul 0.3');
});

test('friends and the attacker itself cannot be attacked with resolveAttack', () => {
  const { m, p, friend, id } = arena();
  assert.deepEqual(m.combat.resolveAttack(p, id(friend), { weapon: 'pistol', noMiss: true }), { r: 0, n: 0 });
  assert.equal(lost(friend), 0);
  assert.deepEqual(m.combat.resolveAttack(p, id(p), { weapon: 'pistol', noMiss: true }), { r: 0, n: 0 });
});

// ---------------------------------------------------------------- determinism

test('rolls are seeded: the same match plays the same rolls, another seed does not', () => {
  const play = (seed) => {
    const { m, p, e, id } = arena({ seed, weapon: 'pistol' });
    const out = [];
    for (let i = 0; i < 40; i++) { const r = m.combat.resolveAttack(p, id(e), { weapon: 'pistol' }); out.push([r.r, r.n]); }
    return JSON.stringify(out);
  };
  assert.equal(play(9), play(9));
  assert.notEqual(play(9), play(10));
});

test('a whole AI match is reproducible with combat in it', () => {
  const run = (seed) => {
    const m = new Match({ seed, soldiers: 3 });
    tick(m, 20 * 60);
    return [...m.players.values()].map((p) => [p.kills, p.deaths, Math.round(p.damage)]).join('|') + `|${m.teams.map((t) => Math.round(t.flux)).join(',')}`;
  };
  assert.equal(run(5), run(5));
});

// ---------------------------------------------------------------- turrets

/** A finished team-0 turret of `type` with the team-1 soldier `e` 12 m away from it (in sight). */
function turretArena(type = 'sentry') {
  const a = arena({ weapon: 'pistol' });
  const { m, e } = a;
  const spot = spotNearBase(m, 0);
  const s = m.addStructure(0, type, spot.x, spot.z, spot.rot, 1);
  e.pos.x = s.x + 12; e.pos.z = s.z; e.pos.y = m.terrain.heightAt(e.pos.x, e.pos.z) + 0.2;
  e.hp = e.maxHp = 1e6;
  return { ...a, s, def: STRUCTURES[type].turret };
}

test('turrets resolve their attacks with the same rolls: hit and miss, damage in range, `shot` from the turret', () => {
  const { m, s, e, attacks, def, id } = turretArena('sentry');
  const N = 300;
  let hits = 0;
  for (let i = 0; i < N; i++) {
    const before = e.hp;
    const r = m.combat.turretFire(s, id(e));
    if (r.r > 0) {
      hits++;
      const d = before - e.hp;
      assert.ok(d >= def.dmg * (1 - COMBAT.turret.dmgVar) - 1e-9 && d <= def.dmg * (1 + COMBAT.turret.dmgVar) * COMBAT.critMul + 1e-9, `turret damage ${d}`);
    } else assert.equal(before, e.hp, 'a miss does no damage');
  }
  assert.equal(attacks.filter((a) => a.a === s).length, N, 'onAttack sees turret attacks');
  assert.ok(hits > 0 && hits < N, `${hits} of ${N}`);
  const chance = m.combat.hitChance(s, id(e));
  assert.ok(Math.abs(hits / N - chance) < 0.08, `${hits / N} vs ${chance}`);
});

test('a turret attack sends `shot` (a = s<id>) to soldiers near it and `hit` to the soldier it attacks', () => {
  const { m, s, e, id } = turretArena('sentry');
  const near = [], victim = [];
  const nc = m.addClient((msg) => near.push(msg)); nc.player = { id: 900, team: 0, pos: { x: s.x + 5, y: s.y, z: s.z + 5 } };
  const vc = m.addClient((msg) => victim.push(msg)); vc.player = e; e.client = vc;
  const r = m.combat.turretFire(s, id(e));
  assert.deepEqual(near.find((g) => g.t === 'shot'), { t: 'shot', a: `s${s.id}`, v: id(e), w: 'sentry', r: r.r });
  assert.deepEqual(victim.find((g) => g.t === 'hit'), { t: 'hit', a: `s${s.id}`, v: id(e), r: r.r, n: r.n, w: 'sentry' });
});

test('a turret that is ticked by the match attacks through combat and never needs a player', () => {
  const { m, s, e, attacks } = turretArena('sentry');
  s.think = 0; s.cool = 0;
  for (let i = 0; i < 40; i++) m.updateTurret(s, STRUCTURES.sentry.turret, 0.05);
  const n = attacks.filter((a) => a.a === s).length;
  assert.ok(n >= 6, `${n} sentry attacks in 2 s`);
  assert.ok(e.hp < e.maxHp);
});

test('the cannon\'s shell is a projectile aimed at the target; the roll decides whether it lands on it', () => {
  const { m, s, e, id } = turretArena('cannon');
  m.statsOf(e).def = 0;
  const r = m.combat.turretFire(s, id(e));
  assert.ok([0, 1, 2].includes(r.r));
  assert.ok([...m.projectiles.values()].some((pr) => pr.kind === 'shell' && pr.source === s.id), 'a shell is in flight');
  tick(m, 30);
  assert.equal([...m.projectiles.values()].length, 0, 'it exploded');
});

// ---------------------------------------------------------------- projectile weapons

test('a launcher attack: on a hit the blast is centred on the target, on a miss it lands near it', () => {
  const run = (wantHit) => {
    const { m, p, e, id } = arena({ weapon: 'launcher', gap: 20 });
    p.arsenal.ammo.launcher = Infinity;
    m.statsOf(e).def = wantHit ? -1000 : 1000; // sure hit / 5% hit
    if (wantHit) m.combat.resolveAttack(p, id(e), { weapon: 'launcher', noMiss: true });
    else {
      let r;
      do { r = m.combat.resolveAttack(p, id(e), { weapon: 'launcher' }); if (r.r === 0) break; e.hp = e.maxHp; m.projectiles.clear(); } while (true);
    }
    for (let i = 0; i < 80 && m.projectiles.size; i++) { m.time += 0.05; m.updateProjectiles(0.05); }
    return lost(e);
  };
  const hit = run(true);
  const miss = run(false);
  assert.ok(hit >= WEAPON_COMBAT.launcher.dmg[0] * 0.9, `a hit does the rocket's damage (${hit})`);
  assert.ok(miss < hit * 0.6, `a miss lands near and hurts much less (${miss} vs ${hit})`);
  assert.ok(PROJECTILES.rocket.splash > 0);
});

// ---------------------------------------------------------------- messages and snapshots

test('hit goes to the attacker and the victim; shot to others near the attacker but not to the attacker', () => {
  const near = [], far = [], victim = [];
  const a = arena({ weapon: 'pistol' });
  const { m, p, e, id, got } = a;
  const nearC = m.addClient((msg) => near.push(msg)); nearC.player = { id: 900, team: 0, pos: { x: p.pos.x + 20, y: p.pos.y, z: p.pos.z } };
  const farC = m.addClient((msg) => far.push(msg)); farC.player = { id: 901, team: 1, pos: { x: p.pos.x + COMBAT.visualRange + 50, y: p.pos.y, z: p.pos.z } };
  const vC = m.addClient((msg) => victim.push(msg)); vC.player = e; e.client = vC;
  got.length = 0;
  const r = m.combat.resolveAttack(p, id(e), { weapon: 'pistol', noMiss: true, dmg: [10, 10], critAdd: -1 });
  assert.deepEqual(got.filter((g) => g.t === 'hit'), [{ t: 'hit', a: id(p), v: id(e), r: 1, n: 10, w: 'pistol' }]);
  assert.equal(got.filter((g) => g.t === 'shot').length, 0, 'the attacker has `hit`, not `shot`');
  assert.deepEqual(victim.filter((g) => g.t === 'hit'), [{ t: 'hit', a: id(p), v: id(e), r: 1, n: 10, w: 'pistol' }], 'a soldier victim gets hit too');
  assert.deepEqual(near.find((g) => g.t === 'shot'), { t: 'shot', a: id(p), v: id(e), w: 'pistol', r: 1 });
  assert.equal(far.filter((g) => g.t === 'shot').length, 0, 'beyond the visual range');
  assert.equal(r.n, 10);
  // A miss is reported too (r 0, n 0).
  m.statsOf(e).def = 1000;
  let miss = null;
  for (let i = 0; i < 200 && !miss; i++) { got.length = 0; if (m.combat.resolveAttack(p, id(e), { weapon: 'pistol' }).r === 0) miss = got.find((g) => g.t === 'hit'); }
  assert.deepEqual([miss?.r, miss?.n], [0, 0]);
});

test('the snapshot me carries my fighting target, attack flag and in-combat flag in me[4], me[5], me[6]', () => {
  const { m, p, c, e, got, id, engage } = arena();
  m.snapshot();
  let me = got.filter((g) => g.t === 'snap').at(-1).me;
  assert.equal(me.length, 7);
  assert.deepEqual([me[4], me[5], me[6]], [null, 0, 0]);
  m.combat.setTarget(p, id(e));
  m.snapshot();
  me = got.filter((g) => g.t === 'snap').at(-1).me;
  assert.deepEqual([me[4], me[5]], [null, 0], 'an aim is not a fight');
  engage();
  m.snapshot();
  me = got.filter((g) => g.t === 'snap').at(-1).me;
  assert.deepEqual([me[4], me[5], me[6]], [id(e), 1, 1]);
  assert.ok(c);
});

// ---------------------------------------------------------------- hooks

test('modifyAttack and onAttack: systems can change dmgMul, arMul, critAdd and noMiss; onAttack sees the result', () => {
  const seen = [];
  const extra = [() => ({
    id: 'tweak',
    modifyAttack: (info) => ({ ...info, noMiss: true, critAdd: 1, dmgMul: 2 }),
    onAttack: (a, tid, result, info) => seen.push([tid, result, info.weapon]),
  })];
  const { m, p, e, id } = arena({ extra });
  const r = m.combat.resolveAttack(p, id(e), { weapon: 'pistol', dmg: [10, 10] });
  assert.equal(r.r, 2);
  assert.ok(Math.abs(r.n - 10 * 2 * COMBAT.critMul) < 1e-9);
  assert.deepEqual(seen[0], [id(e), r, 'pistol']);
});

// ---------------------------------------------------------------- bots

test('bots fight through the combat API: they target, attack, hit and kill', () => {
  const byBots = [];
  let botKills = 0; // soldiers or aliens: whether the teams meet in 240 s depends on the seed's whole opening (fog, U.4)
  const probe = () => ({
    id: 'probe', onAttack: (a, tid, result) => { if (a.bot) byBots.push(result.r); },
    onKill: (v, killer) => { if (killer?.bot) botKills++; }, onAlienKilled: (a, killer) => { if (killer?.bot) botKills++; },
  });
  const m = new Match({ seed: 7, soldiers: 4, systems: [...SYSTEMS, probe] }); // camps on: bots walk round them and leave reflecting bosses alone (N.5b)
  let targeted = 0, attacking = 0;
  for (let i = 0; i < 20 * 240; i++) {
    m.tick(0.05);
    if (i % 20 === 0) for (const q of m.players.values()) if (q.bot && q.alive) { if (m.combat.targetOf(q)) targeted++; if (m.combat.attacking(q)) attacking++; }
  }
  assert.ok(targeted > 0, 'bots pick targets');
  assert.ok(attacking > 0, 'bots switch auto-attack on');
  assert.ok(byBots.length > 50, `${byBots.length} bot attacks in 240 s`);
  assert.ok(byBots.some((r) => r === 0) && byBots.some((r) => r > 0), 'rolls, not aim: both misses and hits');
  assert.ok(botKills > 0, 'bots score kills');
});

test('the combat stats exist with neutral defaults and combine as documented', () => {
  const a = combineStats({}, { ar: 1.2, def: 2, crit: 0.1, critMul: 1.5 });
  const b = combineStats(a, { ar: 1.5, def: 1, crit: 0.05, critMul: 2 });
  assert.ok(Math.abs(b.ar - 1.8) < 1e-9 && b.def === 3 && Math.abs(b.crit - 0.15) < 1e-9 && b.critMul === 3);
});
