// Aim target vs fighting target in the shared sim (DESIGN §16.8): `p.engaged` kept by the match, the `combat` intent
// message (engage, switch, leave, chain), validation of the fighting target, chain combat, the "in combat" state, and
// actions using the aim before the fighting target. Arena: soldier p on flat ground, a frozen enemy e `gap` m along +x.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { COMBAT } from '../shared/game/combat-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { ENGAGE } from '../shared/game/auto-attack-data.js';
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
  const foes = others.filter((q) => q.team === 1);
  const [e, e2] = foes;
  const friend = others.find((q) => q.team === 0);
  for (const q of [e, e2, friend]) { m.spawn(q); q.hp = q.maxHp = 1e9; }
  for (const q of others) if (![e, e2, friend].includes(q)) { q.alive = false; q.respawnAt = 1e9; q.bot = null; }
  p.bot = null;
  stand(p, x0, z0); stand(e, x0 + gap, z0); stand(e2, x0 + gap + 8, z0 + 1); stand(friend, x0 + 3, z0 + 3);
  p.arsenal.cur = 'pistol';
  p.arsenal.ammo.pistol = Infinity;
  got.length = 0;
  const id = (q) => m.combat.idOf(q);
  /** Run the combat loop n steps of 0.05 s (no bots, no movement). */
  const run = (n) => { for (let i = 0; i < n; i++) { m.time += 0.05; m.combat.tick(0.05); } };
  const send = (msg) => m.message(c, msg);
  const last = (t) => got.filter((x) => x.t === t).at(-1);
  return { m, p, c, e, e2, friend, got, x0, z0, stand, id, run, send, last };
}

test('engage: Q with an aim engages it; p.engaged mirrors it; out of weapon range is allowed and attacks wait', () => {
  const { m, p, e, id, run, send } = arena({ gap: 72 }); // pistol range is 60 m; soldiers see 80 m (an unseen enemy cannot be engaged, B.3)
  assert.equal(p.engaged, null);
  send({ t: 'target', id: id(e) });
  assert.equal(m.combat.engagedOf(p), null, 'aiming alone never fights');
  send({ t: 'combat', on: 1 });
  assert.equal(m.combat.engagedOf(p), id(e));
  assert.equal(p.engaged, id(e));
  assert.equal(m.combat.stats.engages, 1);
  const hp = e.hp;
  run(20);
  assert.equal(e.hp, hp, 'out of range: no attacks');
  assert.equal(m.combat.engagedOf(p), id(e), 'but still engaged');
  e.pos.x = p.pos.x + 10; e.pos.y = m.terrain.heightAt(e.pos.x, e.pos.z) + 0.2;
  run(20);
  assert.ok(e.hp < hp, 'in range: attacks resume without pressing anything');
});

test('engage: an explicit id engages it without changing the aim; the aim is never attacked', () => {
  const { m, p, e, e2, id, run, send } = arena();
  send({ t: 'target', id: id(e2) });
  send({ t: 'combat', on: 1, id: id(e) });
  assert.equal(m.combat.engagedOf(p), id(e));
  assert.equal(m.combat.targetOf(p), id(e2));
  const h2 = e2.hp;
  run(20);
  assert.equal(e2.hp, h2, 'the aim takes no auto-attack');
  assert.ok(e.hp < e.maxHp);
});

test('switch: Tab changes only the aim; engaging the aim switches the fighting target and stays in combat', () => {
  const { m, p, e, e2, id, run, send } = arena();
  send({ t: 'target', id: id(e) });
  send({ t: 'combat', on: 1 });
  send({ t: 'target', id: id(e2) }); // Tab
  assert.equal(m.combat.engagedOf(p), id(e), 'Tab does not change the fighting target');
  assert.equal(m.combat.targetOf(p), id(e2));
  send({ t: 'combat', on: 1, id: id(e2) }); // Q: aim differs from the fighting target
  assert.equal(m.combat.engagedOf(p), id(e2));
  assert.equal(m.combat.stats.switches, 1);
  const h = e2.hp;
  run(10);
  assert.ok(e2.hp < h);
  send({ t: 'target', id: null }); // clearing the aim leaves combat alone
  assert.equal(m.combat.engagedOf(p), id(e2));
});

test('leave: on 0 ends combat; the aim stays; engaging the same target again is not a switch', () => {
  const { m, p, e, id, send } = arena();
  send({ t: 'target', id: id(e) });
  send({ t: 'combat', on: 1 });
  send({ t: 'combat', on: 1 });
  assert.equal(m.combat.stats.switches, 0);
  send({ t: 'combat', on: 0 });
  assert.equal(m.combat.engagedOf(p), null);
  assert.equal(p.engaged, null);
  assert.equal(m.combat.targetOf(p), id(e));
});

