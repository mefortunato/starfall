// Units (DESIGN §17.19 C, M.2): three per race, each with its own body, weapon and way to fight; chosen and paid for at the deploy.
import { unitIssue, unitLines } from '../client/src/loadout-logic.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { RACES, getRace } from '../shared/races.js';
import { yardOptions } from '../shared/game/systems/duel.js';
import { guardTick } from '../shared/game/bot-guard.js';
import { GUARD, GUARD_BOT } from '../shared/game/guard-data.js';
import { UNIT_TIERS, UNITS, unitInfo, unitTier, unitUnlocked, tierOfItems, cleanTier } from '../shared/game/units-data.js';
import { swapCost, loadoutOfItems } from '../shared/game/services-data.js';

const [T1, T2, T3] = UNIT_TIERS;
const run = (m, s) => { for (let i = 0; i < Math.round(s / 0.05); i++) m.tick(0.05); };

test('every race has three units with names of their own, and unknown tiers fall back to the first', () => {
  const names = [];
  for (const id of Object.keys(RACES)) {
    assert.equal(UNITS[id]?.length, 3, id);
    for (const u of UNITS[id]) { assert.ok(u.name && u.weapon && u.text); names.push(u.name); }
  }
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual([undefined, 0, 9, 'x', null].map(cleanTier), [1, 1, 1, 1, 1]);
  assert.equal(unitInfo('nobody', 2).name, UNITS.terran[1].name);
  assert.equal(tierOfItems(['carbine', T2.weapon, 'pistol']), 2);
  assert.equal(tierOfItems(['pistol']), 0);
});

test('the first unit is quick and weak, the top one slow and strong, in attack and guard', () => {
  const up = (f, what) => assert.ok(f(T1) < f(T2) && f(T2) < f(T3), `${what}: ${[T1, T2, T3].map(f)}`);
  for (const k of ['light', 'lunge', 'heavy']) {
    up((u) => u.swings[k].dmg, `${k} damage`); up((u) => u.swings[k].windup, `${k} windup`); up((u) => u.swings[k].interval, `${k} interval`);
  }
  up((u) => u.guard.raise, 'time to raise the guard'); up((u) => -u.guard.stagger, 'stagger a block causes'); up((u) => u.hp, 'health'); up((u) => u.cost, 'price');
  assert.ok(T1.speed > T2.speed && T2.speed > T3.speed);
  assert.ok(T2.guard.arc > T1.guard.arc && T2.guard.fresh > T1.guard.fresh && T2.guard.share < T1.guard.share, 'the second unit guards best');
  assert.ok(T1.swings.light.windup >= 0.4, 'a person can still answer the fastest swing');
});

function person({ tech = ['armory', 'nanolab', 'hold2', 'hold3'], credits = 1000, race = 'graven', loadout = { unit: 1, primary: null } } = {}) {
  const m = new Match({ seed: 9, soldiers: 1, settings: { combat: 'tab' } }), got = [];
  const c = m.addClient((x) => got.push(x));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race, team: 0, role: 'soldier', profession: 'ravager', loadout });
  for (const t of tech) m.teams[0].tech.add(t);
  c.player.credits = credits;
  run(m, MATCH.firstSpawnTime + 0.5);
  assert.ok(c.player.alive);
  return { m, c, p: c.player, got };
}

test('a deploy buys the chosen unit: its health, speed and weapon; death loses it, the choice stays', () => {
  const { m, p, got } = person({ loadout: { unit: 3, primary: null } });
  assert.deepEqual([p.unit, p.arsenal.items], [3, [T3.weapon]]);
  assert.ok(p.maxHp >= getRace('graven').hp + T3.hp);
  assert.ok(Math.abs(m.statsOf(p).speed - T3.speed) < 0.05);
  assert.ok(p.credits < 1000 - T3.cost + 10);
  assert.equal(tierOfItems(got.find((x) => x.t === 'spawn' && x.id === p.id).items), 3, 'others can see which unit it is');
  p.credits = 0;
  m.kill(p, null, 'carbine');
  p.deployReady = true;
  while (!p.alive) { p.credits = 0; m.tick(0.05); }
  assert.deepEqual([p.unit, p.loadout.unit], [1, 3], 'too poor now: the first unit, the choice is remembered');
});

test('a unit needs its structures', () => {
  const has = (...t) => new Set(['armory', ...t]);
  assert.ok(unitUnlocked(1, new Set()) && !unitUnlocked(2, new Set()) && !unitUnlocked(2, has()) && unitUnlocked(2, has('hold2')) && !unitUnlocked(3, has('hold2')) && unitUnlocked(3, has('hold2', 'hold3')));
  assert.equal(person({ tech: ['armory', 'hold2'], loadout: { unit: 3 } }).p.unit, 2);
});

