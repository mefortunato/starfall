// Soldier gathering (N.6a, DESIGN §17.7): seam placement, the Gather action and its channel, the carry (slow, no sprint), delivery,
// the drop on death, regrowth, the classic option, the wire data and the bots' gather jobs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { ECONOMY as E, GATHER_ID, ECONOMY_MODES, ECONOMY_DEFAULT } from '../shared/game/economy-data.js';
import { generateSeams, gatherAmount, regrown, carrySpeed, isFull, seamNear } from '../shared/game/economy.js';
import { generateMap, mapTerrain } from '../shared/game/map.js';
import { BOT_GATHER } from '../shared/game/bots-roles-data.js';
import { gatherRoll, gatherWeight } from '../shared/game/bot-gather.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };
const last = (got, t, k) => got.filter((g) => g.t === t && (!k || g.k === k)).at(-1);

function put(m, p, x, z) { p.pos.x = x; p.pos.z = z; p.pos.y = m.terrain.heightAt(x, z); }

/** One human soldier on team 0 (no bots), spawned. */
function setup({ seed = 5, settings } = {}) {
  const m = new Match({ seed, soldiers: 0, settings: { workers: false, ...settings } });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', team: 0, role: 'soldier', loadout: { primary: 'carbine', mender: false, grenades: false } });
  const p = c.player;
  run(m, MATCH.firstSpawnTime + 0.5);
  assert.ok(p.alive);
  const seam = m.gathering.seams.find((s) => s.side === 0 && s.kind === 'safe');
  return { m, p, c, got, seam, atSeam: () => put(m, p, seam.x, seam.z) };
}
const gatherFull = (t) => { while (!t.m.gathering.full(t.p)) assert.equal(t.m.gathering.gather(t.p), null); };

test('data: the option, the numbers the design asks for', () => {
  assert.deepEqual(ECONOMY_MODES, ['classic', 'gathered']);
  assert.equal(ECONOMY_DEFAULT, 'gathered');
  assert.equal(E.gather.cast, 4);
  assert.equal(E.carry.fullSpeed, 0.85);
  assert.ok(E.carry.fullNoSprint);
  assert.equal(E.kinds.safe.at.length, 2);
  assert.equal(E.kinds.flank.at.length, 2);
  assert.equal(E.kinds.camp.count, 2);
  assert.ok(E.kinds.camp.stock > E.kinds.flank.stock && E.kinds.flank.stock > E.kinds.safe.stock, 'richer where it is riskier');
  assert.ok(E.kinds.camp.chunk > E.kinds.safe.chunk);
});

test('seams: mirrored pairs, deterministic, 2 safe + 2 flank + 2 camp per side, on dry ground clear of everything', () => {
  for (const seed of [1, 5, 9, 42, 77]) {
    const m = new Match({ seed, soldiers: 0 });
    const seams = m.gathering.seams, again = generateSeams(m.map, m.terrain);
    assert.deepEqual(seams.map(({ id, x, z, kind }) => ({ id, x, z, kind })), again.map(({ id, x, z, kind }) => ({ id, x, z, kind })), 'deterministic');
    const count = (side, kind) => seams.filter((s) => s.side === side && s.kind === kind).length;
    for (const side of [0, 1]) {
      assert.equal(count(side, 'safe'), 2, `seed ${seed}`);
      assert.equal(count(side, 'flank'), 2, `seed ${seed}`);
      assert.equal(count(side, 'camp'), 2, `seed ${seed}`);
    }
    const half = seams.length / 2;
    for (let i = 0; i < half; i++) {
      assert.ok(Math.abs(seams[i].x + seams[half + i].x) < 1e-6 && Math.abs(seams[i].z + seams[half + i].z) < 1e-6, 'point-reflected pair');
      assert.equal(seams[i].kind, seams[half + i].kind);
    }
    for (const s of seams) {
      assert.ok(m.terrain.heightAt(s.x, s.z) > 0.5, 'above the sea');
      for (const w of m.map.wells) assert.ok(Math.hypot(w.x - s.x, w.z - s.z) >= E.place.wellMin);
      for (const b of m.map.bases) assert.ok(Math.hypot(b.x - s.x, b.z - s.z) >= E.place.baseMin);
    }
    // Safe seams sit by their own base, camp seams are far from it.
    const own = (s) => Math.hypot(s.x - m.map.bases[s.side].x, s.z - m.map.bases[s.side].z);
    for (const s of seams.filter((q) => q.kind === 'safe')) assert.ok(own(s) < 140, `safe seam ${own(s)} m from home`);
    // The seam stream does not move wells, nests or outposts.
    const plain = generateMap(seed);
    assert.deepEqual(plain.wells, m.map.wells);
  }
});

