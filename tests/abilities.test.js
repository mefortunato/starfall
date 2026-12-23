// The abilities system: programs and utilities, their validation, cooldowns and charges, and
// each ability's main rule.

import test from 'node:test';
import assert from 'node:assert/strict';
import { shootAt } from './helpers/shoot.mjs';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { makeItem, abilityParams } from '../shared/game/items.js';
import { canPlace } from '../shared/game/rules.js';
import { ABILITIES } from '../shared/game/abilities-data.js';
import { COMBAT } from '../shared/game/combat-data.js';
COMBAT.pvpDamage = 1; // these tests assert raw damage numbers; the soldier-vs-soldier scale is tested in combat.test.js

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };
const last = (got, t) => got.filter((g) => g.t === t).at(-1);

/** One human soldier on team 0 (spawned, moved to mid-field, ready), optionally with an item equipped. */
function setup({ base = null, tier = 1, traits = [], seed = 9 } = {}) {
  const m = new Match({ seed, soldiers: 1, settings: { extras: false, workers: false } });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race: 'terran', team: 0, role: 'soldier' });
  const p = c.player;
  run(m, MATCH.firstSpawnTime + 0.5);
  const [a, b] = m.map.bases;
  place(m, p, (a.x * 3 + b.x) / 4, (a.z * 3 + b.z) / 4);
  p.spawnedAt = -99;
  let item = null;
  if (base) {
    item = m.inventory.newItem(makeItem(base, tier, traits));
    assert.ok(m.inventory.give(p, item, { equip: true }));
  }
  got.length = 0;
  return { m, p, got, c, item, ab: m.abilities };
}
function place(m, q, x, z) { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z); }
const enemy = (m) => {
  const q = [...m.players.values()].find((x) => x.team === 1 && x.role === 'soldier');
  if (!q.alive) m.spawn(q);
  q.spawnedAt = -99;
  return q;
};
const FWD = [1, 0, 0];
/** A finished turret of `team` at the first valid spot near that team's base. */
function turret(m, team, type = 'sentry') {
  const b = m.map.bases[team];
  for (let r = 20; r < 80; r += 4) for (let a = 0; a < 6.28; a += 0.4) {
    const res = canPlace({ ...m.placementContext(team), flux: 1e9 }, team, type, b.x + Math.sin(a) * r, b.z + Math.cos(a) * r, 0);
    if (res.ok) return m.addStructure(team, type, res.x, res.z, res.rot, 1);
  }
  throw new Error('no spot');
}
const aimTurret = (m, s) => { s.think = 0; s.cool = 0; m.updateTurret(s, STRUCTURES[s.type].turret, 0.05); };

test('the system is registered and exposes match.abilities', () => {
  const { ab } = setup();
  for (const k of ['isCloaked', 'beaconUntil', 'decoys', 'use']) assert.equal(typeof ab[k], 'function', k);
});

test('nothing happens without the item equipped; dead, commanders and bad aims are refused', () => {
  const { m, p, got, ab } = setup();
  m.message(p.client, { t: 'program', d: FWD });
  assert.equal(last(got, 'err').m, 'No program equipped');
  m.message(p.client, { t: 'utility', d: FWD });
  assert.equal(last(got, 'err').m, 'No utility equipped');
  assert.ok(!got.some((g) => g.t === 'ability' || g.t === 'cooldown'));

  const s = setup({ base: 'program.blink' });
  for (const d of [null, [1, 0], [NaN, 0, 0], [5, 0, 0], [0, 0, 0], 'x', [1, 0, Infinity]]) {
    assert.equal(s.ab.use(s.p, 'program', d), 'Bad aim', JSON.stringify(d));
  }
  assert.equal(s.ab.use(s.p, 'nope', FWD), 'Bad ability');
  s.p.alive = false;
  assert.equal(s.ab.use(s.p, 'program', FWD), 'Only living soldiers can do that');
  assert.equal(ab.readyAt?.(p) ?? 0, 0);
});

