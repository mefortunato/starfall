// The Hive Tyrant (P2.6): dormant until threat 4, slam, summon, enrage, death loot.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import aliensSystem from '../shared/game/systems/aliens.js';
import inventorySystem from '../shared/game/systems/inventory.js';
import { ALIENS, TYRANT } from '../shared/game/aliens-data.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };
const place = (m, q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z); };

/** A match with inventory + aliens, one human soldier per entry in `offsets` (metres from the Tyrant), and a Tyrant. */
// Open ground (lanes: false): the Tyrant and the soldiers are placed by coordinates.
function setup({ threat = 1, offsets = [[6, 0]] } = {}) {
  const m = new Match({ seed: 9, soldiers: 0, settings: { lanes: false }, systems: [inventorySystem, (mm) => { mm.map.nests = []; return aliensSystem(mm); }] });
  m.threat = threat;
  const got = [];
  const players = offsets.map((_, i) => {
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name: `P${i}`, race: 'terran', team: i % 2, role: 'soldier' });
    return c.player;
  });
  run(m, MATCH.firstSpawnTime + 0.5);
  const [b0] = m.map.bases;
  const tx = b0.x * 0.4, tz = b0.z * 0.4;
  const ty = m.aliens.spawn('tyrant', tx, tz);
  players.forEach((p, i) => { place(m, p, tx + offsets[i][0], tz + offsets[i][1]); p.spawnedAt = -99; p.hp = p.maxHp = 100000; });
  got.length = 0;
  return { m, players, ty, got, tx, tz };
}
const kinds = (got, kind) => got.filter((g) => g.t === 'alienatk' && g.kind === kind);

test('tyrant data: real stats, a brain id and a tuning block', () => {
  assert.equal(ALIENS.tyrant.brain, 'tyrant');
  assert.ok(ALIENS.tyrant.hp >= 4000 && ALIENS.tyrant.xp >= 100);
  assert.equal(TYRANT.wakeThreat, 4);
  assert.equal(TYRANT.loot.tier, 4);
});

test('dormant below threat 4: stays put, ignores soldiers, cannot be hurt or targeted', () => {
  const { m, players, ty, got, tx, tz } = setup({ threat: 3 });
  const hp = ty.hp;
  run(m, 6);
  assert.ok(ty.dormant && !ty.targetable);
  assert.equal(ty.pos.x, tx);
  assert.equal(ty.pos.z, tz);
  assert.equal(players[0].hp, 100000);
  m.damageEntity(ty, 500, players[0]);
  assert.equal(ty.hp, hp);
  assert.ok(!got.some((g) => g.t === 'alert'));
  // the client must be told it is asleep (welcome row's trailing flag) so it never offers it as a target
  const row = m.welcome(players[0]).sys.aliens.aliens.find((r) => r[0] === ty.id);
  assert.ok(row, 'the Tyrant is in the welcome list');
  assert.equal(row[7], 1);
});

test('wakes at threat 4 with an alert, hp scaled by threat, then goes for the nearest soldier', () => {
  const { m, players, ty, got } = setup({ threat: 3, offsets: [[11.5, 0]] });
  run(m, 1);
  assert.ok(ty.dormant);
  m.threat = 4;
  run(m, 0.2);
  assert.ok(!ty.dormant && ty.targetable);
  assert.ok(got.some((g) => g.t === 'alert' && g.m === TYRANT.wakeMsg));
  assert.ok(got.some((g) => g.t === 'alienwake' && g.id === ty.id));
  assert.equal(ty.maxHp, ALIENS.tyrant.hp * (1 + TYRANT.threatScale * 3));
  const d0 = Math.hypot(players[0].pos.x - ty.pos.x, players[0].pos.z - ty.pos.z);
  run(m, 2);
  assert.ok(Math.hypot(players[0].pos.x - ty.pos.x, players[0].pos.z - ty.pos.z) < d0 - 1);
});