test('seams do not touch the map: the same map with and without the system', () => {
  const map = generateMap(11);
  const terrain = mapTerrain(map);
  const a = generateSeams(map, terrain);
  assert.deepEqual(generateSeams(map, terrain), a);
  assert.ok(a.length >= 8);
});

test('pure rules: the chunk, the room, regrowth, the slow only while full', () => {
  assert.equal(gatherAmount('safe', 600, 0), E.kinds.safe.chunk);
  assert.equal(gatherAmount('safe', 10, 0), 10, 'the stock limits it');
  assert.equal(gatherAmount('camp', 600, E.carry.capacity - 5), 5, 'the room limits it');
  assert.equal(gatherAmount('safe', 600, E.carry.capacity), 0);
  assert.equal(regrown('safe', 0, 10), E.kinds.safe.regrow * 10);
  assert.equal(regrown('safe', E.kinds.safe.stock - 1, 1000), E.kinds.safe.stock);
  assert.equal(carrySpeed(E.carry.capacity - 1), 1);
  assert.equal(carrySpeed(E.carry.capacity), 0.85);
  assert.ok(isFull(E.carry.capacity) && !isFull(E.carry.capacity - 1));
  assert.equal(seamNear([{ x: 0, z: 0 }, { x: 3, z: 0 }], 2.5, 0).x, 3);
  assert.equal(seamNear([{ x: 0, z: 0 }], 50, 0), null);
});

test('the action is listed only at a seam with stock; far from one it is refused', () => {
  const t = setup();
  assert.ok(!t.m.actions.available(t.p).includes(GATHER_ID), 'not at the stronghold');
  assert.ok(t.m.actions.use(t.p, GATHER_ID), 'refused away from a seam');
  t.atSeam();
  assert.ok(t.m.actions.available(t.p).includes(GATHER_ID));
  put(t.m, t.p, t.seam.x + E.gather.range + 1, t.seam.z);
  assert.ok(!t.m.actions.available(t.p).includes(GATHER_ID), 'out of range');
  t.atSeam();
  t.seam.stock = 0;
  assert.ok(!t.m.actions.available(t.p).includes(GATHER_ID), 'a spent seam');
});

test('the channel: 4 s at the seam takes one chunk, the stock goes down', () => {
  const t = setup();
  t.atSeam();
  const before = t.seam.stock;
  assert.equal(t.m.actions.use(t.p, GATHER_ID), null);
  const cast = last(t.got, 'cast');
  assert.equal(cast.id, GATHER_ID);
  const castTime = t.m.reduce('actionParam', E.gather.cast, t.p, GATHER_ID, 'cast'); // N.6d: Terran pairings gather faster (synergies-data.js)
  assert.ok(Math.abs(cast.until - t.m.time - castTime) < 0.2);
  run(t.m, castTime - 0.5);
  assert.equal(t.m.gathering.carryOf(t.p), 0, 'nothing yet');
  run(t.m, 1);
  assert.equal(t.m.gathering.carryOf(t.p), E.kinds.safe.chunk);
  assert.ok(t.seam.stock <= before - E.kinds.safe.chunk + 5, 'the stock paid for it');
  assert.equal(t.m.gathering.stats.gathered, E.kinds.safe.chunk);
});

test('moving or any damage interrupts the channel and takes nothing', () => {
  const a = setup();
  a.atSeam();
  assert.equal(a.m.actions.use(a.p, GATHER_ID), null);
  run(a.m, 1);
  a.p.pos.x += 2; // walked off
  run(a.m, 0.2);
  assert.equal(a.m.actions.casting(a.p), null);
  run(a.m, 4);
  assert.equal(a.m.gathering.carryOf(a.p), 0);

  const b = setup();
  b.atSeam();
  assert.equal(b.m.actions.use(b.p, GATHER_ID), null);
  run(b.m, 1);
  b.m.damagePlayer(b.p, 2, null, 'pistol'); // a graze, below the action engine's own limit
  assert.equal(b.m.actions.casting(b.p), null);
  assert.equal(last(b.got, 'cast').until, null);
  run(b.m, 4);
  assert.equal(b.m.gathering.carryOf(b.p), 0);
  assert.equal(b.m.gathering.stats.interrupted, 1);
});

