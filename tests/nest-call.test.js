// Nest call-for-help, gated (N.5c, DESIGN §17.12): a hit or lured home/flank pack member calls only mates within the kind's
// call radius of the fight, after its delay; entering the nest or hurting the Broodmother still wakes the pack. And the
// rewards split: camp kills give no team alien XP, nest kills a boosted share per kind, nests drop token loot.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { NESTS } from '../shared/game/nests.js';
import { ALIENS } from '../shared/game/aliens-data.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function setup({ seed = 9 } = {}) {
  const m = new Match({ seed, soldiers: 0, settings: {} });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'T', race: 'terran', team: 0, role: 'soldier' });
  run(m, MATCH.firstSpawnTime + 0.5);
  const p = c.player;
  p.hp = p.maxHp = 1e5; p.spawnedAt = -99;
  return { m, p };
}
function place(m, s, x, z) { s.pos.x = x; s.pos.z = z; s.pos.y = m.terrain.heightAt(x, z); }
const nestOf = (m, kind) => m.map.nests.map((x) => m.aliens.nestById(x.id)).find((x) => x.kind === kind);
const awake = (n, except) => [...n.members].filter((a) => a !== except && a.alive && a.def.speed > 0 && a.ai.tp);

/** Moves the pack so that `a` stands alone `gap` m from the rest, except `near` mates within `close` m of it. */
function spread(m, n, a, { gap = 30, near = 1, close = 4 } = {}) {
  const others = [...n.members].filter((x) => x !== a && x.alive && x.def.speed > 0);
  a.pos.x = n.x + gap; a.pos.z = n.z;
  others.forEach((x, i) => {
    if (i < near) { x.pos.x = a.pos.x + close; x.pos.z = a.pos.z + i; } else { x.pos.x = n.x - 6 + i; x.pos.z = n.z - 4; }
    x.pos.y = m.terrain.heightAt(x.pos.x, x.pos.z);
  });
  a.pos.y = m.terrain.heightAt(a.pos.x, a.pos.z);
  for (const x of [a, ...others]) { x.ai.hx = x.pos.x; x.ai.hz = x.pos.z; } // their slots where they stand (no walk home)
  return others;
}

test('a hit home pack member calls only the mates within the call radius, after the delay', () => {
  const { m, p } = setup();
  const n = nestOf(m, 'home');
  const a = [...n.members].find((x) => x.def.speed > 0);
  const others = spread(m, n, a);
  place(m, p, n.x + 20, n.z + 35); // within the pack's leash: past it the retaliation rule answers at once
  m.damageEntity(a, 1, p, 'carbine');
  const at = { ...a.pos }, hold = (s) => { for (let i = 0; i < s * 20; i++) { Object.assign(a.pos, at); run(m, 0.05); } }; // the fight stays where it was hit
  hold(NESTS.call.home.delay * 0.5);
  assert.deepEqual(awake(n, a), [], 'nobody before the delay');
  hold(NESTS.call.home.delay);
  const woke = awake(n, a);
  assert.ok(woke.includes(others[0]), 'the mate next to it came');
  for (const x of others.slice(1)) assert.ok(!woke.includes(x), 'only mates near the fight');
  assert.ok(m.aliens.callStats.joined >= 1);
});

test('walking into the nest still wakes the whole pack', () => {
  const { m, p } = setup();
  const n = nestOf(m, 'home');
  place(m, p, n.x + 2, n.z);
  run(m, 1);
  const walkers = [...n.members].filter((x) => x.def.speed > 0);
  assert.equal(awake(n).length, walkers.length);
  assert.ok(m.aliens.callStats.entered >= 1);
});

test('hurting the Broodmother wakes the pack around it', () => {
  const { m, p } = setup();
  const n = nestOf(m, 'flank');
  place(m, p, n.x + 45, n.z);
  m.damageEntity(n.core, 5, p, 'carbine');
  run(m, 1);
  assert.ok(awake(n).length >= 2, `${awake(n).length} woke`);
});

test('pack aggro is short for home and flank packs (one member can be pulled) and unchanged in the lair', () => {
  const { m } = setup();
  for (const kind of ['home', 'flank']) {
    for (const a of nestOf(m, kind).members) if (a.def.speed > 0) assert.equal(a.aggro, NESTS.aggro[kind][a.type]);
  }
  for (const a of nestOf(m, 'lair').members) if (a.type === 'skitter') assert.equal(a.aggro ?? a.def.aggro, ALIENS.skitter.aggro);
});

test('alien XP: camp kills give none, nest kills a boosted share (flank above home)', () => {
  const xpOf = (pick) => {
    const { m, p } = setup();
    const a = pick(m);
    place(m, p, a.pos.x + 30, a.pos.z);
    const x0 = m.perks.xp(0) + m.perks.level(0) * 1e6;
    m.damageEntity(a, 1e7, p, 'carbine');
    return { gain: m.perks.xp(0) + m.perks.level(0) * 1e6 - x0, base: a.def.xp };
  };
  const camp = xpOf((m) => [...m.camps.sites[0].mobs][0]);
  assert.equal(camp.gain, 0, 'camp mob');
  const boss = xpOf((m) => m.camps.sites[0].boss);
  assert.equal(boss.gain, 0, 'camp boss');
  const home = xpOf((m) => [...nestOf(m, 'home').members].find((x) => x.type === 'skitter'));
  const flank = xpOf((m) => [...nestOf(m, 'flank').members].find((x) => x.type === 'skitter'));
  assert.ok(Math.abs(home.gain - home.base * NESTS.axpMul.home) < 1e-6, `home ${home.gain}`);
  assert.ok(Math.abs(flank.gain - flank.base * NESTS.axpMul.flank) < 1e-6, `flank ${flank.gain}`);
  assert.ok(NESTS.axpMul.flank > NESTS.axpMul.home && NESTS.axpMul.home > 1);
});

test('nest loot: seeded token drops, flank tiers above home', () => {
  const { m } = setup();
  const nr = m.nestRewards;
  const home = nestOf(m, 'home'), flank = nestOf(m, 'flank');
  assert.deepEqual(nr.dropFor(home.id, 'core', 0, 1), nr.dropFor(home.id, 'core', 0, 1));
  const tiers = (id, role) => {
    const out = [];
    for (let i = 0; i < 400; i++) for (const d of nr.dropFor(id, role, i, 1)) out.push(d.tier);
    return out;
  };
  const hm = tiers(home.id, 'member'), fc = tiers(flank.id, 'core'), hc = tiers(home.id, 'core');
  assert.ok(hm.length / 400 < 0.1, `home members drop rarely (${hm.length}/400)`);
  assert.ok(hc.every((t) => t <= 2), 'home: Tier 1-2');
  assert.ok(fc.every((t) => t >= 2 && t <= 3), 'flank: Tier 2-3');
});
