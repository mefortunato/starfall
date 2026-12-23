// Attacks and targets (shared/game/combat.js, contract docs/contracts/combat.md): the chosen target, who fights whom, damage
// (attack rating against DEF), crits, structures, turrets, messages and bots. Attacks are driven by stepping m.time and
// calling m.combat.tick directly, so nothing else in the match moves.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES, PROJECTILES, WEAPONS } from '../shared/game/data.js';
import { COMBAT, WEAPON_COMBAT } from '../shared/game/combat-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { AIM } from '../shared/game/aim-data.js';
import { FIGHT } from '../shared/game/combat-data.js';
import { shootAt, holdFire } from './helpers/shoot.mjs';
import { makeItem } from '../shared/game/items.js';
import { canPlace } from '../shared/game/rules.js';
import { combineStats } from '../shared/game/stats.js';
import { getRace } from '../shared/races.js';
AIM.damageBonus = 1;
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
  /** Advances the clock `n` steps of 0.05 s with p holding fire on `who` (null: not shooting); returns the attacks that landed. */
  const run = (n, who = e) => {
    const k = attacks.length;
    if (who) holdFire(m, p, id(who), n); else for (let i = 0; i < n; i++) { m.time += 0.05; m.combat.tick(0.05); }
    return attacks.length - k;
  };
  return { m, p, c, e, friend, got, attacks, x0, z0, y, stand, id, run };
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

test('setTarget validates: unknown id, dead, out of select range, cloaked', () => {
  const { m, p, e, friend, got, id } = arena();
  assert.equal(m.combat.setTarget(p, 'nonsense'), 'invalid');
  assert.equal(m.combat.setTarget(p, 'p9999'), 'invalid');
  assert.equal(m.combat.setTarget(p, 's9999'), 'invalid');
  assert.equal(m.combat.setTarget(p, 7), 'invalid', 'ids are strings');
  assert.equal(m.combat.targetOf(p), null);
  assert.deepEqual(got.at(-1), { t: 'target', id: null, ok: false, reason: 'invalid' });
  assert.equal(m.combat.setTarget(p, id(p)), null, 'yourself: heals go to you');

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
  const { m, p, e, got, id, x0, z0 } = arena({ gap: 20 });
  const item = m.inventory.newItem(makeItem('program.cloak', 1, []));
  assert.ok(m.inventory.give(e, item, { equip: true }));
  m.combat.setTarget(p, id(e));
  assert.equal(m.abilities.use(e, 'program', [1, 0, 0]), null);
  assert.ok(m.abilities.isCloaked(e));
  m.combat.tick(0.05);
  assert.equal(m.combat.targetOf(p), null, 'a target that cloaks is dropped');
  assert.deepEqual(got.filter((g) => g.t === 'target').at(-1), { t: 'target', id: null, ok: true, reason: 'cloaked' });
  assert.equal(m.combat.setTarget(p, id(e)), 'cloaked');
  e.pos.x = x0 + COMBAT.cloakReveal - 1; e.pos.z = z0;
  assert.equal(m.combat.setTarget(p, id(e)), null, 'within the reveal range');
});

test('the server drops a chosen target that dies or drifts out of select range', () => {
  const { m, p, e, got, id, run } = arena();
  m.combat.setTarget(p, id(e));
  e.pos.x = p.pos.x + COMBAT.selectRange * COMBAT.selectSlack + 2;
  run(1, null);
  assert.equal(m.combat.targetOf(p), null);
  assert.deepEqual(got.at(-1), { t: 'target', id: null, ok: true, reason: 'range' });
  e.pos.x = p.pos.x + 10;
  m.combat.setTarget(p, id(e));
  e.hp = 1; // one hit and it is dead
  let n = 0;
  while (e.alive && n++ < 60) run(1);
  assert.ok(!e.alive, 'the target died');
  run(1, null);
  assert.equal(m.combat.targetOf(p), null);
  assert.equal(m.combat.engagedOf(p), null, 'the fight is over too');
  assert.equal(got.filter((g) => g.t === 'target').at(-1).reason, 'dead');
});

test('choosing a target attacks nothing: time passes, the old combat and attack messages do nothing, only a shot starts a fight', () => {
  const { m, p, e, id, run, attacks } = arena();
  m.message(p.client, { t: 'target', id: id(e) });
  for (const msg of [{ t: 'attack', on: true }, { t: 'combat', on: 1, id: id(e) }, { t: 'aimmode', on: false }]) m.message(p.client, msg);
  run(60, null);
  assert.equal(attacks.length, 0);
  assert.equal(m.combat.engagedOf(p), null);
  assert.ok(shootAt(m, p, id(e)).hits);
  assert.equal(m.combat.engagedOf(p), id(e));
  run(FIGHT.window * 20 + 2, null);
  assert.equal(m.combat.engagedOf(p), null, 'and it ends when nobody shoots');
});

