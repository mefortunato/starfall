// Chain combat helpers (DESIGN §16.8, shared/game/auto-attack.js): the closest-hostile pick chain combat uses. Engaging,
// switching and chaining themselves are covered by tests/engage.test.js.
// Same arena as the combat tests: soldier p on flat ground, a frozen enemy e `gap` m along +x.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { COMBAT } from '../shared/game/combat-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { AUTO_ATTACK, AUTO_DEFAULTS } from '../shared/game/auto-attack-data.js';
import { BOT } from '../shared/game/bots-data.js';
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

test('closestHostile: the nearest hostile in range and sight, soldiers before aliens; it selects nothing by itself', () => {
  const { m, p, e, id, alien } = arena({ gap: 14 });
  alien(4, 0); // nearer than the soldier, but aliens rank after soldiers
  assert.equal(m.combat.closestHostile(p), id(e));
  assert.equal(m.combat.targetOf(p), null, 'no aim is set');
  assert.equal(m.combat.engagedOf(p), null, 'and nothing is engaged');
});

test('closestHostile: aliens are taken when no soldier qualifies; out-of-range and friendly ones never are', () => {
  const { m, p, e, id, alien, friend } = arena({ gap: 400 });
  alien(12, 0, 1); alien(5, 0, 2);
  assert.equal(m.combat.closestHostile(p), 'a92', 'nearest alien');
  assert.notEqual(m.combat.closestHostile(p), id(e));
  assert.notEqual(m.combat.closestHostile(p), id(friend));
});

test('closestHostile: a target behind a wall (no line of sight) is not chosen; skip walks outwards', () => {
  const { m, p, e, id, stand, x0, z0 } = arena({ gap: 10 });
  const e2 = [...m.players.values()].find((q) => q.team === 1 && q !== e && q.role === 'soldier');
  m.spawn(e2); e2.hp = e2.maxHp = 1e9; stand(e2, x0 + 20, z0 + 1);
  assert.equal(m.combat.closestHostile(p, id(e)), id(e2));
  m.los = () => false; // a wall everywhere
  assert.equal(m.combat.closestHostile(p), null);
  assert.equal(m.combat.canAttack(p, id(e)), 'los');
});

test('the old persist / auto options are gone: one chain flag, off by default; bots use it through setOptions', () => {
  const m = new Match({ seed: 5, soldiers: 3, systems: [...SYSTEMS] });
  assert.deepEqual(AUTO_DEFAULTS, { chain: false });
  const bots = [...m.players.values()].filter((q) => q.bot);
  assert.ok(bots.length > 0);
  for (const b of bots) assert.deepEqual(m.combat.optionsOf(b), { chain: !!BOT.combat.chain });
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
