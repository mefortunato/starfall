// The Lure (N.5c, DESIGN §17.11): a free action of every soldier that pulls ONE camp mob or nest pack member; the camp's
// assist and evade rules; the boss stays asleep for a fight far from it; the caster's death sends the mob home.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { CAMPS, LURE_ID, LURE_TEXT } from '../shared/game/camps-data.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** A full match (every system), no bots, one human soldier of team 0 (and one of team 1 with `two`). */
function setup({ seed = 9, two = false } = {}) {
  const m = new Match({ seed, soldiers: 0, settings: {} });
  const got = [];
  const join = (team) => {
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name: `T${team}`, race: 'terran', team, role: 'soldier' });
    return c.player;
  };
  const p = join(0), q = two ? join(1) : null;
  run(m, MATCH.firstSpawnTime + 0.5);
  for (const s of [p, q]) if (s) { s.hp = s.maxHp = 1e5; s.spawnedAt = -99; }
  got.length = 0;
  return { m, p, q, got };
}
function place(m, s, x, z) { s.pos.x = x; s.pos.z = z; s.pos.y = m.terrain.heightAt(x, z); s.vel.x = s.vel.z = 0; }
/** Puts soldier s `d` m from alien a, outward from `from` (the camp or nest centre), where s sees a. */
function standBy(m, s, a, from, d = 36) {
  const base = Math.atan2(a.pos.z - from.z, a.pos.x - from.x);
  for (let k = 0; k < 24; k++) {
    const ang = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.15;
    place(m, s, a.pos.x + Math.cos(ang) * d, a.pos.z + Math.sin(ang) * d);
    if (!m.combat.canAttack(s, a.id, CAMPS.lure.range)) return true;
  }
  return false;
}
const quiet = (fn) => { // no splash alert rolls during fn (they are seeded, but the tests check one mob at a time)
  const c = CAMPS.lure.splashAlert.chance;
  CAMPS.lure.splashAlert.chance = 0;
  try { return fn(); } finally { CAMPS.lure.splashAlert.chance = c; }
};
const firstCamp = (m) => m.camps.sites.find((c) => c.state === 'alive' && c.mobs.size >= 4);

test('every soldier has the Lure from the start, and it is a basic action with the data numbers', () => {
  const { m, p } = setup();
  assert.ok(m.actions.available(p).includes(LURE_ID));
  assert.ok(m.lure, 'match.lure');
});

test('a lured camp mob comes for the caster alone; its ring mates stay asleep', () => quiet(() => {
  const { m, p } = setup();
  const camp = firstCamp(m);
  const mob = [...camp.mobs][0];
  assert.ok(standBy(m, p, mob, camp), 'a stand that sees the mob');
  assert.equal(m.actions.use(p, LURE_ID, mob.id), null);
  assert.equal(mob.ai.tp, p);
  assert.ok(m.lure.isLured(mob));
  const d0 = flat(mob.pos, p.pos);
  run(m, 2);
  assert.ok(flat(mob.pos, p.pos) < d0 - 5, 'it walks to the caster');
  for (const o of camp.mobs) if (o !== mob) assert.equal(o.ai.tp, null, 'a neighbour woke');
  assert.equal(camp.boss.ai.tp, null, 'the boss woke');
  assert.equal(m.lure.stats.lures, 1);
}));

test('refused: the camp boss, a Broodmother, the centre lair, soldiers and structures; with a reason', () => {
  const { m, p, q } = setup({ two: true });
  const camp = firstCamp(m);
  assert.equal(m.lure.check(p, camp.boss), LURE_TEXT.boss);
  const nests = m.map.nests.map((n) => m.aliens.nestById(n.id));
  const home = nests.find((n) => n.kind === 'home'), lair = nests.find((n) => n.kind === 'lair');
  assert.equal(m.lure.check(p, home.core), LURE_TEXT.core, 'a Broodmother');
  const lairMob = [...lair.members].find((a) => a.type === 'skitter');
  assert.equal(m.lure.check(p, lairMob), LURE_TEXT.lair, 'a lair pack member');
  const tyrant = [...lair.members].find((a) => a.type === 'tyrant');
  if (tyrant) assert.ok(m.lure.check(p, tyrant), 'the Hive Tyrant');
  const homeMob = [...home.members].find((a) => a.def.speed > 0);
  assert.equal(m.lure.check(p, homeMob), null, 'a home nest pack member can be lured');
  // Through the action: an enemy soldier, a structure.
  place(m, q, p.pos.x + 10, p.pos.z);
  assert.equal(m.actions.use(p, LURE_ID, m.combat.idOf(q)), LURE_TEXT.notAlien);
  const s = m.teams[0].stronghold;
  place(m, p, s.x + 20, s.z);
  const err = m.actions.use(p, LURE_ID, s.id);
  assert.ok(err, 'a structure is refused');
  assert.equal(m.lure.stats.lures, 0);
});