test('foeOf: the hostile target you chose, else the enemy you are fighting', () => {
  const { m, p, e, friend, id, x0, z0 } = arena();
  const other = m.addEntity({ id: 'd78', team: 1, pos: { x: x0 + 8, y: p.pos.y, z: z0 + 6 }, vel: { x: 0, y: 0, z: 0 }, radius: 0.5, height: 1.9, hp: 50, damage() {} });
  assert.equal(m.combat.foeOf(p), null);
  shootAt(m, p, id(e));
  assert.equal(m.combat.foeOf(p), id(e));
  m.combat.setTarget(p, id(other));
  assert.equal(m.combat.foeOf(p), 'd78');
  m.combat.setTarget(p, id(friend));
  assert.equal(m.combat.foeOf(p), id(e), 'a friend is no foe');
});

test('dying clears the soldier\'s target and fight', () => {
  const { m, p, e, id } = arena();
  m.combat.setTarget(p, id(e));
  shootAt(m, p, id(e));
  m.kill(p, null, null);
  m.combat.tick(0.05);
  assert.equal(m.combat.targetOf(p), null);
  assert.equal(m.combat.engagedOf(p), null);
});

// ---------------------------------------------------------------- holding fire

test('holding fire attacks once per weapon interval and spends one round each', () => {
  const { p, run, e } = arena({ weapon: 'carbine' });
  p.arsenal.ammo.carbine = 30;
  const n = run(20); // one second
  const per = 1 / WEAPON_COMBAT.carbine.interval;
  assert.ok(Math.abs(n - per) <= 1.5, `${n} attacks in a second, expected about ${per.toFixed(1)}`);
  assert.equal(p.arsenal.ammo.carbine, 30 - n);
  assert.ok(lost(e) > 0);

  // The fireRate stat speeds it up.
  const fast = arena({ weapon: 'carbine' });
  fast.m.statsOf(fast.p).fireRate = 2;
  fast.p.arsenal.ammo.carbine = 30;
  assert.ok(fast.run(20) >= n * 1.8 - 1, 'double fire rate, about double the attacks');

  // A slow weapon: the rail (1.33 s).
  const rail = arena({ weapon: 'rail' });
  rail.p.arsenal.ammo.rail = 5;
  assert.ok(rail.run(30) <= 2 + 1, 'a rail attack every 1.33 s: two in 1.5 s');
});

test('an empty magazine reloads by itself and the shots go on', () => {
  const { p, run } = arena({ weapon: 'pistol' });
  p.arsenal.ammo.pistol = 2;
  run(12);
  assert.ok(p.arsenal.reloading === 'pistol' || p.arsenal.ammo.pistol > 0, 'the pistol reloaded');
  const made = run(Math.ceil((WEAPONS.pistol.reload + 8 * WEAPON_COMBAT.pistol.interval) * 20));
  assert.ok(made > 4, `attacks continue after the reload (${made})`);
});

test('canAttack: range, line of sight and unknown ids; a shot out of range or into a wall hurts nobody', () => {
  const { m, p, e, run, x0, z0, y } = arena({ weapon: 'pistol', gap: 10 });
  assert.ok(run(10) > 0);
  const far = WEAPON_COMBAT.pistol.range + 20;
  e.pos.x = x0 + far; e.pos.y = m.terrain.heightAt(e.pos.x, z0) + 0.2;
  assert.equal(m.combat.canAttack(p, `p${e.id}`), 'range');
  assert.equal(run(20), 0);
  e.pos.x = x0 + 10; e.pos.y = m.terrain.heightAt(e.pos.x, z0) + 0.2;
  assert.ok(run(20) > 0, 'back in range');

  // A wall between: no line of sight.
  const wall = m.colliders.add({ kind: 'box', x: x0 + 5, z: z0, yaw: 0, hx: 0.5, hz: 8, y0: y - 2, top: y + 8, owner: 'blocker' });
  assert.equal(m.combat.canAttack(p, `p${e.id}`), 'los');
  assert.equal(run(20), 0);
  m.colliders.remove(wall);
  assert.equal(m.combat.canAttack(p, `p${e.id}`), null);
  assert.ok(run(20) > 0, 'a clear line again');
  assert.equal(m.combat.canAttack(p, 'p9999'), 'invalid');
});

