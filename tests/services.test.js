// Stronghold services (DESIGN §17.4): the services screen (enter / exit, protection, validated
// loadout swaps) and the auto-heal around the stronghold.

import test from 'node:test';
import assert from 'node:assert/strict';
import { makeArsenal } from '../shared/game/arsenal.js';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES, WEAPONS } from '../shared/game/data.js';
import { SERVICES as S, swapCost } from '../shared/game/services-data.js';
import { canUseServices, inHealZone, healBlocked, strongholdDistance } from '../shared/game/systems/services.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };
const last = (got, t) => got.filter((g) => g.t === t).at(-1);

/** A match with one human soldier on team 0 (no bots), spawned. */
function setup({ tech = [], credits = 500 } = {}) {
  const m = new Match({ seed: 5, soldiers: 0, settings: { extras: false } });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', team: 0, role: 'soldier', loadout: { primary: 'carbine', mender: false, grenades: false } });
  const p = c.player;
  for (const r of tech) m.teams[0].tech.add(r);
  p.credits = credits;
  run(m, MATCH.firstSpawnTime + 0.5);
  assert.ok(p.alive);
  p.credits = credits;
  return { m, p, c, got };
}

/** Puts p `d` metres from the edge of their stronghold. */
function at(m, p, d, team = p.team) {
  const s = m.teams[team].stronghold;
  p.pos.x = s.x + STRUCTURES.stronghold.radius + d;
  p.pos.z = s.z;
  p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z);
}

/** An enemy soldier standing `d` metres from p. */
function enemyAt(m, p, d) {
  const e = m.addPlayer({ name: 'Foe', race: 'terran', team: 1 - p.team, bot: null, role: 'soldier' });
  e.alive = true; e.hp = e.maxHp = 100;
  e.arsenal = makeArsenal({ primary: null });
  e.pos = { x: p.pos.x + d, y: p.pos.y, z: p.pos.z };
  e.vel = { x: 0, y: 0, z: 0 };
  return e;
}

test('services is registered and exposes its helpers', () => {
  const { m, p } = setup();
  assert.ok(m.services);
  at(m, p, 3);
  assert.equal(canUseServices(m, p), true);
  assert.equal(strongholdDistance(m, p) < S.enterRadius, true);
});

test('enter and exit: needs to be close, closes on leaving, on the button and on death', () => {
  const { m, p, c, got } = setup();
  at(m, p, S.enterRadius + 5);
  m.message(c, { t: 'svc', on: true });
  assert.equal(m.services.isOpen(p), false);
  assert.ok(last(got, 'err'));

  at(m, p, 3);
  m.message(c, { t: 'svc', on: true });
  assert.equal(m.services.isOpen(p), true);
  assert.deepEqual(last(got, 'svc'), { t: 'svc', on: true });

  run(m, 0.2);
  assert.equal(m.services.isOpen(p), true);
  at(m, p, S.stayRadius + 3);
  run(m, 0.1);
  assert.equal(m.services.isOpen(p), false);
  assert.equal(last(got, 'svc').why, 'left');

  at(m, p, 3);
  m.message(c, { t: 'svc', on: true });
  m.message(c, { t: 'svc', on: false });
  assert.equal(m.services.isOpen(p), false);
  assert.equal(last(got, 'svc').why, 'closed');

  m.message(c, { t: 'svc', on: true });
  m.kill(p, null, null);
  assert.equal(m.services.isOpen(p), false);
});

test('an open screen protects: no damage taken, no attacking', () => {
  const { m, p, c } = setup();
  const e = enemyAt(m, p, 8);
  at(m, p, 3);
  e.pos.x = p.pos.x + 8; e.pos.z = p.pos.z; e.pos.y = p.pos.y;
  m.message(c, { t: 'svc', on: true });
  const hp = p.hp;
  m.damagePlayer(p, 40, e, 'carbine');
  assert.equal(p.hp, hp);
  assert.equal(p.alive, true);

  // Attacking: the target is cleared and nothing can be selected-and-fired.
  const eid = m.combat.idOf(e);
  m.message(c, { t: 'target', id: eid });
  m.message(c, { t: 'attack', on: true });
  const ehp = e.hp;
  run(m, 1);
  assert.equal(m.combat.targetOf(p), null);
  assert.equal(e.hp, ehp);

  // Closed: damage lands again.
  m.message(c, { t: 'svc', on: false });
  m.damagePlayer(p, 10, e, 'carbine');
  assert.ok(p.hp < hp);
});

test('a swap changes the arsenal, charges the difference and tells the client', () => {
  const { m, p, c, got } = setup({ tech: ['armory', 'nanolab'], credits: 500 });
  at(m, p, 3);
  m.message(c, { t: 'svc', on: true });
  assert.equal(p.arsenal.items[0], 'carbine');
  const before = p.credits;
  const have = { primary: 'carbine', mender: false, grenades: false };
  const want = { primary: 'scatter', mender: true, grenades: true };
  m.message(c, { t: 'swap', ...want });
  assert.deepEqual(p.arsenal.items, ['scatter', 'blade', 'pistol', 'mender', 'grenade']);
  const cost = swapCost(have, want);
  assert.equal(p.credits, before - cost.net);
  const msg = last(got, 'arsenal');
  assert.deepEqual(msg.items, p.arsenal.items);
  assert.equal(msg.credits, Math.floor(p.credits));

  // Going back refunds a share of the price.
  run(m, S.swapCooldown + 0.1);
  const mid = p.credits;
  m.message(c, { t: 'swap', ...have });
  assert.deepEqual(p.arsenal.items, ['carbine', 'blade', 'pistol']);
  assert.ok(p.credits > mid - 1, 'a cheaper loadout does not cost more');
});