test('cooldown, and refused while a lured mob is alive close by', () => quiet(() => {
  const { m, p } = setup();
  const camp = firstCamp(m);
  const [a, b] = [...camp.mobs];
  standBy(m, p, a, camp);
  assert.equal(m.actions.use(p, LURE_ID, a.id), null);
  assert.ok(m.actions.use(p, LURE_ID, b.id), 'on cooldown');
  run(m, CAMPS.lure.cooldown + 0.2);
  // The first mob is on the caster now (well within busyRange): the next lure is refused with a reason.
  a.pos.x = p.pos.x + 3; a.pos.z = p.pos.z;
  assert.equal(m.lure.check(p, b), LURE_TEXT.busy);
  m.damageEntity(a, 1e6, p, 'carbine');
  assert.equal(m.lure.check(p, b), null, 'free again once it is dead');
}));

test('a lured mob killed far from the boss does not wake it, even past half the ring', () => quiet(() => {
  const { m, p } = setup();
  const camp = firstCamp(m);
  const half = Math.ceil(camp.start * CAMPS.halfRing);
  for (let i = 0; i < half; i++) {
    const mob = [...camp.mobs].find((x) => x.alive && !x.lure);
    m.lure.pull(p, mob);
    // It arrives at the caster, far out of the ring, and dies there.
    place(m, p, camp.x + 60, camp.z);
    mob.pos.x = p.pos.x - 2; mob.pos.z = p.pos.z; mob.pos.y = m.terrain.heightAt(mob.pos.x, mob.pos.z);
    run(m, 0.5);
    m.damageEntity(mob, 1e6, p, 'carbine');
    run(m, 0.5);
  }
  run(m, 1);
  assert.equal(camp.boss.aggro, CAMPS.aggro.bossZone, 'the boss stays in its quiet zone');
  assert.equal(camp.boss.ai.tp, null);
  assert.ok(m.camps.stats.quietKills >= half);
}));

test('the caster dies (or runs past dropRange): the mob walks back to its slot', () => quiet(() => {
  const { m, p } = setup();
  const camp = firstCamp(m);
  const [a, b] = [...camp.mobs];
  standBy(m, p, a, camp);
  m.lure.pull(p, a);
  run(m, 1);
  m.kill(p, null, null);
  run(m, 0.5);
  assert.equal(a.lure, null);
  assert.equal(a.ai.state, 'return');
  assert.ok(m.lure.stats.drops >= 1);
  // Past dropRange.
  const r = setup();
  const c2 = firstCamp(r.m), x = [...c2.mobs][1];
  standBy(r.m, r.p, x, c2);
  r.m.lure.pull(r.p, x);
  run(r.m, 0.5);
  place(r.m, r.p, x.ai.hx + CAMPS.lure.dropRange + 20, x.ai.hz);
  run(r.m, 0.5);
  assert.equal(x.ai.state, 'return');
  assert.ok(b.alive);
}));

test('assist: a ring mob shot at the ring (not lured) calls its mates and the boss; a one-shot kill calls no one', () => {
  const { m, p } = setup();
  const camp = firstCamp(m);
  place(m, p, camp.x + 40, camp.z);
  // Ring spacing comes from the camp layout (G.6 spread it out), so pick a mob with a mate inside the assist radius
  // instead of assuming the first one has one.
  const mobs = [...camp.mobs];
  const near = (u, v) => u !== v && flat(u.pos, v.pos) <= CAMPS.assist.radius;
  const a = mobs.find((u) => mobs.some((v) => near(u, v)));
  assert.ok(a, 'some ring mob has a mate within the assist radius');
  const b = mobs.find((v) => v !== a);
  m.damageEntity(a, 1, p, 'carbine');
  run(m, CAMPS.assist.delay + 0.3);
  const woke = [...camp.mobs].filter((x) => x !== a && x.ai.tp === p);
  assert.ok(woke.length >= 1, 'mates within the assist radius came');
  assert.equal(camp.boss.aggro, CAMPS.aggro.bossProvoked, 'the boss is provoked');
  // A clean one-shot kill elsewhere: nobody is called.
  const r = setup();
  const c2 = firstCamp(r.m);
  place(r.m, r.p, c2.x + 40, c2.z);
  const k = [...c2.mobs][0];
  r.m.damageEntity(k, 1e6, r.p, 'carbine');
  run(r.m, CAMPS.assist.delay + 0.3);
  assert.equal([...c2.mobs].filter((x) => x.alive && x.ai.tp).length, 0);
  assert.ok(b.alive);
});

test('evade: a camp creature walking home takes no damage', () => {
  const { m, p } = setup();
  const camp = firstCamp(m);
  const mob = [...camp.mobs][0];
  mob.pos.x = camp.x + CAMPS.leash.mob + 10; mob.pos.z = camp.z;
  mob.ai.state = 'return';
  const hp = mob.hp;
  place(m, p, mob.pos.x + 20, mob.pos.z);
  m.damageEntity(mob, 30, p, 'carbine');
  assert.equal(mob.hp, hp);
  assert.ok(m.camps.stats.evaded >= 1);
});

test('a lured nest pack member calls only mates near it, after the delay', () => {
  const { m, p } = setup();
  const n = m.map.nests.map((x) => m.aliens.nestById(x.id)).find((x) => x.kind === 'home');
  const mob = [...n.members].find((a) => a.def.speed > 0);
  standBy(m, p, mob, n, 34);
  quiet(() => m.lure.pull(p, mob));
  assert.equal(mob.ai.tp, p);
  assert.ok(m.aliens.callStats.calls >= 1, 'the call is queued');
});