test('program cooldown, the cooldown message and programCooldown traits', () => {
  const { m, p, got, item, ab } = setup({ base: 'program.overdrive' });
  m.message(p.client, { t: 'program', d: FWD });
  const k = abilityParams(item);
  const cd = last(got, 'cooldown');
  assert.ok(Math.abs(cd.readyAt - (m.time + k.cooldown)) < 0.01);
  const ev = last(got, 'ability');
  assert.equal(ev.p, p.id);
  assert.equal(ev.base, 'program.overdrive');
  assert.equal(ev.d, null);
  assert.ok(Math.abs(ev.until - (m.time + k.duration)) < 1e-6);
  assert.match(ab.use(p, 'program', FWD), /recharging/);
  run(m, k.cooldown + 0.1);
  assert.equal(ab.use(p, 'program', FWD), null);

  const t = setup({ base: 'program.overdrive', traits: [{ id: 'program_cd', roll: 1 }] });
  assert.equal(t.ab.use(t.p, 'program', FWD), null);
  const cut = 1 - (last(t.got, 'cooldown').readyAt - t.m.time) / abilityParams(t.item).cooldown;
  assert.ok(cut > 0.05 && cut <= ABILITIES.maxCooldownReduction, `cooldown cut ${cut}`);
});

test('utility charges are spent and run out', () => {
  const { m, p, item, ab } = setup({ base: 'utility.stim' });
  const n = abilityParams(item).charges;
  for (let i = 0; i < n; i++) { p.hp = 10; assert.equal(ab.use(p, 'utility', FWD), null); }
  assert.equal(m.inventory.utilityOf(p), null, 'the empty stack leaves the slot');
  assert.equal(ab.use(p, 'utility', FWD), 'No utility equipped');
});

test('cloak: turrets ignore the soldier; attacking ends it with an event', () => {
  const { m, p, got, ab } = setup({ base: 'program.cloak' });
  const s = turret(m, 1);
  place(m, p, s.x + 8, s.z);
  aimTurret(m, s);
  assert.equal(s.target, p.id);
  assert.equal(ab.use(p, 'program', FWD), null);
  assert.equal(ab.isCloaked(p), true);
  assert.equal(s.target, null, 'the turret drops the cloaked soldier at once');
  aimTurret(m, s);
  assert.equal(s.target, null);
  const foe = enemy(m);
  place(m, foe, p.pos.x + 6, p.pos.z + 8);
  p.arsenal.cur = 'pistol';
  assert.equal(m.combat.setTarget(p, m.combat.idOf(foe)), null);
  assert.equal(ab.isCloaked(p), true, 'choosing a target does not');
  assert.ok(shootAt(m, p, m.combat.idOf(foe)).ok);
  assert.equal(ab.isCloaked(p), false);
  const end = last(got, 'ability');
  assert.equal(end.base, 'program.cloak');
  assert.equal(end.until, m.time);
  aimTurret(m, s);
  assert.equal(s.target, p.id);
});

test('blink: moves along the aim, stops short of walls, sends a correct', () => {
  const { m, p, got, item, ab } = setup({ base: 'program.blink' });
  const from = { ...p.pos };
  assert.equal(ab.use(p, 'program', [1, 0, 0]), null);
  const moved = Math.hypot(p.pos.x - from.x, p.pos.z - from.z);
  assert.ok(moved > abilityParams(item).range - 1.5 && moved <= abilityParams(item).range + 1e-6, `moved ${moved}`);
  assert.ok(p.pos.y >= m.terrain.heightAt(p.pos.x, p.pos.z) - 1e-6, 'not under the ground');
  assert.deepEqual(last(got, 'correct').p, [p.pos.x, p.pos.y, p.pos.z]);

  // A wall 4 m ahead: the blink stops before it.
  const b = setup({ base: 'program.blink' });
  const y = b.p.pos.y;
  b.m.colliders.add({ kind: 'box', x: b.p.pos.x + 4, z: b.p.pos.z, yaw: 0, hx: 0.5, hz: 10, y0: y - 5, top: y + 20, owner: 'test' });
  const x0 = b.p.pos.x;
  assert.equal(b.ab.use(b.p, 'program', [1, 0, 0]), null);
  assert.ok(b.p.pos.x < x0 + 3.5, `stopped at ${b.p.pos.x - x0}`);

  // Pressed against it: no room, no cooldown.
  b.m.time += 100;
  b.p.pos.x = x0 + 3.2;
  assert.equal(b.ab.use(b.p, 'program', [1, 0, 0]), 'No room to blink');
  assert.equal(b.ab.use(b.p, 'program', [-1, 0, 0]), null);

  // Aiming at the ground does not go under it.
  const g = setup({ base: 'program.blink' });
  g.ab.use(g.p, 'program', [0, -1, 0]);
  assert.ok(g.p.pos.y >= g.m.terrain.heightAt(g.p.pos.x, g.p.pos.z) - 1e-6);
});

