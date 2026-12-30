// Bots and Brood camps (N.5b): the stand point a party pulls from, the hunt itself (one mob at a time, the ring first,
// never the boss while it reflects, then the boss and the crates), camp avoidance for bots that are not hunting, the
// AI commander's camp parties and determinism. Numbers: shared/game/bots-camps-data.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, WEAPONS } from '../shared/game/data.js';
import { makeArsenal } from '../shared/game/arsenal.js';
import { CAMPS } from '../shared/game/camps-data.js';
import { BOT_CAMPS as BC } from '../shared/game/bots-camps-data.js';
import {
  pullSpot, pullTarget, bossCanWake, startParty, partyOf, endParty, fitFor, campSkip, campAvoid, botStats, commanderCamps, partySize,
} from '../shared/game/bot-camps.js';

const run = (m, seconds, each) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) { m.tick(0.05); each?.(); } };
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** A full match whose commanders do nothing; every soldier but `n` team-0 bots is parked dead. */
function arena({ seed = 7, n = 2 } = {}) {
  const m = new Match({ seed, soldiers: 4, settings: { extras: false, lanes: false } });
  m.vision.discoverAll(); // camp plans are tested here, not exploring
  run(m, MATCH.firstSpawnTime + 1);
  for (const t of m.teams) { t.ai.update = () => {}; t.order = null; }
  const all = [...m.players.values()].filter((q) => q.role === 'soldier');
  const bots = all.filter((q) => q.team === 0).slice(0, n);
  for (const q of all) if (!bots.includes(q)) { q.alive = false; q.respawnAt = 1e9; }
  for (const q of bots) {
    if (!q.alive) m.spawn(q);
    q.prof = null; q.race = 'terran'; m.refreshStats(q); // a plain body: the test is about the party's decisions
    q.arsenal = makeArsenal({ primary: 'carbine' }, m.statsOf(q));
    for (const w of q.arsenal.items) q.arsenal.ammo[w] = WEAPONS[w].count ?? WEAPONS[w].mag ?? Infinity;
    q.arsenal.cur = 'carbine';
    q.bot.role = 'attack'; q.bot.skill = 1; q.bot.hunt = null; q.bot.trip = null;
    q.hp = q.maxHp = 1e4; // the test is about decisions, not about surviving them
  }
  return { m, bots };
}
const stand = (m, q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; };
/** The team-0-side camp nearest team 0's base (a plain 4-mob camp at threat 1). */
function ownCamp(m) {
  const b = m.teams[0].stronghold;
  return m.camps.list().filter((c) => c.side === 0).sort((x, y) => flat(x, b) - flat(y, b))[0];
}

// ---------------------------------------------------------------- the stand point (pure)

test('the pull stand point keeps every other mob out of aggro, and goes past the boss leash once the boss can wake', () => {
  const mob = (id, x, z, type = 'sporecap') => ({ id, alive: true, pos: { x, z }, ai: { hx: x, hz: z }, aggro: CAMPS.aggro[type], def: { aggro: 30 } });
  const boss = { id: 'b', alive: true, pos: { x: 0, z: 0 }, radius: 1.9, aggro: CAMPS.aggro.bossZone, def: { leash: 70 } };
  const ring = [mob('a', 7.5, 0), mob('b2', 0, 7.5, 'gloomtoad'), mob('c', -7.5, 0), mob('d', 0, -7.5, 'gloomtoad')];
  const camp = { x: 0, z: 0, start: 4, mobs: ring, boss };
  const s = pullSpot(camp, ring[0]);
  assert.ok(s.x > 7.5 + BC.pull.dist - 1e-6 && Math.abs(s.z) < 1e-6, 'on the ray through the mob, beyond it');
  for (const o of ring.slice(1)) assert.ok(flat(s, o.pos) > o.aggro + BC.pull.margin, `out of ${o.id}'s aggro`);
  assert.ok(flat(s, boss.pos) > CAMPS.aggro.bossZone + BC.pull.margin, 'out of the boss zone');
  assert.equal(bossCanWake(camp), false);
  // One mob left: the next kill wakes the boss, so the party stands past its leash.
  const late = { ...camp, mobs: ring.slice(0, 1) };
  assert.equal(bossCanWake(late), true);
  const s2 = pullSpot(late, ring[0]);
  assert.ok(flat(s2, late) >= boss.def.leash - 5 && flat(s2, late) <= BC.pull.maxStand + 1e-6, `past the boss leash (${flat(s2, late).toFixed(1)} m)`);
  // The mob pulled first is the one on the party's side.
  assert.equal(pullTarget(camp, { x: 0, z: -1 }).id, 'd');
  assert.equal(pullTarget(camp, { x: -1, z: 0 }).id, 'c');
});

