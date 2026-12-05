// The stat hook: systems change a soldier's stats through playerStats(stats, p), and movement,
// the arsenal, spawn health, damage, regeneration and healing read the combined stats.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { STAT_KEYS, baseStats, combineStats, sameStats } from '../shared/game/stats.js';
import { makeArsenal, consume, startReload, update, canFire, magSize, setArsenalStats } from '../shared/game/arsenal.js';
import { moveBody } from '../shared/game/physics.js';
import { Colliders } from '../shared/collision.js';
import { WEAPONS, MATCH } from '../shared/game/data.js';
import { COMBAT, WEAPON_COMBAT } from '../shared/game/combat-data.js';
COMBAT.pvpDamage = 1; // these tests assert raw damage numbers
import { getRace } from '../shared/races.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };

/** A system that applies `mods` (a stats-like object, may be changed later) to players matching `who`. */
const statProbe = (mods, who = () => true) => () => ({
  id: 'statProbe',
  playerStats: (stats, p) => (who(p) ? combineStats(stats, mods) : stats),
});

const soldiers = (m) => [...m.players.values()].filter((p) => p.role === 'soldier');

test('baseStats is neutral and fresh; combineStats multiplies and adds maxHp, def and crit', () => {
  const a = baseStats(), b = baseStats();
  assert.notEqual(a, b);
  assert.deepEqual(Object.keys(a).sort(), [...STAT_KEYS].sort());
  for (const k of STAT_KEYS) assert.equal(a[k], ['maxHp', 'def', 'crit'].includes(k) ? 0 : 1);
  const c = combineStats({ ...a, speed: 1.5, maxHp: 20 }, { ...a, speed: 2, maxHp: 5, reload: 0.75 });
  assert.equal(c.speed, 3);
  assert.equal(c.maxHp, 25);
  assert.equal(c.reload, 0.75);
  assert.equal(c.fireRate, 1);
  const d = combineStats({ ...a, def: 2, crit: 0.05, ar: 1.5 }, { ...a, def: 3, crit: 0.1, ar: 2 });
  assert.deepEqual([d.def, d.ar], [5, 3]);
  assert.ok(Math.abs(d.crit - 0.15) < 1e-12);
  assert.ok(sameStats(combineStats(a, b), a));
  assert.ok(!sameStats(c, a));
});

test('neutral stats change nothing: a neutral playerStats system plays out the same match', () => {
  const neutral = () => ({ id: 'neutral', playerStats: (stats) => stats });
  const a = new Match({ seed: 21, soldiers: 2 });
  const b = new Match({ seed: 21, soldiers: 2, systems: [...SYSTEMS, neutral] });
  run(a, 90); run(b, 90);
  const state = (m) => [...m.players.values()].map((p) => [p.id, p.pos.x, p.pos.y, p.pos.z, p.hp, p.maxHp, p.kills, p.damage]);
  assert.deepEqual(state(a), state(b));
  // (Bots level up and use actions by now, so stats need not be base ones: they must match between the runs.)
  for (const p of soldiers(a)) if (p.alive) assert.ok(sameStats(a.statsOf(p), b.statsOf(b.players.get(p.id))));
});

test('moveBody: speed 1.5 moves a body 1.5 times as fast; jump scales the jump', () => {
  const terrain = { heightAt: () => 10 };
  const race = getRace('terran');
  const go = (stats) => {
    const b = { pos: { x: 0, y: 10, z: 0 }, vel: { x: 0, y: 0, z: 0 }, onGround: true };
    for (let i = 0; i < 40; i++) moveBody(b, 1, 0, true, false, 0.05, race, terrain, new Colliders(), undefined, 0, stats);
    return b.pos.x;
  };
  const neutral = go(undefined), fast = go({ ...baseStats(), speed: 1.5 });
  assert.equal(go(baseStats()), neutral);
  assert.ok(Math.abs(fast / neutral - 1.5) < 1e-9, `${fast} vs ${neutral}`);

  const jump = (stats) => {
    const b = { pos: { x: 0, y: 10, z: 0 }, vel: { x: 0, y: 0, z: 0 }, onGround: true };
    moveBody(b, 0, 0, false, true, 0.01, race, terrain, new Colliders(), undefined, 0, stats);
    return b.vel.y;
  };
  assert.ok(jump({ ...baseStats(), jump: 1.5 }) > jump(baseStats()));
});