test('bastion wall: a collider that blocks shots, takes damage and goes at expiry', () => {
  const { m, p, got, item, ab } = setup({ base: 'program.wall' });
  const k = abilityParams(item);
  assert.equal(ab.use(p, 'program', [1, 0, 0]), null);
  const ev = last(got, 'ability');
  assert.match(ev.id, /^w/);
  const e = m.entities.get(ev.id);
  assert.equal(e.hp, k.hp);
  const foe = enemy(m);
  place(m, foe, p.pos.x + 10, p.pos.z);
  const o = [foe.pos.x, foe.pos.y + 1.5, foe.pos.z];
  const hit = m.trace(o, [-1, 0, 0], 20, 1, foe.id);
  assert.equal(hit.entity, e, 'the wall stops the shot');
  assert.equal(hit.player, null);
  assert.ok(m.colliders.pointBlocked(e.pos.x, m.terrain.heightAt(e.pos.x, e.pos.z) + 1, e.pos.z));
  m.damageEntity(e, 100, foe);
  assert.equal(e.hp, k.hp - 100);
  m.damageEntity(e, 100, p);
  assert.equal(e.hp, k.hp - 100, 'own team does not hurt it');
  run(m, k.duration + 0.1);
  assert.equal(m.entities.has(ev.id), false);
  assert.ok(!m.colliders.pointBlocked(e.pos.x, m.terrain.heightAt(e.pos.x, e.pos.z) + 1, e.pos.z));
  const end = got.filter((g) => g.t === 'ability' && g.id === ev.id).at(-1);
  assert.ok(end.until <= m.time);

  // Destroyed by damage.
  const w = setup({ base: 'program.wall' });
  w.ab.use(w.p, 'program', [1, 0, 0]);
  const id = last(w.got, 'ability').id;
  w.m.damageEntity(w.m.entities.get(id), 1e4, enemy(w.m));
  assert.equal(w.m.entities.has(id), false);
  assert.equal(last(w.got, 'ability').id, id);
});

test('pulse scan reveals enemies within the radius to the team only', () => {
  const { m, p, item, ab } = setup({ base: 'program.scan' });
  const k = abilityParams(item);
  const foe = enemy(m);
  place(m, foe, p.pos.x + 20, p.pos.z);
  const got0 = [], got1 = [];
  m.addClient((msg) => got0.push(msg)).player = { team: 0 };
  m.addClient((msg) => got1.push(msg)).player = { team: 1 };
  assert.equal(ab.use(p, 'program', FWD), null);
  const mine = last(got0, 'ability'), theirs = last(got1, 'ability');
  assert.deepEqual(mine.seen.map((s) => s[0]), [foe.id]);
  assert.equal(theirs.seen, undefined);
  assert.ok(Math.abs(mine.until - (m.time + k.duration)) < 1e-6);
  m.time += 100;
  place(m, foe, p.pos.x + k.radius + 5, p.pos.z);
  ab.use(p, 'program', FWD);
  assert.deepEqual(last(got0, 'ability').seen, []);
});

test('turret jack silences an enemy turret within range for its duration', () => {
  const { m, p, item, ab } = setup({ base: 'program.jack' });
  const k = abilityParams(item);
  const s = turret(m, 1);
  place(m, p, s.x + STRUCTURES.sentry.radius + k.range + 5, s.z);
  assert.equal(ab.use(p, 'program', FWD), 'No enemy turret in range');
  place(m, p, s.x + STRUCTURES.sentry.radius + k.range - 3, s.z);
  aimTurret(m, s);
  assert.equal(ab.use(p, 'program', FWD), null);
  const hp = p.hp;
  for (let i = 0; i < 20; i++) aimTurret(m, s);
  assert.equal(s.target, null);
  assert.equal(p.hp, hp);
  m.time += k.duration + 0.1;
  place(m, p, s.x + 8, s.z);
  aimTurret(m, s);
  assert.equal(s.target, p.id);
});

test('overdrive raises speed and fire rate, then ends', () => {
  const { m, p, item, ab } = setup({ base: 'program.overdrive' });
  const k = abilityParams(item);
  const before = { ...m.statsOf(p) };
  ab.use(p, 'program', FWD);
  assert.ok(Math.abs(m.statsOf(p).speed - before.speed * k.speed) < 1e-9);
  assert.ok(Math.abs(m.statsOf(p).fireRate - before.fireRate * k.fireRate) < 1e-9);
  run(m, k.duration + 0.1);
  assert.equal(m.statsOf(p).speed, before.speed);
  assert.equal(m.statsOf(p).fireRate, before.fireRate);
});