// ---------------------------------------------------------------- a hunt

/** Runs a 2-bot hunt on team 0's nearest camp for up to `seconds` and records what happened. */
function hunt({ seed = 7, seconds = 240 } = {}) {
  const { m, bots } = arena({ seed });
  const camp = ownCamp(m);
  const raw = m.camps.sites.find((c) => c.id === camp.id);
  const home = m.teams[0].stronghold;
  const dx = home.x - camp.x, dz = home.z - camp.z, l = Math.hypot(dx, dz);
  bots.forEach((q, i) => stand(m, q, camp.x + dx / l * 100 + i * 3, camp.z + dz / l * 100));
  const P = startParty(m, 0, camp, bots.map((q) => q.id), 'ai');
  const rec = { maxEngaged: 0, bossHitsReflecting: 0, bossHitAt: null, ringDeadAt: null, clearedAt: null, mobsAt: [], boss: raw.boss };
  // Every attack on the camp boss by a party bot, with the reflect at that moment.
  const origDamage = m.damageEntity.bind(m);
  m.damageEntity = (e, dmg, attacker, weapon) => {
    if (e === raw.boss && attacker && bots.includes(attacker)) {
      if (m.camps.reflectOf(e) > BC.reflectMax) rec.bossHitsReflecting++;
      if (rec.bossHitAt === null) rec.bossHitAt = m.time;
    }
    return origDamage(e, dmg, attacker, weapon);
  };
  run(m, seconds, () => {
    if (!partyOf(m, 0) && rec.clearedAt === null && raw.state !== 'cleared') return;
    let engaged = 0;
    for (const a of raw.mobs) if (a.alive && a.ai.tp && bots.includes(a.ai.tp)) engaged++;
    rec.maxEngaged = Math.max(rec.maxEngaged, engaged);
    const alive = [...raw.mobs].filter((a) => a.alive).length;
    if (alive === 0 && rec.ringDeadAt === null) rec.ringDeadAt = m.time;
    if (raw.state === 'cleared' && rec.clearedAt === null) rec.clearedAt = m.time;
  });
  return { m, bots, camp, raw, P, rec, stats: botStats(m) };
}

test('a party pulls the mobs one at a time, clears the ring first, never hits the reflecting boss, then kills it', () => {
  const { rec, stats, camp } = hunt();
  assert.ok(rec.maxEngaged <= 1, `at most one mob on the party at a time (${rec.maxEngaged})`);
  assert.equal(rec.bossHitsReflecting, 0, 'no attack on the boss while it reflects');
  assert.ok(rec.ringDeadAt !== null, `the ring of ${camp.mobs.length} died`);
  assert.ok(rec.bossHitAt === null || rec.bossHitAt >= rec.ringDeadAt, 'the boss only after the ring');
  assert.ok(rec.clearedAt !== null, 'the camp is cleared (boss dead)');
  assert.ok(stats.mobsPulled >= 1, `mobs pulled ${stats.mobsPulled}`);
  assert.ok(stats.campsCleared >= 1);
});

test('after the clear the party picks up the camp crates, then the hunt ends', () => {
  const { m, P, rec, stats } = hunt({ seconds: 300 });
  assert.ok(rec.clearedAt !== null);
  assert.ok(stats.campLoot >= 1, `crates looted ${stats.campLoot}`);
  assert.equal(partyOf(m, 0), null, 'the party disbanded');
  assert.ok(P.cleared);
});

test('the hunt is deterministic', () => {
  const a = hunt({ seconds: 120 }), b = hunt({ seconds: 120 });
  const snap = (h) => h.bots.map((q) => [q.pos.x.toFixed(3), q.pos.z.toFixed(3), q.hp.toFixed(2)]).concat([[h.rec.ringDeadAt, h.rec.maxEngaged]]);
  assert.deepEqual(snap(a), snap(b));
  assert.deepEqual({ ...a.stats, ends: null }, { ...b.stats, ends: null });
});

// ---------------------------------------------------------------- every bot