test('a locked weapon and an unaffordable swap are refused, changing nothing', () => {
  const { m, p, c, got } = setup({ credits: 500 });
  at(m, p, 3);
  m.message(c, { t: 'svc', on: true });
  const locked = Object.keys(WEAPONS).filter((id) => ['rail', 'launcher', 'scatter'].includes(id)).find((id) => !(WEAPONS[id].req || []).every((r) => m.teams[0].tech.has(r)));
  assert.ok(locked, 'some primary starts locked');
  const items = [...p.arsenal.items], credits = p.credits;
  m.message(c, { t: 'swap', primary: locked, mender: false, grenades: false });
  assert.deepEqual(p.arsenal.items, items);
  assert.equal(p.credits, credits);
  assert.match(last(got, 'err').m, /unlocked/);

  for (const r of WEAPONS[locked].req || []) m.teams[0].tech.add(r);
  p.credits = 0;
  m.message(c, { t: 'swap', primary: locked, mender: false, grenades: false });
  assert.deepEqual(p.arsenal.items, items);
  assert.match(last(got, 'err').m, /Not enough/);

  p.credits = 5000;
  m.message(c, { t: 'swap', primary: 'bogus', mender: false, grenades: false });
  assert.deepEqual(p.arsenal.items, items);
  m.message(c, { t: 'swap', primary: locked, mender: false, grenades: false });
  assert.equal(p.arsenal.items[0], locked);
});

test('swaps need the screen open and a place near the stronghold', () => {
  const { m, p, c } = setup({ tech: ['armory'], credits: 500 });
  at(m, p, 3);
  m.message(c, { t: 'swap', primary: null, mender: false, grenades: false });
  assert.equal(p.arsenal.items[0], 'carbine', 'closed screen: refused');
  const r = m.services.requestSwap(p, { primary: null, mender: false, grenades: false });
  assert.equal(r.ok, true, 'the helper works for bots without the screen');
  assert.deepEqual(p.arsenal.items, ['blade', 'pistol']);
  at(m, p, 40);
  assert.equal(m.services.requestSwap(p, { primary: 'carbine' }).ok, false);
});

test('auto-heal restores the data rate near the own stronghold only', () => {
  const { m, p } = setup();
  at(m, p, 5);
  p.hp = p.maxHp * 0.5; p.lastHurt = -99;
  const hp = p.hp;
  assert.equal(inHealZone(m, p), true);
  assert.equal(healBlocked(m, p), false);
  run(m, 1);
  assert.ok(Math.abs(p.hp - (hp + p.maxHp * S.heal.perSecond)) < 1.5, `healed ${p.hp - hp}`);
  assert.ok(m.healTicks > 0);

  // Outside the radius, and at the enemy stronghold: nothing.
  at(m, p, S.heal.radius + 10);
  p.hp = p.maxHp * 0.5;
  run(m, 1);
  assert.equal(p.hp, p.maxHp * 0.5);
  at(m, p, 5, 1);
  p.hp = p.maxHp * 0.5; p.lastHurt = -99;
  assert.equal(inHealZone(m, p), false);
});

test('healing needs a moment without damage, and stops at full hp', () => {
  const { m, p } = setup();
  at(m, p, 5);
  p.hp = 50; p.lastHurt = m.time;
  run(m, 1);
  assert.equal(p.hp, 50, 'just hurt: blocked');
  run(m, S.heal.hurtDelay);
  assert.ok(p.hp > 50);
  p.hp = p.maxHp;
  run(m, 1);
  assert.equal(p.hp, p.maxHp);
});

test('an enemy soldier nearby turns healing off', () => {
  const { m, p } = setup();
  at(m, p, 5);
  p.hp = 50; p.lastHurt = -99;
  const e = enemyAt(m, p, S.heal.enemyRadius - 5);
  assert.equal(healBlocked(m, p), true);
  run(m, 1);
  assert.equal(p.hp, 50);
  e.pos.x += 30;
  assert.equal(healBlocked(m, p), false);
  run(m, 1);
  assert.ok(p.hp > 50);
});

test('an alien nearby turns healing off', () => {
  const { m, p, got } = setup();
  at(m, p, 5);
  p.hp = 50; p.lastHurt = -99;
  const a = m.aliens.spawn('skitter', p.pos.x + 10, p.pos.z);
  assert.ok(a, 'alien spawned');
  a.dormant = false; a.hp = a.maxHp;
  a.ai = { ...a.ai };
  assert.equal(healBlocked(m, p), true);
  m.tick(0.05);
  assert.equal(last(got, 'heal').s, 2);
  const hp = p.hp;
  m.aliens.despawn(a);
  run(m, 1);
  assert.ok(p.hp > hp);
  assert.equal(last(got, 'heal').s, 1);
});
