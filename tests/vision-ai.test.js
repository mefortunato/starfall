// B.3 vision AI (DESIGN §17.13): the AI commander and the bots plan from what their team sees and remembers, scout,
// play the Scout Beacon (scored spots, spacing, buying) and hunt found enemy beacons; aims and engages on unseen enemies
// are refused like a missing target; the same seed gives the same AI vision stats.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { SCOUT } from '../shared/game/vision-data.js';
import { AI_VISION as AV } from '../shared/game/ai-vision-data.js';
import { intelOf, spotScore, bestSpot, botBuyCount, quality, purposes, covered } from '../shared/game/ai-vision.js';
import { mulberry32 } from '../shared/terrain.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };
const stand = (m, q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; };
// N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
const live = (m) => { const m2 = new Match({ settings: { opening: false }, seed: 7, soldiers: 1 }); run(m2, MATCH.firstSpawnTime + 1); return m2; };

/** A soldier of `team`, alive (bots included). */
const soldierOf = (m, team) => [...m.players.values()].find((q) => q.team === team && q.alive && q.role === 'soldier');

/** An enemy extractor (team 1) at a well far from team 0's sources and from the enemy stronghold. */
function hiddenOutpost(m) {
  const e = m.teams[1].stronghold;
  const w = m.map.wells.find((x) => Math.hypot(x.x - e.x, x.z - e.z) > 90 && !m.vision.visibleTo(0, x.x, x.z, 10)
    && ![...m.structures.values()].some((s) => s.well === x.id));
  const s = { id: 9001, team: 1, type: 'extractor', x: w.x, y: m.terrain.heightAt(w.x, w.z), z: w.z, rot: 0, hp: 300, maxHp: 300, progress: 1, well: w.id, lastHit: -99 };
  m.structures.set(s.id, s);
  return s;
}

/** Lets team 0 see the enemy stronghold once (U.4: it is a discovery) and then walk away again. */
function revealStronghold(m, intel) {
  const q = soldierOf(m, 0), back = { x: q.pos.x, z: q.pos.z }, e = m.teams[1].stronghold;
  stand(m, q, e.x + 60, e.z);
  intel.update();
  stand(m, q, back.x, back.z);
}

test('the commander plans only from what its team sees: a hidden outpost is unknown until seen, then remembered', () => {
  const m = live();
  const ai = m.teams[0].ai, intel = intelOf(m, 0);
  const out = hiddenOutpost(m);
  intel.update();
  assert.equal(intel.structure(out.id), null, 'not seen: not in memory');
  for (let i = 0; i < 20; i++) assert.notEqual(ai.pickTarget(intel)?.id, out.id, 'never a target while hidden');
  assert.equal(ai.pickTarget(intel), null, 'U.4: the enemy stronghold is unknown until seen: nothing to attack yet');
  assert.ok(intel.searchPoint(), 'so the team searches');
  revealStronghold(m, intel);
  assert.equal(ai.pickTarget(intel).type, 'stronghold', 'once discovered, the stronghold is a target');
  // A soldier of team 0 walks up to it: now it is remembered, and stays remembered when the soldier leaves.
  const q = soldierOf(m, 0);
  const back = { x: q.pos.x, z: q.pos.z };
  stand(m, q, out.x + 30, out.z);
  intel.update();
  const e = intel.structure(out.id);
  assert.ok(e && e.at === m.time && intel.conf(e) === 1);
  stand(m, q, back.x, back.z);
  m.time += 10;
  intel.update();
  assert.ok(intel.structure(out.id), 'out of sight: remembered (a ghost until its spot is seen)');
  let picked = false;
  for (let i = 0; i < 40 && !picked; i++) picked = ai.pickTarget(intel)?.id === out.id;
  assert.ok(picked, 'a remembered outpost becomes a wave target');
  assert.ok(m.aiVision.stats.memory.hits > 0, 'picked from memory while unseen');
  // Destroyed out of sight: still a ghost; once the spot is seen empty it is forgotten.
  m.structures.delete(out.id);
  intel.update();
  assert.ok(intel.structure(out.id), 'destroyed unseen: the team does not know');
  stand(m, q, out.x + 30, out.z);
  intel.update();
  assert.equal(intel.structure(out.id), null, 'the spot seen empty: forgotten');
});