test('the stronghold services change the unit for the difference, keeping the share of health', () => {
  const { m, p } = person();
  const s = m.teams[0].stronghold;
  p.pos = { x: s.x + 17, y: m.terrain.heightAt(s.x + 17, s.z), z: s.z };
  assert.equal(p.unit, 1);
  p.hp = p.maxHp / 2;
  const before = p.credits, have = loadoutOfItems(p.arsenal.items), want = { ...have, unit: 2 };
  const r = m.services.requestSwap(p, want);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual([p.unit, p.arsenal.cur], [2, T2.weapon]);
  assert.ok(Math.abs(p.hp / p.maxHp - 0.5) < 0.01);
  assert.equal(Math.round(before - p.credits), swapCost(have, want).net);
  m.teams[0].tech.delete('hold3');
  run(m, 6);
  assert.equal(m.services.requestSwap(p, { ...have, unit: 3 }).ok, false);
});

/** Two still soldiers of these units in the Duel Yard, facing each other. */
function duel(units, gap = 2.5) {
  const m = new Match(yardOptions({ seed: 5, level: 1, units }));
  while (m.duel.state !== 'fight') m.tick(0.05);
  const [a, b] = [...m.players.values()].sort((p, q) => p.team - q.team);
  for (const p of [a, b]) { p.bot.update = function idle() { this.wish.x = this.wish.z = 0; }; m.guard.clear(p); m.stamina.of(p).v = 100; }
  const { x, z } = m.duel.ring;
  const put = (p, px, yaw) => { p.pos = { x: px, y: m.terrain.heightAt(px, z), z }; p.yaw = yaw; };
  put(a, x, -Math.PI / 2); put(b, x + gap, Math.PI / 2);
  return { m, a, b, g: m.guard, lost: (p) => Math.round(p.maxHp - p.hp) };
}

test('each unit swings with its own time and damage', () => {
  for (const U of UNIT_TIERS) {
    const { m, a, b, g, lost } = duel([U.tier, 1]);
    assert.equal(a.maxHp, 160 + U.hp);
    g.swing(a); run(m, U.swings.light.windup - 0.1);
    assert.equal(lost(b), 0);
    run(m, 0.15);
    assert.equal(lost(b), U.swings.light.dmg);
  }
});

test('the second unit answers a well-timed guard with a stronger blow, once', () => {
  const { m, a, b, g, lost } = duel([1, 2]);
  g.swing(a); run(m, 0.3); g.raise(b); run(m, 0.25);
  assert.equal(lost(b), Math.round(T1.swings.light.dmg * T2.guard.share));
  g.swing(b); run(m, T2.swings.light.windup + 0.05);
  assert.equal(lost(a), Math.round(T2.swings.light.dmg * T2.guard.riposte.mul));
  run(m, T2.swings.light.interval); a.hp = a.maxHp; g.clear(a);
  g.swing(b); run(m, T2.swings.light.windup + 0.05);
  assert.equal(lost(a), T2.swings.light.dmg);
});

test('a block opens the attacker for two swings of the first unit, one of the second and none of the top one', () => {
  for (const [t, blows] of [[1, 2], [2, 1], [3, 0]]) for (const foe of [1, 2, 3]) {
    const { m, a, b, g } = duel([foe, t]);
    g.swing(a); run(m, unitTier(foe).swings.light.windup - 0.3); g.raise(b);
    while (!g.staggered(a)) run(m, 0.05);
    let n = 0; const before = g.stats.hits;
    for (let i = 0; i < 80; i++) { g.swing(b); g.raise(a); run(m, 0.05); if (g.stats.hits > before + n) n++; if (!g.staggered(a) && g.of(a).guardAt !== null) break; }
    run(m, 0.15);   // let a blow under way land: the guard is up in time
    assert.equal(g.stats.hits - before, blows, `unit ${t} after blocking unit ${foe}`);
  }
});

test('the top unit pushes through a guard and hits several with one swing', () => {
  const { m, a, b, g, lost } = duel([3, 2]);
  g.swing(a); run(m, 0.6); g.raise(b); run(m, 0.3);
  assert.equal(lost(b), Math.round(T3.swings.light.dmg * T3.swings.light.through));
  const wide = duel([3, 1]), c = wide.m.addPlayer({ name: 'Third', race: 'terran', team: 1, bot: null, role: 'soldier' });
  Object.assign(c, { alive: true, hp: 500, maxHp: 500, spawnedAt: -99, yaw: 0, vel: { x: 0, y: 0, z: 0 }, arsenal: wide.b.arsenal, pos: { x: wide.a.pos.x + 1.5, y: wide.a.pos.y, z: wide.a.pos.z + 2 } });
  wide.g.swing(wide.a); run(wide.m, T3.swings.light.windup + 0.05);
  assert.equal(wide.lost(wide.b), T3.swings.light.dmg);
  assert.equal(wide.lost(c), T3.swings.light.dmg);
});

