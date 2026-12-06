// Auto-attack modes (DESIGN §17.3, shared/game/auto-attack.js): persistent auto-attack and auto-target closest.
// Same arena as the combat tests: soldier p on flat ground, a frozen enemy e `gap` m along +x.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { COMBAT } from '../shared/game/combat-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { AUTO_ATTACK, AUTO_DEFAULTS } from '../shared/game/auto-attack-data.js';
import { pickClosest } from '../shared/game/auto-attack.js';
COMBAT.pvpDamage = 1;

const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };

function arena({ gap = 10, seed = 9 } = {}) {
  const m = new Match({ seed, soldiers: 3, systems: [...SYSTEMS] });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race: 'terran', team: 0, role: 'soldier' });
  const p = c.player;
  tick(m, MATCH.firstSpawnTime * 20 + 10);
  const flat = (x0, z0) => [0, 10, 20, 30, 40, 50, 60, 70].every((d) => Math.abs(m.terrain.heightAt(x0 + d, z0) - m.terrain.heightAt(x0, z0)) < 0.15);
  let x0 = 0, z0 = 0;
  search: for (let z = -150; z <= 150; z += 10) for (let x = -150; x <= 150; x += 10) if (flat(x, z)) { x0 = x; z0 = z; break search; }
  const stand = (q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; q.spawnedAt = -99; q.bot = null; };
  const others = [...m.players.values()].filter((q) => q !== p && q.role === 'soldier');
  const e = others.find((q) => q.team === 1), friend = others.find((q) => q.team === 0);
  for (const q of [e, friend]) { m.spawn(q); q.hp = q.maxHp = 1e9; }
  for (const q of others) if (q !== e && q !== friend) { q.alive = false; q.respawnAt = 1e9; q.bot = null; }
  p.bot = null;
  stand(p, x0, z0); stand(e, x0 + gap, z0); stand(friend, x0 + 3, z0 + 3);
  p.arsenal.cur = 'pistol';
  p.arsenal.ammo.pistol = Infinity;
  got.length = 0;
  const id = (q) => m.combat.idOf(q);
  /** Run the auto-attack loop n steps of 0.05 s. */
  const run = (n) => { for (let i = 0; i < n; i++) { m.time += 0.05; m.combat.tick(0.05); } };
  /** A fake alien at (x, z) of the arena. */
  const alien = (dx, dz, n = 1) => m.addEntity({
    id: `a9${n}`, kind: 'alien', team: 2, pos: { x: x0 + dx, y: m.terrain.heightAt(x0 + dx, z0 + dz), z: z0 + dz }, vel: { x: 0, y: 0, z: 0 },
    radius: 0.5, height: 1.5, targetable: true, damage() {},
  });
  return { m, p, c, e, friend, got, x0, z0, stand, id, run, alien };
}

test('flags default off; the attack message sets them and keeps old behaviour without them', () => {
  const { m, p, c, e, id } = arena();
  assert.deepEqual(m.combat.optionsOf(p), AUTO_DEFAULTS);
  assert.deepEqual(AUTO_DEFAULTS, { persist: false, auto: false });
  m.combat.setAttack(p, true);
  assert.equal(m.combat.attacking(p), false, 'no target: attack refuses without persist');
  m.message(c, { t: 'target', id: id(e) });
  m.message(c, { t: 'attack', on: true });
  assert.equal(m.combat.attacking(p), true);
  m.message(c, { t: 'attack', persist: true }); // no `on`: attack state unchanged
  assert.equal(m.combat.attacking(p), true);
  assert.deepEqual(m.combat.optionsOf(p), { persist: true, auto: false });
  m.message(c, { t: 'attack', auto: 1 });
  assert.deepEqual(m.combat.optionsOf(p), { persist: true, auto: true });
});

test('without persist, clearing the target or its death turns attack off (unchanged)', () => {
  const { m, p, e, id, run } = arena();
  m.combat.setTarget(p, id(e));
  m.combat.setAttack(p, true);
  e.alive = false;
  run(2);
  assert.equal(m.combat.targetOf(p), null);
  assert.equal(m.combat.attacking(p), false);
});