test('bots move with their stats', () => {
  const topSpeed = (systems) => {
    const m = new Match({ seed: 8, soldiers: 2, systems });
    let top = 0;
    for (let i = 0; i < (MATCH.firstSpawnTime + 20) * 20; i++) {
      m.tick(0.05);
      for (const p of soldiers(m)) if (p.alive && p.onGround) top = Math.max(top, Math.hypot(p.vel.x, p.vel.z) / getRace(p.race).speed);
    }
    return top;
  };
  const neutral = topSpeed(SYSTEMS), fast = topSpeed([...SYSTEMS, statProbe({ speed: 1.5 })]);
  assert.ok(fast > neutral * 1.3, `bots with speed 1.5 top out at ${fast}, neutral at ${neutral}`);
});

test('maxHp is added to the race health at spawn', () => {
  const m = new Match({ seed: 5, soldiers: 2, systems: [statProbe({ maxHp: 25 }, (p) => p.team === 0)] });
  run(m, MATCH.firstSpawnTime + 3);
  for (const p of soldiers(m)) {
    assert.ok(p.alive);
    const extra = p.team === 0 ? 25 : 0;
    assert.equal(p.maxHp, getRace(p.race).hp + extra);
    assert.equal(p.hp, p.maxHp);
  }
});

test('dmgPlayers, dmgTaken and dmgStructures scale damage', () => {
  const mods = { dmgPlayers: 2, dmgTaken: 1, dmgStructures: 3 };
  const m = new Match({ seed: 6, soldiers: 1, systems: [statProbe(mods, (p) => p.team === 0)] });
  run(m, MATCH.firstSpawnTime + 3);
  const [a] = soldiers(m).filter((p) => p.team === 0);
  const [v] = soldiers(m).filter((p) => p.team === 1);
  a.spawnedAt = v.spawnedAt = -99; // past spawn protection
  v.hp = v.maxHp = 1000;
  m.damagePlayer(v, 10, a, 'pistol');
  assert.equal(v.hp, 980, 'attacker deals double damage');

  // Victim takes half damage.
  m.systems.push({ id: 'armor', playerStats: (s, p) => (p === v ? { ...s, dmgTaken: 0.5 } : s) });
  m.refreshStats(v);
  m.damagePlayer(v, 10, a, 'pistol');
  assert.equal(v.hp, 970, 'double dealt × half taken');
  m.damagePlayer(v, 10, null, null);
  assert.equal(v.hp, 965, 'no attacker: only dmgTaken applies');

  const s = m.teams[1].stronghold, before = s.hp;
  m.damageStructure(s, 10, a);
  assert.ok(Math.abs(before - s.hp - 30) < 1e-9, 'structure damage tripled');
});