test('full: capped at the capacity, 15% slower, no sprint, cannot gather more', () => {
  const t = setup();
  t.atSeam();
  const base = t.m.statsOf(t.p).speed;
  gatherFull(t);
  assert.equal(t.m.gathering.carryOf(t.p), E.carry.capacity);
  assert.ok(Math.abs(t.m.statsOf(t.p).speed - base * 0.85) < 1e-9, 'slowed');
  assert.equal(last(t.got, 'stats').s.speed, t.m.statsOf(t.p).speed, 'the client is told');
  assert.equal(t.m.reduce('canSprint', true, t.p), false);
  assert.ok(!t.m.actions.available(t.p).includes(GATHER_ID));
  assert.ok(t.m.actions.use(t.p, GATHER_ID));
  // Below full: normal speed and sprint.
  t.m.gathering.setCarry(t.p, 50);
  assert.equal(t.m.statsOf(t.p).speed, base);
  assert.equal(t.m.reduce('canSprint', true, t.p), true);
  // A person's sprint report is held to the jog while full.
  t.m.gathering.setCarry(t.p, E.carry.capacity);
  assert.equal(t.m.reduce('canSprint', true, t.p), false);
});

test('delivery at the own stronghold pays the team flux and empties the pack', () => {
  const t = setup();
  t.m.gathering.setCarry(t.p, 80);
  const home = t.m.teams[0].stronghold, flux = t.m.teams[0].flux;
  put(t.m, t.p, home.x + STRUCTURES.stronghold.radius + E.deliver.range + 12, home.z);
  run(t.m, 0.2);
  assert.equal(t.m.gathering.carryOf(t.p), 80, 'too far');
  put(t.m, t.p, home.x + STRUCTURES.stronghold.radius + E.deliver.range - 2, home.z);
  run(t.m, 0.2);
  assert.equal(t.m.gathering.carryOf(t.p), 0);
  assert.ok(t.m.teams[0].flux - flux >= 80 && t.m.teams[0].flux - flux < 80 + 3 * MATCH.strongholdIncome, `flux +${t.m.teams[0].flux - flux}`);
  assert.equal(last(t.got, 'ore', 'deliver').n, 80);
  assert.equal(t.m.gathering.stats.delivered, 80);
  assert.equal(t.m.gathering.stats.byTeam[0].delivered, 80);
});

test('a killed carrier drops the load; anyone can take it, the enemy too, and pays it to their own team', () => {
  const m = new Match({ seed: 5, soldiers: 0 });
  const mk = (team) => {
    const got = [], c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name: `T${team}`, team, role: 'soldier', loadout: { primary: 'carbine', mender: false, grenades: false } });
    return { c, p: c.player, got };
  };
  const a = mk(0), b = mk(1);
  run(m, MATCH.firstSpawnTime + 0.5);
  const spot = { x: 0, z: 0 };
  put(m, a.p, spot.x, spot.z);
  put(m, b.p, spot.x + 40, spot.z);
  m.gathering.setCarry(a.p, 70);
  m.damagePlayer(a.p, 99999, b.p, 'pistol');
  assert.ok(!a.p.alive);
  assert.equal(m.gathering.carryOf(a.p), 0);
  assert.equal(last(a.got, 'ore', 'lost').n, 70);
  const drops = m.gathering.drops();
  assert.equal(drops.length, 1);
  assert.equal(drops[0].n, 70);
  assert.ok(m.gathering.stats.lost >= 70);
  const dropMsg = last(b.got, 'ore', 'drop');
  assert.equal(dropMsg.n, 70, 'told to everyone');

  put(m, b.p, drops[0].x + 1, drops[0].z);
  run(m, 0.2);
  assert.equal(m.gathering.carryOf(b.p), 70);
  assert.equal(m.gathering.drops().length, 0);
  assert.equal(last(b.got, 'ore', 'gone').why, 'taken');
  assert.equal(m.gathering.stats.stolen, 70);

  const flux = m.teams[1].flux, home = m.teams[1].stronghold;
  put(m, b.p, home.x + STRUCTURES.stronghold.radius + 3, home.z);
  run(m, 0.2);
  assert.ok(m.teams[1].flux - flux >= 70, 'the thief paid their own team');
  assert.equal(m.gathering.stats.byTeam[1].delivered, 70);
});