test('in a normal match swings also land on creatures and structures, and a guard softens a bite from the front', () => {
  const { m, p } = person();
  const foe = m.teams[1].stronghold, R = 15;
  p.pos = { x: foe.x + R + 2, y: m.terrain.heightAt(foe.x + R + 2, foe.z), z: foe.z }; p.yaw = Math.PI / 2; p.hp = p.maxHp = 1e6;
  const hp = foe.hp;
  assert.equal(m.guard.swing(p), null);
  run(m, T1.swings.light.windup + 0.05);
  assert.ok(foe.hp < hp, 'the stronghold took the blow');
  p.pos = { x: 40, y: m.terrain.heightAt(40, 40), z: 40 }; p.yaw = 0;
  const a = m.aliens.spawn('skitter', p.pos.x, p.pos.z - 1.8);
  a.stunUntil = 1e9; a.hp = a.maxHp = 1e6;
  run(m, 1.5);
  assert.equal(m.guard.swing(p), null);
  run(m, T1.swings.light.windup + 0.05);
  assert.ok(a.hp < 1e6, 'the creature took the blow');
  run(m, 0.5);
  assert.equal(m.guard.raise(p), null);
  run(m, 0.1);
  assert.equal(m.guard.bite(p, { x: p.pos.x, z: p.pos.z - 2 }), GUARD.creature);
  assert.equal(m.guard.bite(p, { x: p.pos.x, z: p.pos.z + 2 }), 1);
});

test('a bot in a normal match answers a blow with its guard, by skill', () => {
  const read = GUARD_BOT.read;
  try {
    GUARD_BOT.read = [0, 1];
    for (const [skill, want] of [[1, true], [0, false]]) {
      const { m, a, b, g } = duel([1, 1]);
      b.bot.skill = skill;
      b.bot.update = function watch() { guardTick(this); };
      g.swing(a);
      let up = false;
      for (let i = 0; i < 12; i++) { m.tick(0.05); up ||= g.of(b).guardAt !== null; }
      assert.equal(up, want, `skill ${skill}`);
      if (want) assert.ok(g.staggered(a));
      run(m, 0.5);
      assert.equal(g.of(b).guardAt, null, 'and lowers it again');
    }
  } finally { GUARD_BOT.read = read; }
});

test('the deploy sheet says why a unit cannot be fielded and what it falls back to', () => {
  const all = new Set(['armory', 'hold2', 'hold3']);
  assert.equal(unitIssue({ unit: 1, tech: new Set(), credits: 0 }), null);
  assert.equal(unitIssue({ unit: 3, tech: all, credits: unitTier(3).cost }), null);
  assert.deepEqual(unitIssue({ unit: 3, tech: new Set(['armory', 'hold2']), credits: 999 }), { kind: 'locked', fallback: 2 });
  assert.deepEqual(unitIssue({ unit: 3, tech: all, credits: unitTier(3).cost - 1 }), { kind: 'cost', fallback: 2 });
  assert.deepEqual(unitIssue({ unit: 2, tech: all, credits: 0 }), { kind: 'cost', fallback: 1 });
  assert.match(unitLines(unitTier(3), { hp: 160 })[1], new RegExp(`^${160 + unitTier(3).hp} health · 10% slower`));
});

test('asking for swings all the time, as a held button does, keeps the exact pace of the unit', () => {
  for (const U of UNIT_TIERS) for (const every of [0.05, 0.15]) {
    const { m, c, p } = person({ loadout: { unit: U.tier, primary: null } }), at = [];
    for (let i = 0, last = null; i < 160; i++) {
      if (i % Math.round(every / 0.05) === 0) m.message(c, { t: 'swing' });
      run(m, 0.05); p.hp = p.maxHp;
      const s = m.guard.of(p).swing;
      if (s && s !== last) { last = s; at.push(s.at); }
    }
    assert.ok(at.length >= 3);
    for (let i = 1; i < at.length; i++) assert.ok(Math.abs(at[i] - at[i - 1] - U.swings.light.interval) < 0.051, `${U.style}: ${at[i] - at[i - 1]}`);
  }
});