test('regen and heal stats scale regeneration and mender healing', () => {
  const m = new Match({ seed: 6, soldiers: 1, systems: [statProbe({ regen: 2, heal: 3 })] });
  const p = soldiers(m)[0];
  p.race = 'lumen';
  run(m, MATCH.firstSpawnTime + 3);
  p.hp = 10; p.lastHurt = -99;
  m.tick(0.05);
  const regen = getRace('lumen').regen;
  assert.ok(Math.abs(p.hp - 10 - regen * 2 * 0.05) < 1e-9, 'regen doubled');

  // Mender: heal a teammate standing right in front.
  const mendOnce = (heal) => {
    const mm = new Match({ seed: 6, soldiers: 2, systems: [statProbe({ heal })] });
    run(mm, MATCH.firstSpawnTime + 3);
    const [h, q] = soldiers(mm).filter((s) => s.team === 0);
    h.race = q.race = 'terran';
    q.pos = { x: h.pos.x + 2, y: h.pos.y, z: h.pos.z };
    q.hp = 10;
    h.arsenal.items.push('mender'); h.arsenal.ammo.mender = Infinity; h.arsenal.cur = 'mender';
    mm.combat.setTarget(h, mm.combat.idOf(q));
    mm.combat.setAttack(h, true);
    mm.combat.tick(0.05);
    return q.hp - 10;
  };
  const [lo, hi] = WEAPON_COMBAT.mender.heal, base = mendOnce(1);
  assert.ok(base >= lo && base <= hi, `mender heals ${base}`);
  assert.ok(Math.abs(mendOnce(3) - 3 * base) < 1e-9, 'heal stat triples healing');
});

test('arsenal honours fireRate, magazine and reload', () => {
  const loadout = { primary: 'carbine', mender: false, grenades: false };
  const w = WEAPONS.carbine;
  const plain = makeArsenal(loadout);
  assert.equal(plain.ammo.carbine, w.mag);
  assert.equal(magSize(plain, 'carbine'), w.mag);

  const stats = { ...baseStats(), fireRate: 2, magazine: 1.5, reload: 0.5 };
  const a = makeArsenal(loadout, stats);
  assert.equal(a.stats, stats);
  assert.equal(a.ammo.carbine, Math.round(w.mag * 1.5));
  assert.equal(magSize(a, 'pistol'), Math.round(WEAPONS.pistol.mag * 1.5));
  assert.equal(magSize(makeArsenal(loadout, { ...baseStats(), magazine: 0.001 }), 'carbine'), 1, 'at least one round');

  consume(a, 0); consume(plain, 0);
  assert.ok(Math.abs(a.nextFire - WEAPON_COMBAT.carbine.interval / 2) < 1e-12);
  assert.ok(Math.abs(plain.nextFire - WEAPON_COMBAT.carbine.interval) < 1e-12);

  a.ammo.carbine = 0;
  assert.ok(startReload(a, 10));
  assert.ok(Math.abs(a.reloadUntil - (10 + w.reload * 0.5)) < 1e-12);
  update(a, 10 + w.reload * 0.5);
  assert.equal(a.ammo.carbine, Math.round(w.mag * 1.5));
  assert.ok(canFire(a, 11));

  // Smaller magazine after a stats change: rounds above it are lost.
  setArsenalStats(a, baseStats());
  assert.equal(a.ammo.carbine, w.mag);
  assert.equal(startReload(a, 20), false, 'full magazine');
});

test('refreshStats sends stats to the client only when they change', () => {
  const mods = { speed: 1 };
  const m = new Match({ seed: 9, soldiers: 1, systems: [statProbe(mods)] });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'P', team: 0, role: 'soldier' });
  const p = c.player;
  const sent = () => got.filter((g) => g.t === 'stats');
  run(m, MATCH.firstSpawnTime + 1);
  assert.ok(p.alive);
  assert.equal(sent().length, 0, 'neutral stats at spawn: nothing sent');
  assert.ok(sameStats(m.statsOf(p), baseStats()));

  mods.speed = 1.25;
  m.refreshStats(p);
  assert.equal(sent().length, 1);
  assert.equal(sent()[0].s.speed, 1.25);
  assert.equal(m.statsOf(p).speed, 1.25);
  m.refreshStats(p);
  assert.equal(sent().length, 1, 'unchanged: nothing sent');

  mods.fireRate = 1.5;
  m.refreshStats(p);
  assert.equal(sent().length, 2);
  assert.equal(p.arsenal.stats.fireRate, 1.5, 'the soldier arsenal follows the stats');
});