test('slam: telegraphed, then hurts and knocks back soldiers in the radius, not outside it', () => {
  const near = [TYRANT.slam.trigger + 2.4 - 1, 0];            // inside the trigger distance and the blast
  const far = [0, TYRANT.slam.splash + 12];                    // well outside the blast
  const { m, players, ty, got, tx } = setup({ threat: 4, offsets: [near, far] });
  const [a, b] = players;
  ty.def = { ...ty.def, speed: 0 };                            // hold still so the geometry is fixed
  const pushes = [];
  a.client.send = (msg) => { if (msg.t === 'push') pushes.push(msg); };
  let slammed = false;
  for (let i = 0; i < 20 * 8 && !slammed; i++) { m.tick(0.05); slammed = kinds(got, 'slam').length > 0; }
  assert.ok(slammed, 'a slam happened');
  assert.ok(ty.tyrant.slamReady > m.time);
  assert.ok(a.hp < 100000, 'soldier in radius hurt');
  assert.equal(b.hp, 100000, 'soldier outside unhurt');
  assert.ok(pushes.length > 0, 'knock-back sent to the soldier in the radius');
  assert.equal(pushes[0].v[0] > 0, a.pos.x > tx);
});

test('summons skitters while fighting, never above the cap', () => {
  const { m, ty, got } = setup({ threat: 4, offsets: [[11, 0]] });
  ty.def = { ...ty.def, speed: 0 };
  run(m, TYRANT.summon.every * 0.5 + 1);
  const kids = m.aliens.list().filter((a) => a.type === 'skitter');
  assert.ok(kids.length >= TYRANT.summon.count, `got ${kids.length}`);
  assert.ok(kids.every((k) => k.parent === ty));
  assert.ok(kinds(got, 'summon').length >= 1);
  run(m, TYRANT.summon.every * 6);
  assert.ok(ty.kids.size <= TYRANT.summon.cap);
});

test('enrages at low hp: faster, harder', () => {
  const { m, ty } = setup({ threat: 4, offsets: [[40, 0]] });
  run(m, 0.2);
  const speed = ty.def.speed, scale = ty.scale;
  ty.hp = ty.maxHp * (TYRANT.enrage.hpFrac - 0.05);
  run(m, 0.2);
  assert.ok(ty.tyrant.enraged);
  assert.ok(ty.def.speed > speed && ty.scale > scale);
});

test('dies to enough damage: alert, Tier 4 crate at the body, onAlienKilled, no second Tyrant', () => {
  const { m, players, ty, got } = setup({ threat: 4, offsets: [[50, 0]] });
  const kills = [];
  m.systems.push({ id: 'spy', onAlienKilled: (a, k, team) => kills.push({ a, k, team }) });
  run(m, 0.2);
  const x = ty.pos.x, z = ty.pos.z;
  m.damageEntity(ty, ty.maxHp + 1, players[0]);
  assert.ok(!ty.alive);
  assert.equal(kills.length, 1);
  assert.equal(kills[0].a, ty);
  assert.equal(kills[0].team, players[0].team);
  assert.ok(got.some((g) => g.t === 'alert' && g.m === TYRANT.deathMsg));
  const crates = [...m.inventory.crates.values()];
  assert.equal(crates.length, 1);
  assert.equal(crates[0].items.length, 1);
  assert.equal(crates[0].items[0].tier, 4);
  assert.ok(Math.hypot(crates[0].x - x, crates[0].z - z) < 0.01);
  assert.ok(got.some((g) => g.t === 'loot'));
  // A regrown Tyrant is removed again: the boss is once per match.
  const again = m.aliens.spawn('tyrant', x, z);
  assert.ok(!again.alive);
});

test('the loot roll is seeded: the same seed gives the same item', () => {
  const roll = () => {
    const { m, players, ty } = setup({ threat: 4, offsets: [[50, 0]] });
    run(m, 0.2);
    m.damageEntity(ty, ty.maxHp + 1, players[0]);
    const it = [...m.inventory.crates.values()][0].items[0];
    return JSON.stringify({ b: it.base, t: it.tier, tr: it.traits });
  };
  assert.equal(roll(), roll());
});