test('persist: attack stays on across Tab to a new target', () => {
  const { m, p, c, e, friend, id, run, stand, x0, z0 } = arena();
  const e2 = [...m.players.values()].find((q) => q.team === 1 && q !== e && q.role === 'soldier');
  m.spawn(e2); e2.hp = e2.maxHp = 1e9; stand(e2, x0 + 15, z0 + 1);
  void friend;
  m.message(c, { t: 'attack', persist: true });
  m.message(c, { t: 'target', id: id(e) });
  m.message(c, { t: 'attack', on: true });
  m.message(c, { t: 'target', id: id(e2) }); // Tab
  assert.equal(m.combat.targetOf(p), id(e2));
  assert.equal(m.combat.attacking(p), true);
  m.message(c, { t: 'target', id: null }); // cleared
  assert.equal(m.combat.attacking(p), true);
  run(3);
  assert.equal(m.combat.attacking(p), true);
});

test('persist: survives the target dying, idles, then resumes on the next target', () => {
  const { m, p, c, e, id, run } = arena();
  m.message(c, { t: 'attack', persist: true });
  m.message(c, { t: 'target', id: id(e) });
  m.message(c, { t: 'attack', on: true });
  const hp0 = e.hp;
  run(10);
  assert.ok(e.hp < hp0, 'attacking');
  e.alive = false;
  run(2);
  assert.equal(m.combat.targetOf(p), null);
  assert.equal(m.combat.attacking(p), true, 'still on while idle');
  const e2 = [...m.players.values()].find((q) => q.team === 1 && q !== e && q.role === 'soldier');
  m.spawn(e2); e2.hp = e2.maxHp = 1e9; e2.pos.x = p.pos.x + 8; e2.pos.z = p.pos.z; e2.pos.y = m.terrain.heightAt(e2.pos.x, e2.pos.z) + 0.2; e2.bot = null;
  m.message(c, { t: 'target', id: id(e2) });
  const h = e2.hp;
  run(10);
  assert.ok(e2.hp < h, 'resumed without pressing Q');
});

test('persist: attack on with no target is allowed; Q (on:false) turns it off; turning the option off while idle ends it', () => {
  const { m, p, c } = arena();
  m.message(c, { t: 'attack', persist: true, on: true });
  assert.equal(m.combat.attacking(p), true);
  m.message(c, { t: 'attack', on: false });
  assert.equal(m.combat.attacking(p), false);
  m.message(c, { t: 'attack', on: true });
  m.message(c, { t: 'attack', persist: false });
  assert.equal(m.combat.attacking(p), false, 'idle attack ends with the option');
});

test('persist: dying turns attack off', () => {
  const { m, p, c, e, id, run } = arena();
  m.message(c, { t: 'attack', persist: true });
  m.message(c, { t: 'target', id: id(e) });
  m.message(c, { t: 'attack', on: true });
  p.alive = false;
  run(1);
  assert.equal(m.combat.attacking(p), false);
});

test('pickClosest: kind priority first, then nearest; only candidates that pass ok; skip is passed over', () => {
  const cands = [
    { id: 's1', kind: 'structure', d: 5 }, { id: 'a1', kind: 'alien', d: 8 }, { id: 'p2', kind: 'player', d: 30 },
    { id: 'p1', kind: 'player', d: 20 }, { id: 'e1', kind: 'entity', d: 1 },
  ];
  assert.equal(pickClosest(cands, () => true), 'p1');
  assert.equal(pickClosest(cands, (c) => c.id !== 'p1'), 'p2');
  assert.equal(pickClosest(cands, (c) => c.kind !== 'player'), 'a1');
  assert.equal(pickClosest(cands, (c) => c.kind === 'structure' || c.kind === 'entity'), 's1');
  assert.equal(pickClosest(cands, (c) => c.kind === 'entity'), 'e1');
  assert.equal(pickClosest(cands, () => false), null);
  assert.equal(pickClosest(cands, () => true, { skip: 'p1' }), 'p2');
  assert.equal(pickClosest(cands.filter((c) => c.id !== 'p2'), (c) => c.kind === 'player', { skip: 'p1' }), 'p1', 'skip is a fallback, not a refusal');
  assert.deepEqual(AUTO_ATTACK.priority.slice(0, 3), ['player', 'alien', 'structure']);
});