test('memory decays: confidence falls linearly, soldiers are forgotten, unseen enemy soldiers are never in it', () => {
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ settings: { opening: false }, seed: 7, soldiers: 2 });
  run(m, MATCH.firstSpawnTime + 1);
  const intel = intelOf(m, 0);
  const D = AV.memory.decay;
  const entry = { at: m.time };
  assert.equal(intel.conf(entry), 1);
  m.time += D.structure / 2;
  assert.ok(Math.abs(intel.conf(entry) - 0.5) < 1e-9);
  m.time += D.structure;
  assert.equal(intel.conf(entry), 0);
  const foe = soldierOf(m, 1), me = soldierOf(m, 0);
  intel.update();
  if (!m.vision.canSee(0, foe)) assert.ok(!intel.soldiers().some((e) => e.id === foe.id), 'an unseen soldier is not remembered');
  stand(m, foe, me.pos.x + 20, me.pos.z);
  intel.update();
  assert.ok(intel.soldiers().some((e) => e.id === foe.id), 'seen: remembered where it stood');
  stand(m, foe, me.pos.x + 300, me.pos.z + 300);
  m.time += D.soldier + 1;
  intel.update();
  if (!m.vision.canSee(0, foe)) assert.ok(!intel.soldiers().some((e) => e.id === foe.id), 'forgotten after decay.soldier');
});

test('scouting: a wave target not seen for long gets a scout; the trip ends when the target is seen', () => {
  const m = live();
  const ai = m.teams[0].ai, intel = intelOf(m, 0);
  revealStronghold(m, intel);
  const target = intel.structure(m.teams[1].stronghold.id);
  assert.ok(target, 'the enemy stronghold: discovered');
  m.time += AV.commander.scoutAge + 1;
  ai.scoutAt = -1e9;
  ai.scoutThink(intel, target);
  const trip = ai.scoutTrip;
  assert.ok(trip, 'a scout is sent');
  assert.equal(m.aiVision.stats.scouting.trips, 1);
  const scout = m.players.get(trip.id);
  assert.ok(scout.bot && ai.busy(scout.id), 'the scout is busy (not counted in the wave)');
  const g = scout.bot.goal();
  assert.ok(g?.scout && Math.abs(g.x - trip.x) < 1e-9, 'the scout walks to its look-out point');
  assert.ok(Math.hypot(trip.x - target.x, trip.z - target.z) <= AV.commander.scoutStand + 1, 'short of the target, within sight');
  stand(m, scout, trip.x, trip.z);
  m.time += 1;
  intel.update();
  ai.scoutThink(intel, target);
  assert.equal(ai.scoutTrip, null);
  assert.equal(m.aiVision.stats.scouting.seen, 1, 'the target was seen');
});

test('beacon spots: scored by cover, lanes, enemy turrets and soldiers, new vision and spacing; buying is capped', () => {
  const m = live();
  const p = soldierOf(m, 0);
  const pur = purposes(m, 0);
  assert.ok(['approach', 'left', 'right'].every((k) => pur.some((q) => q.kind === k)), 'approaches and both flanks');
  const blind = { structures: () => [], soldiers: () => [], visible: () => false };
  const at = pur.find((q) => q.kind === 'left');
  const base = spotScore(m, 0, at.x, at.z, { intel: blind });
  const turret = { structures: () => [{ id: 1, type: 'sentry', x: at.x + 5, z: at.z, at: 0 }], soldiers: () => [], visible: () => false };
  assert.ok(spotScore(m, 0, at.x, at.z, { intel: turret }) < base - 5, 'a remembered enemy turret close by: much worse');
  const foe = { structures: () => [], soldiers: () => [{ id: 1, x: at.x + 10, z: at.z, at: 0 }], visible: () => false };
  assert.ok(spotScore(m, 0, at.x, at.z, { intel: foe }) <= base - AV.score.enemyPen + 1e-9, 'an enemy seen near: worse');
  const seen = { structures: () => [], soldiers: () => [], visible: () => true };
  assert.ok(spotScore(m, 0, at.x, at.z, { intel: seen }) < base, 'giving no new vision: worse');
  assert.ok(spotScore(m, 0, at.x, at.z, { intel: blind, own: [{ x: at.x + 1, z: at.z }] }) < base - AV.score.spreadPen * 0.9, 'next to an own beacon: worse');
  // bestSpot keeps the hard spacing (the vision system's plantError) from an own beacon at the purpose point.
  p.credits = 1000;
  m.vision.buy(p, 2);
  const err = m.vision.plantError(p, at.x, at.z);
  if (!err) {
    assert.ok(m.vision.plant(p, at.x, at.z).id);
    const s = bestSpot(m, p, at, mulberry32(3), (x, z) => m.vision.plantError(p, x, z));
    if (s) assert.ok(Math.hypot(s.x - at.x, s.z - at.z) >= SCOUT.spacing, 'spaced from the own beacon');
    assert.ok(covered(m.vision.beacons(0), at.x, at.z), 'that purpose point is covered now');
  }
  assert.equal(bestSpot(m, p, at, mulberry32(3), () => 'blocked'), null, 'no allowed spot: no plan');
  assert.equal(quality(AV.bot.quality.good), 'good');
  assert.equal(quality(AV.bot.quality.fair), 'fair');
  assert.equal(quality(AV.bot.quality.fair - 1), 'poor');
  // Buying: the reserve, the flank scout's lower reserve and the team cap.
  assert.equal(botBuyCount(AV.bot.reserve + SCOUT.cost - 1), 0);
  assert.equal(botBuyCount(AV.bot.reserve + SCOUT.cost), AV.bot.buy);
  assert.equal(botBuyCount(AV.bot.scoutReserve + SCOUT.cost * 2, { scout: true }), AV.bot.scoutBuy);
  assert.equal(botBuyCount(5000, { teamHas: AV.bot.teamCap }), 0, 'the team cap');
  assert.equal(botBuyCount(5000, { scout: true, teamHas: AV.bot.teamCap - 1 }), 1, 'up to the cap');
});