test('field beacon is a timed state', () => {
  const { m, p, item, ab } = setup({ base: 'program.beacon' });
  assert.equal(ab.beaconUntil(p), 0);
  ab.use(p, 'program', FWD);
  assert.ok(Math.abs(ab.beaconUntil(p) - (m.time + abilityParams(item).duration)) < 1e-9);
  assert.equal(ab.beaconWeight(p), abilityParams(item).weight);
});

test('stim heals over its duration', () => {
  const { m, p, item, ab } = setup({ base: 'utility.stim' });
  const k = abilityParams(item);
  p.hp = 20;
  ab.use(p, 'utility', FWD);
  run(m, k.duration + 0.2);
  assert.ok(Math.abs(p.hp - Math.min(p.maxHp, 20 + k.heal)) < 2, `hp ${p.hp}`);
});

test('proximity mine arms, triggers on an enemy and credits the owner', () => {
  const { m, p, got, item, ab } = setup({ base: 'utility.mine' });
  const k = abilityParams(item);
  assert.equal(ab.use(p, 'utility', [1, 0, 0]), null);
  const ev = last(got, 'ability');
  assert.match(ev.id, /^m/);
  const foe = enemy(m);
  place(m, foe, ev.x + 0.5, ev.z);
  foe.hp = 10;
  m.tick(0.05);
  assert.equal(foe.alive, true, 'not armed yet');
  place(m, foe, ev.x + 40, ev.z);
  run(m, ABILITIES.mine.armTime + 0.1);
  foe.hp = 30;
  place(m, foe, ev.x + 1, ev.z);
  m.tick(0.05);
  assert.equal(foe.alive, false);
  assert.equal(p.kills, 1);
  assert.ok(got.some((g) => g.t === 'die' && g.by === p.id && g.w === 'mine'));
  assert.ok(got.some((g) => g.t === 'boom' && g.kind === 'mine'));
  assert.equal(last(got, 'ability').id, ev.id);
});

test('decoy draws turret fire and expires', () => {
  const { m, p, got, item, ab } = setup({ base: 'utility.decoy' });
  const s = turret(m, 1);
  place(m, p, s.x + 15, s.z);
  assert.equal(ab.use(p, 'utility', [1, 0, 0]), null); // decoy 2 m further out than p
  const id = last(got, 'ability').id;
  assert.deepEqual(ab.decoys().map((d) => d.id), [id]);
  aimTurret(m, s);
  assert.equal(s.target, id);
  run(m, abilityParams(item).duration + 0.1);
  assert.deepEqual(ab.decoys(), []);
  assert.equal(last(got, 'ability').id, id);
});

test('target flare: own turrets prefer targets near it', () => {
  const { m, p, ab } = setup({ base: 'utility.flare' });
  const s = turret(m, 0);
  const foe = enemy(m);
  const q2 = m.addPlayer({ name: 'X', race: 'terran', team: 1, bot: null, role: 'soldier' });
  m.spawn(q2);
  place(m, foe, s.x + 9, s.z);
  place(m, q2, s.x - 20, s.z);
  aimTurret(m, s);
  assert.equal(s.target, foe.id);
  place(m, p, s.x - 20, s.z + 6);
  assert.equal(ab.use(p, 'utility', [0, -0.6, -0.8]), null);
  aimTurret(m, s);
  assert.equal(s.target, q2.id);
});

test('repair kit: friendly structure in front, capped at maxHp', () => {
  const { m, p, item, ab } = setup({ base: 'utility.repair' });
  const s = turret(m, 0);
  place(m, p, s.x + STRUCTURES.sentry.radius + 3, s.z);
  const o = [p.pos.x, p.pos.y + 1.7, p.pos.z];
  const d = [s.x - o[0], s.y + 1.5 - o[1], s.z - o[2]];
  const l = Math.hypot(...d);
  const aim = d.map((v) => v / l);
  assert.equal(ab.use(p, 'utility', aim), 'That structure is not damaged');
  assert.equal(ab.use(p, 'utility', [-aim[0], aim[1], -aim[2]]), 'Aim at a friendly structure');
  s.hp = s.maxHp - 100;
  assert.equal(ab.use(p, 'utility', aim), null);
  assert.equal(s.hp, s.maxHp);
  s.hp = 10;
  ab.use(p, 'utility', aim);
  assert.equal(s.hp, 10 + abilityParams(item).repair);
});