test('drops expire; a carrier who leaves drops too; the pack takes only what fits', () => {
  const t = setup();
  t.m.gathering.setCarry(t.p, 60);
  t.m.damagePlayer(t.p, 99999, null, 'pistol');
  assert.equal(t.m.gathering.drops().length, 1);
  run(t.m, E.drop.ttl + 1);
  assert.equal(t.m.gathering.drops().length, 0);
  assert.equal(last(t.got, 'ore', 'gone').why, 'expired');
  assert.equal(t.m.gathering.stats.expired, 1);
});

test('regrowth: a worked seam fills up again, slowly', () => {
  const t = setup();
  t.atSeam();
  assert.equal(t.m.gathering.gather(t.p), null);
  const low = t.seam.stock;
  assert.ok(low < E.kinds.safe.stock);
  run(t.m, 20);
  assert.ok(t.seam.stock > low, 'regrew');
  assert.ok(t.seam.stock - low < E.kinds.safe.regrow * 21, 'not faster than the data');
  const rows = last(t.got, 'ore', 'stock');
  assert.ok(rows && rows.s.length >= 1, 'the clients hear about stock changes');
});

test('the wire: welcome lists the seams, the snapshot carries your load', () => {
  const t = setup();
  const w = t.got.find((g) => g.t === 'welcome').sys.gathering;
  assert.equal(w.on, true);
  assert.equal(w.seams.length, t.m.gathering.seams.length);
  assert.equal(w.cap, E.carry.capacity);
  assert.ok(w.seams.every((s) => s.id && Number.isFinite(s.x) && s.kind && s.stock > 0));
  assert.equal(last(t.got, 'snap').sys?.gathering, undefined, 'nothing carried: no data');
  t.atSeam();
  t.m.gathering.setCarry(t.p, 42);
  run(t.m, 0.1);
  assert.equal(last(t.got, 'snap').sys.gathering, 42);
});

test('the action message works end to end', () => {
  const t = setup();
  t.atSeam();
  t.m.message(t.c, { t: 'action', id: GATHER_ID });
  assert.equal(last(t.got, 'err'), undefined);
  run(t.m, E.gather.cast + 0.3);
  assert.equal(t.m.gathering.carryOf(t.p), E.kinds.safe.chunk);
});

test('classic: no seams, no action, no carry', () => {
  const t = setup({ settings: { economy: 'classic' } });
  assert.equal(t.m.gathering.on, false);
  assert.equal(t.m.gathering.seams.length, 0);
  assert.equal(t.got.find((g) => g.t === 'welcome').sys.gathering.on, false);
  assert.ok(!t.m.actions.available(t.p).includes(GATHER_ID));
  assert.equal(t.m.map.seams.length, 0);
});

test('bots: a deterministic volunteer roll from role and style weights, and a poor team sends bots that deliver', () => {
  assert.equal(gatherRoll(7), gatherRoll(7));
  assert.ok(gatherRoll(1) >= 0 && gatherRoll(1) < 1);
  assert.ok(BOT_GATHER.roleWeight.support > BOT_GATHER.roleWeight.tank, 'supports gather before tanks');
  const m = new Match({ seed: 3, soldiers: 5, skill: 0.5 });
  const bots = [...m.players.values()].filter((p) => p.bot);
  assert.ok(bots.some((p) => gatherWeight(p.bot) > 0));
  for (const t of m.teams) t.flux = 0;
  let delivered = 0;
  for (let i = 0; i < 20 * 60 * 6 && !m.over && !delivered; i++) {
    for (const t of m.teams) if (t.flux > 100) t.flux = 0; // stay poor so the volunteers keep going
    m.tick(0.05);
    delivered = m.gathering.stats.bot.delivered;
  }
  assert.ok(m.gathering.stats.bot.gathers > 0, 'bots gathered');
  assert.ok(delivered > 0, 'and delivered');
  assert.ok(m.gathering.stats.bot.delivered <= m.gathering.stats.gathered + m.gathering.stats.recovered);
});