test('a gun does not hurt friends and the mender does not hurt enemies', () => {
  const { p, e, friend, run } = arena({ weapon: 'pistol' });
  assert.equal(run(10, friend), 0, 'no attacks on a friend');
  assert.equal(lost(friend), 0);
  p.arsenal.items.push('mender'); p.arsenal.ammo.mender = Infinity; p.arsenal.cur = 'mender';
  assert.equal(run(10, e), 0, 'the mender does not attack an enemy');
  friend.hp = friend.maxHp - 100;
  assert.ok(run(10, friend) > 0);
  assert.ok(friend.hp > friend.maxHp - 100, 'the mender heals the friend');
});

// ---------------------------------------------------------------- attack rating and DEF

test('a soldier\'s attack never misses: attack rating adds damage, the target\'s DEF takes it away, both within bounds', () => {
  const { m, p, e, id } = arena({ weapon: 'pistol' });
  const R = COMBAT.rating, rate = (opts) => m.combat.rating(p, id(e), opts), near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);
  near(rate(), 1, 'nothing special: x1');
  m.statsOf(p).ar = 1.2;
  near(rate(), 1 + 0.2 * R.ar, 'the ar stat');
  near(rate({ arMul: 1.5 }), 1 + (1.2 * 1.5 - 1) * R.ar, 'times the attack\'s own');
  m.statsOf(p).ar = 1; m.statsOf(p).spread = 0.5;
  near(rate(), 1 + R.spread, 'tight-spread gear');
  near(rate({ weapon: 'blade' }), 1, '... only for guns');
  near(rate({ weapon: 'scatter' }), 1, '... and not the scattergun, whose pellets really fly closer');
  m.statsOf(p).spread = 1; m.statsOf(e).def = 5;
  near(rate(), 1 - 5 * R.def, 'DEF');
  m.statsOf(e).def = 1000; assert.equal(rate(), R.min);
  m.statsOf(e).def = 0; m.statsOf(p).ar = 100; assert.equal(rate(), R.max);
  m.statsOf(p).ar = 1;
  const mk = (eid, defense) => m.addEntity({ id: eid, team: 2, pos: { x: p.pos.x + 8, y: p.pos.y, z: p.pos.z }, vel: { x: 0, y: 0, z: 0 }, radius: 0.5, height: 1, hp: 100, damage() {}, defense });
  assert.ok(m.combat.rating(p, id(mk('a1', -4))) > m.combat.rating(p, id(mk('a2', 6))), 'creatures have a defence too');
  m.statsOf(e).def = 1000; e.vel.x = 9;
  for (let i = 0; i < 100; i++) assert.ok(m.combat.resolveAttack(p, id(e), { weapon: 'pistol' }).r > 0);
});

// ---------------------------------------------------------------- a turret's hit chance

test('a turret\'s hit chance: AR against DEF, size, running and cover, within bounds; never a miss on a building', () => {
  const { m, e, s, id } = turretArena('sentry');
  const chance = () => m.combat.hitChance(s, id(e)), def = (v) => { m.statsOf(e).def = v; return chance(); };
  e.race = 'lumen'; // DEF 0 by size
  const cover = m.los(m.combat.eyeOf(s), [e.pos.x, e.pos.y + 0.1, e.pos.z]) ? 0 : COMBAT.coverDef;
  const D = COMBAT.turret.ar + 5, still = def(D);
  assert.ok(Math.abs(still - (COMBAT.base + (-5 - cover) * COMBAT.k)) < 1e-9);
  assert.equal(def(1000), COMBAT.minHit);
  assert.equal(def(-1000), COMBAT.maxHit);
  def(D);
  e.race = 'graven';
  assert.ok(Math.abs(still - chance() - COMBAT.raceDef.graven * COMBAT.k) < 1e-9, 'a big frame is easier to hit');
  e.race = 'kestrel'; assert.ok(chance() < still);
  e.race = 'lumen'; e.bot = {};
  e.vel.x = COMBAT.moveDefFrom - 1; assert.equal(chance(), still, 'walking: no bonus');
  e.vel.x = 9; assert.ok(Math.abs(still - chance() - (9 - COMBAT.moveDefFrom) * COMBAT.moveDefPer * COMBAT.k) < 1e-9);
  e.vel.x = 100; assert.ok(Math.abs(still - chance() - COMBAT.moveDefMax * COMBAT.k) < 1e-9, 'capped');
  e.bot = false; e.lastUpdate = m.time - COMBAT.moveStale - 1;
  assert.equal(chance(), still, 'a person who stopped sending positions counts as standing');
  assert.equal(m.combat.hitChance(s, 'p9999'), 0);
  assert.equal(m.combat.hitChance(s, id(m.teams[1].stronghold)), 1);
});

// ---------------------------------------------------------------- damage, crits, structures