test('invalid targets are refused with a reason; a refused request keeps the current fight', () => {
  const { m, p, e, e2, id, send, last } = arena();
  send({ t: 'combat', on: 1 });
  assert.equal(m.combat.engagedOf(p), null);
  assert.equal(last('combat').reason, 'no_target', 'no aim, no id');
  assert.equal(m.combat.engage(p, 'nonsense'), 'invalid');
  assert.equal(m.combat.engage(p, 'p9999'), 'invalid');
  assert.equal(m.combat.engage(p, 7), 'invalid');
  assert.equal(m.combat.engage(p, id(p)), 'self');
  assert.equal(m.combat.engage(p, id(e)), null);
  e2.alive = false;
  assert.equal(m.combat.engage(p, id(e2)), 'dead');
  assert.equal(m.combat.engagedOf(p), id(e), 'the fight goes on');
  const msg = last('combat');
  assert.deepEqual([msg.ok, msg.reason, msg.id], [false, 'dead', id(e)]);
  e2.alive = true;
  e2.pos.x = p.pos.x + COMBAT.selectRange + 5;
  assert.equal(m.combat.engage(p, id(e2)), 'range', 'beyond the select range');
});

test('a target of your own team is refused (except a friend with the Mender in hand); the check runs every tick', () => {
  const { m, p, e, friend, id, run, send, last } = arena();
  send({ t: 'combat', on: 1, id: id(friend) });
  assert.equal(m.combat.engagedOf(p), null);
  assert.equal(last('combat').reason, 'team');
  p.arsenal.items.push('mender'); p.arsenal.cur = 'mender';
  assert.equal(m.combat.engage(p, id(friend)), null, 'the Mender fights for friends');
  p.arsenal.cur = 'pistol'; // swapped weapons: the friend is no longer a valid fighting target
  run(1);
  assert.equal(m.combat.engagedOf(p), null);
  assert.equal(last('combat').reason, 'team');
  assert.equal(m.combat.engage(p, id(e)), null);
  const commander = [...m.players.values()].find((q) => q.role === 'commander' && q.team === 1);
  if (commander) assert.notEqual(m.combat.engage(p, id(commander)), null, 'a commander is no soldier to fight');
});

test('the fighting target is dropped when it dies, leaves the match, drifts out of select range or cloaks', () => {
  const { m, p, e, id, run, last } = arena();
  m.combat.engage(p, id(e));
  e.alive = false;
  run(1);
  assert.equal(m.combat.engagedOf(p), null);
  assert.deepEqual(last('combat'), { t: 'combat', id: null, reason: 'dead' });

  const b = arena();
  b.m.combat.engage(b.p, b.id(b.e));
  b.m.removePlayer(b.e); // out of the match
  b.run(1);
  assert.equal(b.m.combat.engagedOf(b.p), null);
  assert.equal(b.last('combat').reason, 'invalid');

  const r = arena();
  r.m.combat.engage(r.p, r.id(r.e));
  r.e.pos.x = r.p.pos.x + COMBAT.selectRange * COMBAT.selectSlack + 5;
  r.run(1);
  assert.equal(r.m.combat.engagedOf(r.p), null);
  assert.equal(r.last('combat').reason, 'range');

  const k = arena({ gap: 20 });
  k.m.combat.engage(k.p, k.id(k.e));
  k.m.abilities = { ...k.m.abilities, isCloaked: (q) => q === k.e };
  k.run(1);
  assert.equal(k.m.combat.engagedOf(k.p), null);
  assert.equal(k.last('combat').reason, 'cloaked');
});

test('dying leaves combat; the dead cannot engage', () => {
  const { m, p, e, id, run } = arena();
  m.combat.engage(p, id(e));
  p.alive = false;
  run(1);
  assert.equal(m.combat.engagedOf(p), null);
  assert.equal(m.combat.engage(p, id(e)), 'dead');
});

test('chain off: combat ends at the kill', () => {
  const { m, p, e, id, run } = arena();
  assert.deepEqual(m.combat.optionsOf(p), { chain: false });
  m.combat.engage(p, id(e));
  e.alive = false;
  run(2);
  assert.equal(m.combat.engagedOf(p), null);
  assert.equal(m.combat.stats.chains, 0);
});

test('chain on: a lost fighting target is replaced by the nearest valid enemy and combat goes on', () => {
  const { m, p, e, e2, id, run, send, last } = arena();
  send({ t: 'combat', chain: 1 });
  assert.deepEqual(m.combat.optionsOf(p), { chain: true });
  assert.equal(m.combat.engagedOf(p), null, 'the flag alone engages nothing');
  send({ t: 'combat', on: 1, id: id(e) });
  e.alive = false;
  run(1);
  assert.equal(m.combat.engagedOf(p), id(e2));
  assert.equal(m.combat.stats.chains, 1);
  assert.deepEqual(last('combat'), { t: 'combat', id: id(e2), chain: 1 });
  const h = e2.hp;
  run(10);
  assert.ok(e2.hp < h, 'keeps shooting');
  // Nothing left in range and sight: combat ends.
  m.los = () => false;
  e2.alive = false;
  run(1);
  assert.equal(m.combat.engagedOf(p), null);
  send({ t: 'combat', chain: 0 });
  assert.deepEqual(m.combat.optionsOf(p), { chain: false });
});