test('no bot targets a reflecting boss; a bot not hunting ignores camp mobs unless they attack it or a teammate', () => {
  const { m, bots } = arena({ n: 1 });
  const [q] = bots;
  const raw = m.camps.sites[0];
  const boss = raw.boss, mob = [...raw.mobs][0];
  assert.ok(m.camps.reflectOf(boss) > BC.reflectMax);
  assert.equal(campSkip(q.bot, boss, true, false), true, 'a reflecting boss is skipped even when it attacks');
  assert.equal(campSkip(q.bot, mob, false, false), true, 'an idle mob of a camp it does not hunt');
  assert.equal(campSkip(q.bot, mob, true, false), false, 'unless it attacks the bot');
  assert.equal(campSkip(q.bot, mob, false, true), false, 'or a teammate');
  // Standing right next to the camp, the bot still never picks the boss.
  stand(m, q, raw.x + 12, raw.z);
  for (let i = 0; i < 10; i++) { q.bot.perceive(); assert.notEqual(q.bot.tid, boss.id); }
  // With the ring dead the boss is a fair target.
  for (const a of raw.mobs) if (a.alive) m.damageEntity(a, 1e6, q, 'carbine');
  assert.equal(campSkip(q.bot, boss, true, false), false);
});

test('a bot hit by a reflecting boss runs out past its leash instead of fighting it', () => {
  const { m, bots } = arena({ n: 1 });
  const [q] = bots;
  const raw = m.camps.sites[0];
  stand(m, q, raw.x + 10, raw.z);
  raw.boss.ai.tp = q; raw.boss.aggro = CAMPS.aggro.bossProvoked;
  raw.boss.ai.rescanAt = 1e9; // it keeps coming (left alone, its next scan may drop the bot within a second, and then the bot stops running)
  let far = 0;
  run(m, 12, () => { far = Math.max(far, flat(q.pos, raw)); });
  assert.ok(far > CAMPS.leash.boss, `ran ${far.toFixed(0)} m from the camp`);
  assert.ok(botStats(m).reflectFlees >= 1);
  assert.equal(m.combat.targetOf(q) === raw.boss.id && m.combat.attacking(q), false);
});

test('bots that are not hunting walk round live camps', () => {
  const { m, bots } = arena({ n: 1 });
  const [q] = bots;
  const raw = m.camps.sites.find((c) => c.side === 0);
  // Push straight at the camp: the wish bends outwards and round it inside the avoid radius.
  const d = BC.avoid.radius * 0.6;
  stand(m, q, raw.x + d, raw.z);
  const [wx, wz] = campAvoid(q.bot, -1, 0, { x: raw.x - 200, z: raw.z });
  assert.ok(wx > -0.2 && Math.abs(wz) > 0.5, `deflected (${wx.toFixed(2)}, ${wz.toFixed(2)})`);
  assert.deepEqual(campAvoid(q.bot, -1, 0, { x: raw.x, z: raw.z + 5 }), [-1, 0], 'not when the goal is in the camp');
  // A walk past the camp to a point beyond it: no camp mob takes notice.
  const ax = raw.x - m.teams[0].stronghold.x, az = raw.z - m.teams[0].stronghold.z, l = Math.hypot(ax, az);
  stand(m, q, raw.x - ax / l * 90, raw.z - az / l * 90);
  m.teams[0].order = { kind: 'move', x: raw.x + ax / l * 90, z: raw.z + az / l * 90, sid: null };
  let closest = Infinity, pulled = 0;
  run(m, 30, () => {
    closest = Math.min(closest, flat(q.pos, raw));
    for (const a of raw.mobs) if (a.alive && a.ai.tp === q) pulled++;
  });
  assert.ok(closest > CAMPS.aggro.bossZone + 6, `kept ${closest.toFixed(0)} m from the camp centre`);
  assert.equal(pulled, 0, 'no camp mob aggroed');
});

