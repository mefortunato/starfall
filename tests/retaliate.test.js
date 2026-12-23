// Retaliation leash (A.5, owner decision 2026-12-14): a nest or camp creature hit by a soldier who stands beyond its leash
// brings its pack after the shooter, past the leash (the shooter's distance + margin, at most maxRange), for a window after
// the last such hit; no turning home and no camp evade meanwhile; home again when the shots stop, the shooter dies or leaves
// the range. The Lure and normal-range fights keep their old rules.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { RETALIATE } from '../shared/game/aliens-data.js';
import { CAMPS, LURE_ID } from '../shared/game/camps-data.js';

const run = (m, seconds, each) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) { m.tick(0.05); each?.(); } };
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function setup({ seed = 9 } = {}) {
  const m = new Match({ seed, soldiers: 0, settings: { lanes: false } });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'T', race: 'terran', team: 0, role: 'soldier' });
  run(m, MATCH.firstSpawnTime + 0.5);
  const p = c.player;
  p.hp = p.maxHp = 1e5; p.spawnedAt = -99;
  return { m, p };
}
function place(m, s, x, z) { s.pos.x = x; s.pos.z = z; s.pos.y = m.terrain.heightAt(x, z); s.vel.x = s.vel.z = 0; }
/** Puts soldier p `d` m from home (a nest or camp centre), on dry open ground, towards the map centre if possible. */
function standOff(m, p, home, d) {
  const base = Math.atan2(-home.z, -home.x);
  for (let k = 0; k < 24; k++) {
    const ang = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.26;
    const x = home.x + Math.cos(ang) * d, z = home.z + Math.sin(ang) * d;
    if (m.terrain.heightAt(x, z) > 1 && Math.hypot(x, z) < m.map.radius - 60) { place(m, p, x, z); return; }
  }
  place(m, p, home.x + d, home.z);
}
const homeNest = (m) => m.map.nests.map((x) => m.aliens.nestById(x.id)).find((x) => x.kind === 'home');
const walkers = (n) => [...n.members].filter((a) => a.alive && a.def.speed > 0);
const firstCamp = (m) => m.camps.sites.find((c) => c.state === 'alive' && c.mobs.size >= 4);
/** A rail-like hit that does not kill (the test wants the creature alive). */
const shoot = (m, a, p, dmg = 1) => m.damageEntity(a, dmg, p, 'rail');

test('data: the retaliation numbers live in aliens-data.js and camps-data.js', () => {
  for (const R of [RETALIATE, CAMPS.retaliate]) {
    for (const k of ['margin', 'window', 'maxRange']) assert.ok(R[k] > 0, k);
    assert.ok(R.maxRange >= 120 + 95, 'maxRange covers a Rail Lance shot at a creature on its leash');
  }
});

test('a rail shot from 110 m at a nest creature: it reaches the shooter and attacks, the rest of the pack stays', () => {
  const { m, p } = setup();
  const n = homeNest(m);
  standOff(m, p, n, 110);
  const pack = walkers(n);
  const a = pack[0];
  shoot(m, a, p);
  assert.equal(a.retalBy, p, 'the hit creature retaliates');
  assert.ok(m.aliens.retalStats.started === 1);
  const hp0 = p.hp;
  let reached = new Set();
  run(m, 30, () => {
    if (m.tickCount % 40 === 0 && a.alive) shoot(m, a, p); // a hit every 2 s (the Rail Lance's interval)
    for (const o of pack) if (o.alive && flat(o.pos, p.pos) < 6) reached.add(o);
  });
  assert.ok(reached.has(a), 'the hit creature reached the shooter');
  assert.ok(reached.size < pack.length, `not the whole pack (${reached.size} of ${pack.length}): only mates within RETALIATE.wake answer (M.4)`);
  assert.ok(p.hp < hp0, 'and attacked');
  for (const o of reached) assert.ok(flat(o.pos, n) > o.def.leash || flat(p.pos, n) > o.def.leash, 'past the leash');
});

test('the pack goes home after the window once the shots stop', () => {
  const { m, p } = setup();
  const n = homeNest(m);
  standOff(m, p, n, 110);
  const a = walkers(n)[0];
  shoot(m, a, p);
  run(m, 12, () => { if (m.tickCount % 40 === 0 && a.alive) shoot(m, a, p); });
  assert.ok(flat(a.pos, n) > a.def.leash, 'it was past its leash');
  // The shooter stops; it keeps fighting for the window, then walks home.
  run(m, RETALIATE.window - 1);
  assert.equal(a.retalBy, p, 'still retaliating inside the window');
  run(m, 2);
  assert.equal(a.retalBy, null, 'the window is over');
  assert.equal(n.retal, null);
  run(m, 25);
  assert.ok(flat(a.pos, n) < 20, `home again (${flat(a.pos, n).toFixed(1)} m)`);
  for (const o of walkers(n)) assert.ok(flat(o.pos, n) < a.def.leash, 'every member is back inside its leash');
});

test('the shooter dying or leaving the extended range ends it at once', () => {
  const { m, p } = setup();
  const n = homeNest(m);
  standOff(m, p, n, 110);
  const a = walkers(n)[0];
  shoot(m, a, p);
  run(m, 3);
  assert.equal(a.retalBy, p);
  standOff(m, p, n, 110 + RETALIATE.margin + 20); // beyond the shooter's distance + margin
  run(m, 0.6);
  assert.equal(a.retalBy, null, 'out of range: home');
  standOff(m, p, n, 110);
  shoot(m, a, p);
  run(m, 1);
  assert.equal(a.retalBy, p);
  p.hp = 1; m.damagePlayer(p, 10, null, 'alien');
  assert.ok(!p.alive);
  run(m, 0.6);
  assert.equal(a.retalBy, null, 'shooter dead: home');
});