test('damage is a roll in the weapon range times multipliers', () => {
  const { m, p, e, id } = arena({ weapon: 'pistol' });
  const info = { weapon: 'pistol', critAdd: -1 };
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
  const one = (opts) => { const b = e.hp; const r = m.combat.resolveAttack(p, id(e), { weapon: 'pistol', dmg: [10, 10], ...opts }); return [r, b - e.hp]; };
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

test('structures: weapon structure multipliers and the dmgStructures stat still apply', () => {
  const { m, p, id } = arena({ weapon: 'pistol' });
  const spot = spotNearBase(m, 1);
  const s = m.addStructure(1, 'sentry', spot.x, spot.z, spot.rot, 1);
  assert.ok(s, 'a structure to shoot at');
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
  assert.deepEqual(m.combat.resolveAttack(p, id(friend), { weapon: 'pistol' }), { r: 0, n: 0 });
  assert.equal(lost(friend), 0);
  assert.deepEqual(m.combat.resolveAttack(p, id(p), { weapon: 'pistol' }), { r: 0, n: 0 });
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

test('an action\'s rocket is centred on the target', () => {
  const { m, p, e, id } = arena({ weapon: 'launcher', gap: 20 });
  p.arsenal.ammo.launcher = Infinity;
  m.combat.resolveAttack(p, id(e), { weapon: 'launcher' });
  for (let i = 0; i < 80 && m.projectiles.size; i++) { m.time += 0.05; m.updateProjectiles(0.05); }
  assert.ok(lost(e) >= WEAPON_COMBAT.launcher.dmg[0] * 0.9, `the rocket's damage (${lost(e)})`);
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
  const r = m.combat.resolveAttack(p, id(e), { weapon: 'pistol', dmg: [10, 10], critAdd: -1 });
  assert.deepEqual(got.filter((g) => g.t === 'hit'), [{ t: 'hit', a: id(p), v: id(e), r: 1, n: 10, w: 'pistol' }]);
  assert.equal(got.filter((g) => g.t === 'shot').length, 0, 'the attacker has `hit`, not `shot`');
  assert.deepEqual(victim.filter((g) => g.t === 'hit'), [{ t: 'hit', a: id(p), v: id(e), r: 1, n: 10, w: 'pistol' }], 'a soldier victim gets hit too');
  assert.deepEqual(near.find((g) => g.t === 'shot'), { t: 'shot', a: id(p), v: id(e), w: 'pistol', r: 1 });
  assert.equal(far.filter((g) => g.t === 'shot').length, 0, 'beyond the visual range');
  assert.equal(r.n, 10);
});

test('the snapshot me carries whom I am fighting and the in-combat flag in me[4] and me[5]', () => {
  const { m, p, e, got, id } = arena();
  const me = () => { m.snapshot(); return got.filter((g) => g.t === 'snap').at(-1).me; };
  assert.equal(me().length, 6);
  assert.deepEqual(me().slice(4), [null, 0]);
  m.combat.setTarget(p, id(e));
  assert.deepEqual(me().slice(4), [null, 0], 'choosing a target is not a fight');
  shootAt(m, p, id(e));
  assert.deepEqual(me().slice(4), [id(e), 1]);
});

// ---------------------------------------------------------------- hooks

test('modifyAttack and onAttack: systems can change dmgMul, arMul and critAdd; onAttack sees the result', () => {
  const seen = [];
  const extra = [() => ({
    id: 'tweak',
    modifyAttack: (info) => ({ ...info, critAdd: 1, dmgMul: 2 }),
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
  let targeted = 0, fighting = 0;
  for (let i = 0; i < 20 * 240; i++) {
    m.tick(0.05);
    if (i % 20 === 0) for (const q of m.players.values()) if (q.bot && q.alive) { if (m.combat.targetOf(q)) targeted++; if (m.combat.engagedOf(q)) fighting++; }
  }
  assert.ok(targeted > 0, 'bots pick targets');
  assert.ok(fighting > 0, 'and fight them');
  assert.ok(byBots.length > 50, `${byBots.length} bot attacks in 240 s`);
  const T = m.aim.report().totals;
  assert.ok(T.swings > T.swingHits && T.swingHits > 0, `they aim: some swings miss, some hit (${JSON.stringify(T)})`);
  assert.ok(botKills > 0, 'bots score kills');
});

test('the combat stats exist with neutral defaults and combine as documented', () => {
  const a = combineStats({}, { ar: 1.2, def: 2, crit: 0.1, critMul: 1.5 });
  const b = combineStats(a, { ar: 1.5, def: 1, crit: 0.05, critMul: 2 });
  assert.ok(Math.abs(b.ar - 1.8) < 1e-9 && b.def === 3 && Math.abs(b.crit - 0.15) < 1e-9 && b.critMul === 3);
});