test('the AI commander sends a party of fit soldiers to a camp when free, and calls it off', () => {
  const { m, bots } = arena({ n: 4 });
  const ai = m.teams[0].ai;
  m.time = Math.max(m.time, BC.party.minTime + 1);
  const camp = ownCamp(m);
  bots.forEach((q, i) => stand(m, q, camp.x + 60 + i * 4, camp.z));
  commanderCamps(ai);
  const P = partyOf(m, 0);
  assert.ok(P, 'a party');
  const [lo, hi] = partySize(m); // one soldier up to BC.party.soloThreat (N.5c), else BC.party.size
  assert.ok(P.members.size >= lo && P.members.size <= Math.min(hi, bots.length - BC.party.keepBack), `party of ${P.members.size}`);
  for (const id of P.members) assert.ok(fitFor(m, m.players.get(id), camp));
  assert.ok(ai.busy([...P.members][0]), 'members do not join the attack waves');
  for (const id of P.members) m.players.get(id).bot.thinkHunt();
  for (const id of P.members) assert.equal(m.players.get(id).bot.camp, P);
  endParty(m, 0);
  assert.equal(partyOf(m, 0), null);
  for (const id of P.members) assert.equal(m.players.get(id).bot.camp, null);
  // Not fit: a pistol-only soldier, or one too hurt.
  const q = bots[0];
  q.hp = q.maxHp * (BC.fit.hp - 0.05);
  assert.equal(fitFor(m, q, camp), false);
  q.hp = q.maxHp;
  q.arsenal = makeArsenal({ primary: null }, m.statsOf(q));
  assert.equal(fitFor(m, q, camp), false);
});

test('G.6: bot camp interest weighs empty/weak signature slots and camp tier, and AI commander farms when behind on gear', async () => {
  const { campScore, slotInterest, isBehindOnGear } = await import('../shared/game/bot-camps.js');
  const { m, bots } = arena({ n: 4 });
  const ai = m.teams[0].ai;
  const camp = ownCamp(m);
  const p0 = bots[0];
  // Stub inventory: p0 has empty slots, enemy has high-tier gear so team 0 is behind.
  const eq0 = { head: [null], shoulders: [null], chest: [null], hands: [null], legs: [null], feet: [null], cortex: [null], optic: [null], spine: [null], program: [null], utility: [null], mod: [null, null] };
  const strongItem = { base: 'armor.aegis.chest', tier: 4, traits: [] };
  const enemy = m.addPlayer({ id: 99, name: 'EnemyBot', team: 1, role: 'soldier' });
  m.inventory = {
    invOf: (q) => (q === p0 ? { eq: eq0, pack: [] } : { eq: { ...eq0, chest: [strongItem] }, pack: [] }),
    equipped: (q) => (q.team === 1 ? [strongItem, strongItem, strongItem] : []),
  };
  assert.ok(slotInterest(m, [p0], camp) > 0, 'empty signature slots raise interest');
  const baseScore = campScore(m, 0, { ...camp, tier: 1 }, 100, 4, [p0]);
  const tier3Score = campScore(m, 0, { ...camp, tier: 3 }, 100, 4, [p0]);
  assert.ok(tier3Score > baseScore, 'higher tier camp scores higher');
  assert.equal(isBehindOnGear(m, 0), true, 'team 0 is behind team 1 on gear rating');
  assert.equal(isBehindOnGear(m, 1), false, 'team 1 is ahead');

  m.time = Math.max(m.time, BC.party.minTime + 1);
  bots.forEach((q, i) => stand(m, q, camp.x + 60 + i * 4, camp.z));
  commanderCamps(ai);
  assert.ok(partyOf(m, 0), 'commander sent a farming squad');
  assert.ok((ai.stats.campFarms ?? 0) >= 1, 'recorded behind-on-gear farm squad');
});


/** Turns an arena bot into a blade fighter with no gun, as most professions are. */
function bladeOnly(m, q) {
  q.arsenal = makeArsenal({ primary: 'blade' }, m.statsOf(q));
  q.arsenal.items = ['blade'];
  q.arsenal.cur = 'blade';
  q.bot.wantsMelee = () => true;
}

test('a blade fighter hunts camps with the Lure, in a party of two or more', () => {
  const { m, bots } = arena({ n: 4 });
  const camp = ownCamp(m);
  for (const q of bots) { bladeOnly(m, q); stand(m, q, camp.x + 90, camp.z); }
  assert.equal(fitFor(m, bots[0], camp), true);
  bots[0].bot.lureOff = true;
  assert.equal(fitFor(m, bots[0], camp), false, 'no gun and no Lure: not for it');
  bots[0].bot.lureOff = false;
  m.time = Math.max(m.time, BC.party.minTime + 1);
  for (const q of bots) stand(m, q, camp.x + 90, camp.z);
  m.threat = 1; // where a gun hunts alone
  const ai = m.teams[0].ai;
  commanderCamps(ai);
  assert.ok((partyOf(m, 0)?.members.size ?? 0) >= BC.party.size[0]);
});