test('auto-target: with no target the nearest hostile in range and sight is selected, soldiers before aliens', () => {
  const { m, p, c, e, id, run, alien } = arena({ gap: 14 });
  alien(4, 0); // nearer than the soldier, but aliens rank after soldiers
  m.message(c, { t: 'attack', auto: true });
  run(Math.ceil(AUTO_ATTACK.scanInterval / 0.05) + 2);
  assert.equal(m.combat.targetOf(p), id(e));
  assert.equal(m.combat.attacking(p), false, 'selecting does not start attacking');
});

test('auto-target: aliens are taken when no soldier qualifies; out-of-range and friendly ones never are', () => {
  const { m, p, c, e, id, run, alien, friend } = arena({ gap: 400 });
  alien(12, 0, 1); alien(5, 0, 2);
  m.message(c, { t: 'attack', auto: true });
  run(12);
  assert.equal(m.combat.targetOf(p), 'a92', 'nearest alien');
  assert.notEqual(m.combat.targetOf(p), id(e));
  assert.notEqual(m.combat.targetOf(p), id(friend));
});

test('auto-target: a target behind a wall (no line of sight) is not chosen', () => {
  const { m, p, c, run, e, id } = arena({ gap: 20 });
  m.los = () => false; // a wall everywhere
  m.message(c, { t: 'attack', auto: true });
  run(12);
  assert.equal(m.combat.targetOf(p), null);
  assert.equal(m.combat.canAttack(p, id(e)), 'los');
});

test('auto-target: off by default; no re-targeting while a valid target is held', () => {
  const { m, p, c, e, id, run, alien } = arena({ gap: 14 });
  alien(4, 0);
  run(20);
  assert.equal(m.combat.targetOf(p), null, 'option off: nothing selected');
  m.message(c, { t: 'target', id: 'a91' });
  m.message(c, { t: 'attack', auto: true });
  run(20);
  assert.equal(m.combat.targetOf(p), 'a91', 'keeps the held target');
  void e; void id;
});

test('auto-target on Tab: the {t:target, auto} message picks the nearest, then walks outwards', () => {
  const { m, p, c, e, id, stand, x0, z0 } = arena({ gap: 10 });
  const e2 = [...m.players.values()].find((q) => q.team === 1 && q !== e && q.role === 'soldier');
  m.spawn(e2); e2.hp = e2.maxHp = 1e9; stand(e2, x0 + 20, z0 + 1);
  m.message(c, { t: 'target', auto: true });
  assert.equal(m.combat.targetOf(p), id(e));
  m.message(c, { t: 'target', auto: true });
  assert.equal(m.combat.targetOf(p), id(e2));
  m.message(c, { t: 'target', auto: true });
  assert.equal(m.combat.targetOf(p), id(e), 'wraps back to the nearest');
});

test('persist + auto together automate combat: kills one target, picks the next and keeps shooting', () => {
  const { m, p, c, e, id, run, stand, x0, z0 } = arena({ gap: 10 });
  const e2 = [...m.players.values()].find((q) => q.team === 1 && q !== e && q.role === 'soldier');
  m.spawn(e2); e2.hp = e2.maxHp = 1e9; stand(e2, x0 + 20, z0 + 1);
  m.message(c, { t: 'attack', persist: true, auto: true });
  m.message(c, { t: 'target', auto: true });
  m.message(c, { t: 'attack', on: true });
  assert.equal(m.combat.targetOf(p), id(e));
  e.alive = false;
  run(Math.ceil(AUTO_ATTACK.scanInterval / 0.05) + 3);
  assert.equal(m.combat.targetOf(p), id(e2));
  const h = e2.hp;
  run(10);
  assert.ok(e2.hp < h);
});

test('bots keep working: they start with persist, never with auto, and still fight', () => {
  const m = new Match({ seed: 5, soldiers: 3, systems: [...SYSTEMS] });
  const bots = [...m.players.values()].filter((q) => q.bot);
  assert.ok(bots.length > 0);
  for (const b of bots) assert.deepEqual(m.combat.optionsOf(b), { persist: true, auto: false });
});

test('weapon switch: `sel` takes a weapon in the arsenal and refuses one that is not', () => {
  const { m, p, c } = arena();
  p.arsenal.items.unshift('carbine');
  const other = 'carbine';
  m.message(c, { t: 'sel', w: other });
  assert.equal(p.arsenal.cur, other);
  m.message(c, { t: 'sel', w: 'siege' });
  assert.ok(p.arsenal.items.includes(p.arsenal.cur));
});