test('old clients: `attack` is an alias, and persist or auto on means chain on', () => {
  const { m, p, e, id, send } = arena();
  send({ t: 'attack', persist: true });
  assert.deepEqual(m.combat.optionsOf(p), { chain: true });
  send({ t: 'attack', persist: false, auto: false });
  assert.deepEqual(m.combat.optionsOf(p), { chain: false });
  send({ t: 'attack', auto: 1 });
  assert.deepEqual(m.combat.optionsOf(p), { chain: true });
  send({ t: 'target', id: id(e) });
  send({ t: 'attack', on: true });
  assert.equal(m.combat.engagedOf(p), id(e));
  send({ t: 'attack', on: false });
  assert.equal(m.combat.engagedOf(p), null);
});

test('in combat: engaged, or damaged within ENGAGE.hurtWindow seconds', () => {
  const { m, p, e, id } = arena();
  assert.equal(m.combat.inCombat(p), false);
  m.combat.engage(p, id(e));
  assert.equal(m.combat.inCombat(p), true);
  m.combat.disengage(p);
  assert.equal(m.combat.inCombat(p), false);
  m.damagePlayer(p, 1, e, 'pistol');
  assert.equal(m.combat.inCombat(p), true, 'just hurt');
  m.time += ENGAGE.hurtWindow - 0.1;
  assert.equal(m.combat.inCombat(p), true);
  m.time += 0.2;
  assert.equal(m.combat.inCombat(p), false, 'the window passed');
  p.alive = false;
  m.combat.engage(p, id(e));
  assert.equal(m.combat.inCombat(p), false, 'the dead are not in combat');
});

test('the snapshot me carries the fighting target, the attack state and the in-combat flag', () => {
  const { m, p, e, e2, id, send, got } = arena();
  send({ t: 'target', id: id(e2) });
  send({ t: 'combat', on: 1, id: id(e) });
  got.length = 0;
  m.snapshot();
  const me = got.find((x) => x.t === 'snap').me;
  assert.equal(me[4], id(e), 'the fighting target, not the aim');
  assert.ok(me[5] >= 1);
  assert.equal(me[6], 1);
  void p;
});

test('outnumbered DEF counts enemies engaged with you, not ones merely aiming at you', () => {
  const { m, p, e, e2, id } = arena();
  m.combat.setTarget(e, id(p)); m.combat.setTarget(e2, id(p));
  assert.equal(m.combat.attackersOf(p), 0);
  m.combat.engage(e, id(p)); m.combat.engage(e2, id(p));
  assert.equal(m.combat.attackersOf(p), 2);
});

test('actions: the explicit target (the client aim) first, then the match aim, then the fighting target', () => {
  const { m, p, e, e2, friend, id } = arena();
  const A = m.actions;
  const enemyAction = A.available(p).map((x) => A.get(x)).find((r) => r.target === 'enemy' && r.kind === 'weapon' && !r.cast && !r.cost.charge);
  assert.ok(enemyAction, 'a pistol special to try');
  const used = [];
  const old = m.combat.resolveAttack;
  m.combat.resolveAttack = (a, tid, o) => { used.push(tid); return old(a, tid, o); };
  const fresh = () => { used.length = 0; p.arsenal.ammo.pistol = 99; A.reset(p); };
  // The fighting target only.
  m.combat.engage(p, id(e));
  fresh();
  assert.equal(A.use(p, enemyAction.id, null), null);
  assert.ok(used.includes(id(e)), `falls back to the fighting target: ${used}`);
  // An aim on a friend does not fit an enemy action: still the fighting target.
  m.combat.setTarget(p, id(friend));
  fresh();
  assert.equal(A.use(p, enemyAction.id, null), null);
  assert.ok(used.includes(id(e)));
  // A hostile aim wins.
  m.combat.setTarget(p, id(e2));
  fresh();
  assert.equal(A.use(p, enemyAction.id, null), null);
  assert.ok(used.includes(id(e2)) && !used.includes(id(e)));
  // The explicit id wins over both.
  m.combat.setTarget(p, null);
  fresh();
  assert.equal(A.use(p, enemyAction.id, id(e2)), null);
  assert.ok(used.includes(id(e2)));
  m.combat.resolveAttack = old;
});

test('a cast holds the auto-attack but keeps the fight', () => {
  const { m, p, e, id, run } = arena();
  m.combat.engage(p, id(e));
  const realCasting = m.actions.casting;
  m.actions.casting = () => ({ id: 'x', until: m.time + 9 });
  const h = e.hp;
  run(20);
  assert.equal(e.hp, h, 'no shots while casting');
  assert.equal(m.combat.engagedOf(p), id(e));
  m.actions.casting = realCasting;
  run(20);
  assert.ok(e.hp < h);
});