test('a kill from afar provokes the mates near the victim', () => {
  const { m, p } = setup();
  const n = homeNest(m);
  standOff(m, p, n, 105);
  const [a, ...rest] = walkers(n);
  rest[0].pos.x = a.pos.x + RETALIATE.wake * 0.6; rest[0].pos.z = a.pos.z;
  m.damageEntity(a, a.hp + 1, p, 'rail');
  assert.ok(!a.alive);
  const t = rest[0];
  const near = rest.filter((o) => flat(o.pos, a.pos) <= RETALIATE.wake);
  assert.ok(near.length >= 1, 'a mate stood near the victim');
  for (const o of near) assert.equal(o.retalBy, p);
  run(m, 20, () => { if (m.tickCount % 40 === 0 && t.alive) shoot(m, t, p); }); // and it keeps shooting
  assert.ok(near.some((o) => flat(o.pos, p.pos) < 8), 'they come for the shooter');
});

test('the same for a camp: the mob comes alone, with no evade while retaliating; the boss keeps still', () => {
  const { m, p } = setup();
  const camp = firstCamp(m);
  standOff(m, p, camp, 110);
  const mob = [...camp.mobs][0];
  shoot(m, mob, p);
  assert.equal(mob.retalBy, p);
  assert.ok(m.aliens.retalStats.camp >= 1);
  const evaded0 = m.camps.stats.evaded;
  let reached = new Set(), hitPast = 0;
  run(m, 30, () => {
    if (m.tickCount % 40 === 0 && mob.alive) {
      const hp = mob.hp;
      shoot(m, mob, p);
      if (flat(mob.pos, camp) > CAMPS.leash.mob && mob.hp < hp) hitPast++;
    }
    for (const o of [...camp.mobs, camp.boss]) if (o.alive && flat(o.pos, p.pos) < 7) reached.add(o);
  });
  assert.ok(reached.has(mob), 'the hit mob reached the shooter');
  assert.ok(!reached.has(camp.boss), 'the boss stays while its ring stands');
  assert.ok(hitPast >= 1, 'hits past the camp leash land');
  assert.equal(m.camps.stats.evaded, evaded0, 'no evade while retaliating');
  // Shots stop: after the window they walk home (and evade again on the way).
  run(m, CAMPS.retaliate.window + 1);
  assert.ok(mob.alive);
  assert.equal(mob.retalBy, null);
  run(m, 30);
  assert.ok(flat(mob.pos, camp) < CAMPS.leash.mob, 'home again');
});

test('the Lure still pulls one creature: hits on it from afar wake no one', () => {
  const c = CAMPS.lure.splashAlert.chance;
  CAMPS.lure.splashAlert.chance = 0;
  try {
    const { m, p } = setup();
    const camp = firstCamp(m);
    const mob = [...camp.mobs][0];
    // A stand that sees the mob within the Lure's range.
    const base = Math.atan2(mob.pos.z - camp.z, mob.pos.x - camp.x);
    let ok = false;
    for (let k = 0; k < 24 && !ok; k++) {
      const ang = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.15;
      place(m, p, mob.pos.x + Math.cos(ang) * 38, mob.pos.z + Math.sin(ang) * 38);
      ok = !m.combat.canAttack(p, mob.id, CAMPS.lure.range);
    }
    assert.ok(ok, 'a stand that sees the mob');
    assert.equal(m.actions.use(p, LURE_ID, mob.id), null);
    run(m, 3);
    // Back off past the camp leash and shoot it there: the lured fight stays a lured fight.
    standOff(m, p, camp, 62);
    for (let i = 0; i < 4; i++) { shoot(m, mob, p); run(m, 1); }
    assert.equal(mob.retalBy, null, 'a lured creature keeps the Lure rules');
    assert.equal(m.aliens.retalStats.started, 0);
    for (const o of camp.mobs) if (o !== mob) assert.equal(o.ai.tp, null, 'a ring mate woke');
    assert.equal(camp.boss.ai.tp, null, 'the boss woke');
  } finally { CAMPS.lure.splashAlert.chance = c; }
});

test('normal-range fights are unchanged: no retaliation, the leash holds', () => {
  const { m, p } = setup();
  const n = homeNest(m);
  standOff(m, p, n, 30);
  const a = walkers(n)[0];
  shoot(m, a, p);
  assert.equal(a.retalBy, null);
  assert.equal(n.retal, null);
  run(m, 2);
  // The soldier runs out to 110 m without shooting: they stop at their leash and walk home.
  standOff(m, p, n, 110);
  run(m, 25);
  assert.equal(m.aliens.retalStats.started, 0);
  for (const o of walkers(n)) assert.ok(flat(o.pos, n) <= o.def.leash + 8, 'nobody chased past the leash');
  // A camp: a shot from inside its leash starts nothing either.
  const camp = firstCamp(m);
  standOff(m, p, camp, 40);
  shoot(m, [...camp.mobs][0], p);
  assert.equal(camp.retal, null);
});