test('bots plant at a scored spot near a purpose point, and hunt a found enemy beacon', () => {
  // Open ground (lanes: false): on a lane map the camp beside the narrow lane pulls the hunter into a fight it loses.
  const m = new Match({ settings: { opening: false, lanes: false }, seed: 7, soldiers: 1 }); run(m, MATCH.firstSpawnTime + 1.5); // the bot's walk to its plan is easily broken by a passing fight: this start is a quiet one
  const p = soldierOf(m, 0);
  const at = purposes(m, 0).find((q) => q.kind === 'approach');
  p.credits = 1000;
  m.vision.buy(p, 1);
  stand(m, p, at.x + 10, at.z);
  for (let i = 0; i < 90 * 20 && !m.vision.beacons(0).length; i++) m.tick(0.05); // (90 s: the Q.11 villages change the bot's walk to its plan; it plants at about 45 s)
  assert.equal(m.vision.beacons(0).length, 1, 'planted');
  const st = m.aiVision.stats;
  assert.ok(st.plans >= 1);
  assert.equal(st.placed.good + st.placed.fair + st.placed.poor, m.vision.stats.bot.planted, 'every bot plant has a quality');
  // An enemy beacon right next to a team-0 bot: found, remembered and destroyed.
  const e = soldierOf(m, 1);
  e.credits = 1000;
  m.vision.buy(e, 1);
  const bx = p.pos.x + 9, bz = p.pos.z + 3;
  const b = m.vision.plant(e, bx, bz);
  if (typeof b === 'string') return; // no room right there on this map: nothing to hunt
  let gone = false;
  for (let i = 0; i < 40 * 20 && !gone; i++) { m.tick(0.05); gone = !m.vision.beaconById(b.id); }
  assert.ok(gone, 'the bot destroyed the enemy beacon');
  assert.ok(m.vision.stats.bot.killed >= 1);
});

test('leak closure: aiming at or engaging an unseen enemy by id is refused like a missing target', () => {
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ settings: { opening: false }, seed: 9, soldiers: 2 });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'T', race: 'terran', team: 0, role: 'soldier' });
  run(m, MATCH.firstSpawnTime + 1);
  const p = c.player, foe = soldierOf(m, 1);
  for (const q of m.players.values()) if (q.bot) q.bot = null; // hold everyone still
  const home = m.teams[0].stronghold;
  stand(m, p, home.x * 0.1, home.z * 0.1); // near the map centre, far from the own base's sight
  for (const q of m.players.values()) if (q !== p && q.team === 0) stand(m, q, home.x, home.z);
  stand(m, foe, p.pos.x + 100, p.pos.z); // in select range (130 m), out of the team's sight (80 m)
  m.tick(0.05);
  assert.equal(m.vision.canSee(0, foe), false);
  const before = m.combat.stats.blind;
  assert.equal(m.combat.setTarget(p, `p${foe.id}`), 'invalid');
  assert.equal(m.combat.setTarget(p, 'p9999'), 'invalid', 'the same reason as a missing id');
  assert.equal(m.combat.engage(p, `p${foe.id}`), 'invalid');
  assert.equal(m.combat.stats.blind, before + 2);
  stand(m, foe, p.pos.x + 50, p.pos.z);
  assert.equal(m.combat.setTarget(p, `p${foe.id}`), null, 'seen: allowed');
});

test('determinism: the same seed gives the same AI vision stats', () => {
  const once = () => {
    // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
    const m = new Match({ settings: { opening: false }, seed: 5, soldiers: 3 });
    run(m, 240);
    return JSON.stringify([m.aiVision.stats, m.vision.stats.bot, m.combat.stats.blind, m.teams.map((t) => t.ai?.scoutTrip ?? null)]);
  };
  assert.equal(once(), once());
});
