// Alien XP and perk cards (shared/game/systems/perks.js): team XP with catch-up, levels, the
// offer / pick / auto-pick flow, capstones and a few card effects measured through the hooks.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES, POWERS } from '../shared/game/data.js';
import { canPlace } from '../shared/game/rules.js';
import perks, { xpToNext } from '../shared/game/systems/perks.js';
import { PERKS, CARDS, CARD_BY_ID, BRANCH_IDS } from '../shared/game/perks-data.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };
const kill = (m, team, xp = 10) => m.hook('onAlienKilled', { def: { xp }, type: 'skitter' }, null, team);

/** A perks-only match; with `commanders`, a person takes the commander seat of each listed team. */
function setup({ commanders = [], seed = 5 } = {}) {
  const m = new Match({ seed, soldiers: 2, systems: [perks] });
  const people = {};
  for (const team of commanders) {
    const got = [];
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name: `Cmd${team}`, team, role: 'commander' });
    people[team] = { c, p: c.player, got };
  }
  return { m, people };
}
const levelUp = (m, team, n = 1) => { for (let i = 0; i < n; i++) kill(m, team, xpToNext(m.perks.level(team))); };
const offers = (got) => got.filter((x) => x.t === 'perks' && x.offer);

test('cards: 4 branches, 3-4 cards and one capstone each, no duplicate ids', () => {
  assert.equal(new Set(CARDS.map((c) => c.id)).size, CARDS.length);
  for (const b of BRANCH_IDS) {
    const cards = CARDS.filter((c) => c.branch === b);
    assert.equal(cards.filter((c) => c.capstone).length, 1, `${b} has one capstone`);
    const regular = cards.length - 1;
    assert.ok(regular >= 3 && regular <= 5, `${b} has ${regular} regular cards`);
  }
});

test('xp thresholds rise about 20% per level and stop at level 10', () => {
  assert.equal(xpToNext(1), PERKS.baseXp);
  for (let l = 1; l < 9; l++) assert.ok(Math.abs(xpToNext(l + 1) / xpToNext(l) - 1.2) < 0.02, `level ${l}`);
  assert.equal(xpToNext(PERKS.maxLevel), 0);
});

test('alien xp goes to the killer\'s team only and levels it up at the thresholds', () => {
  const { m } = setup();
  kill(m, 0, 10);
  assert.equal(m.perks.xp(0), 10);
  assert.equal(m.perks.xp(1), 0);
  kill(m, null, 500);
  kill(m, 2, 500); // not a faction
  assert.equal(m.perks.level(0), 1);
  assert.equal(m.perks.level(1), 1);
  kill(m, 0, xpToNext(1) - 10 - 1);
  assert.equal(m.perks.level(0), 1, 'one xp short');
  kill(m, 0, 1);
  assert.equal(m.perks.level(0), 2);
  assert.equal(m.perks.xp(0), 0, 'the surplus carries over');
  kill(m, 0, xpToNext(2) + 5);
  assert.equal(m.perks.level(0), 3);
  assert.equal(m.perks.xp(0), 5);
  for (let i = 0; i < 20; i++) levelUp(m, 0);
  assert.equal(m.perks.level(0), PERKS.maxLevel);
  kill(m, 0, 1000);
  assert.equal(m.perks.level(0), PERKS.maxLevel);
});

test('catch-up: +40% xp per level behind', () => {
  const { m } = setup();
  levelUp(m, 0, 2); // team 0 is two levels ahead
  assert.equal(m.perks.level(0), 3);
  const before = m.perks.xp(1);
  kill(m, 1, 10);
  assert.ok(Math.abs(m.perks.xp(1) - before - 10 * (1 + PERKS.catchUp * 2)) < 1e-9);
  const ahead = m.perks.xp(0);
  kill(m, 0, 10);
  assert.ok(Math.abs(m.perks.xp(0) - ahead - 10) < 1e-9, 'the leader gets no bonus');
});

test('level-up offers 3 cards to the commander, who has 20 s to pick', () => {
  const { m, people } = setup({ commanders: [0] });
  const { got } = people[0];
  assert.equal(m.perks.offer(0), null);
  levelUp(m, 0);
  const o = offers(got);
  assert.equal(o.length, 1);
  assert.equal(o[0].offer.length, PERKS.offerSize);
  assert.equal(o[0].team, 0);
  assert.ok(Math.abs(o[0].until - (m.time + PERKS.pickSeconds)) < 0.2);
  assert.deepEqual(m.perks.offer(0).map((c) => c.id), o[0].offer.map((c) => c.id));
  for (const c of o[0].offer) assert.deepEqual(Object.keys(c).sort(), ['branch', 'capstone', 'desc', 'id', 'name']);
  assert.equal(m.perks.offer(1), null, 'the other team sees nothing');
  // The same shape in the welcome of someone joining later.
  const w = m.systemData('welcome', people[0].p).perks;
  assert.equal(w.offer.length, PERKS.offerSize);
  assert.equal(w.teams[0].level, 2);
});

test('the Xenoscope module adds a card to the offer', () => {
  const { m } = setup({ commanders: [0] });
  m.teamModules = (t) => ({ extraPerkCard: t === 0 ? 1 : 0 });
  levelUp(m, 0);
  assert.equal(m.perks.offer(0).length, PERKS.offerSize + 1);
});

test('xp messages go to the team, at most once a second', () => {
  const { m, people } = setup({ commanders: [0, 1] });
  for (let i = 0; i < 5; i++) { kill(m, 0, 1); run(m, 0.1); }
  const xps = people[0].got.filter((x) => x.t === 'xp');
  assert.equal(xps.length, 1);
  assert.deepEqual(Object.keys(xps[0]).sort(), ['level', 'next', 't', 'team', 'xp']);
  assert.equal(people[1].got.filter((x) => x.t === 'xp').length, 0);
  run(m, 1.5);
  assert.equal(people[0].got.filter((x) => x.t === 'xp').length, 2, 'the rest follows after a second');
});

test('pick validation: wrong team, not offered, garbage, and not the commander', () => {
  const { m, people } = setup({ commanders: [0, 1] });
  levelUp(m, 0);
  const offered = m.perks.offer(0).map((c) => c.id);
  const other = CARDS.find((c) => !c.capstone && !offered.includes(c.id) && !c.needs).id;
  assert.equal(typeof m.perks.pick(0, other), 'string', 'a card that is not on offer');
  for (const junk of [undefined, null, 7, {}, [], 'nope', '']) assert.equal(typeof m.perks.pick(0, junk), 'string');
  assert.equal(typeof m.perks.pick(1, offered[0]), 'string', 'team 1 has no offer');
  assert.equal(typeof m.perks.pick(5, offered[0]), 'string', 'no such team');
  // Through the message: the other team's commander cannot take team 0's offer.
  const errs = () => people[1].got.filter((x) => x.t === 'err').length;
  m.message(people[1].c, { t: 'perk', id: offered[0] });
  assert.equal(errs(), 1);
  assert.equal(m.perks.offer(0)?.length, PERKS.offerSize, 'still on offer');
  // A soldier of team 0 is not the commander.
  const soldier = [...m.players.values()].find((p) => p.team === 0 && p.bot);
  m.message({ player: soldier, send() {} }, { t: 'perk', id: offered[0] });
  assert.equal(m.perks.owned(0).length, 0);
  // The commander can.
  m.message(people[0].c, { t: 'perk', id: offered[0] });
  assert.deepEqual(m.perks.owned(0), [offered[0]]);
  assert.equal(m.perks.offer(0), null);
  assert.equal(typeof m.perks.pick(0, offered[0]), 'string', 'nothing on offer any more');
  const picked = people[1].got.find((x) => x.t === 'perks' && x.picked);
  assert.equal(picked.picked.id, offered[0]);
  assert.equal(picked.level, 2);
  assert.deepEqual(picked.owned, [offered[0]]);
});

test('auto-pick: after 20 s the best-scoring offered card is taken', () => {
  const { m } = setup({ commanders: [0] });
  levelUp(m, 0);
  const cards = m.perks.offer(0).map((c) => c.id);
  const best = cards.reduce((a, b) => (m.perks.score(0, b) > m.perks.score(0, a) ? b : a));
  run(m, PERKS.pickSeconds - 1);
  assert.deepEqual(m.perks.owned(0), [], 'still waiting');
  run(m, 2);
  assert.deepEqual(m.perks.owned(0), [best]);
  assert.equal(m.perks.offer(0), null);
});

test('queued level-ups are offered one after another', () => {
  const { m, people } = setup({ commanders: [0] });
  levelUp(m, 0, 3);
  assert.equal(m.perks.level(0), 4);
  assert.equal(offers(people[0].got).length, 1, 'one offer at a time');
  m.perks.pick(0, m.perks.offer(0)[0].id);
  assert.equal(offers(people[0].got).length, 2);
  m.perks.pick(0, m.perks.offer(0)[0].id);
  m.perks.pick(0, m.perks.offer(0)[0].id);
  assert.equal(m.perks.owned(0).length, 3);
  assert.equal(m.perks.offer(0), null);
});

test('a team without a human commander picks at once, by score', () => {
  const { m } = setup({ commanders: [0] });
  levelUp(m, 1);
  assert.equal(m.perks.owned(1).length, 1, 'picked without waiting');
  assert.equal(m.perks.offer(1), null);
  levelUp(m, 1, 4);
  assert.equal(m.perks.owned(1).length, 5);
  assert.equal(new Set(m.perks.owned(1)).size, 5, 'no card twice');
  assert.equal(m.perks.owned(0).length, 0);
});

test('capstones: offered with two cards of the branch at level 5 and 10, and they exclude each other', () => {
  let tested = false;
  for (let seed = 1; seed <= 40 && !tested; seed++) {
    const { m } = setup({ commanders: [0], seed });
    // Take assault cards whenever they are offered, anything else otherwise, up to level 5.
    for (let lvl = 2; lvl <= 4; lvl++) {
      levelUp(m, 0);
      const o = m.perks.offer(0);
      assert.ok(!o.some((c) => c.capstone), `no capstone before level 5 (level ${lvl})`);
      m.perks.pick(0, (o.find((c) => c.branch === 'assault') ?? o[0]).id);
    }
    const assault = m.perks.owned(0).filter((id) => CARD_BY_ID[id].branch === 'assault').length;
    levelUp(m, 0); // level 5
    const o = m.perks.offer(0);
    const caps = o.filter((c) => c.capstone);
    for (const c of caps) assert.ok(m.perks.owned(0).filter((id) => CARD_BY_ID[id].branch === c.branch).length >= 2, 'only branches with two cards');
    if (assault < 2) { m.perks.pick(0, o[0].id); continue; }
    assert.ok(caps.some((c) => c.id === 'assault.blitz'), 'Blitz is on offer');
    tested = true;
    assert.equal(m.perks.pick(0, 'assault.blitz'), null);
    assert.ok(m.perks.has(0, 'assault.blitz'));
    for (let lvl = 6; lvl <= 10; lvl++) {
      levelUp(m, 0);
      const next = m.perks.offer(0);
      if (next) assert.ok(!next.some((c) => c.capstone), `capstones exclude each other (level ${lvl})`);
      if (next) m.perks.pick(0, next[0].id);
    }
    assert.equal(m.perks.owned(0).filter((id) => CARD_BY_ID[id].capstone).length, 1);
  }
  assert.ok(tested, 'some seed offered a capstone');
});

test('the vault card is only offered once there is a vault', () => {
  const { m } = setup({ commanders: [0] });
  for (let i = 0; i < 8; i++) { levelUp(m, 0); assert.ok(!m.perks.offer(0).some((c) => c.id === 'hunter.vault')); m.perks.pick(0, m.perks.offer(0)[0].id); }
});

// ------------------------------------------------------------------ effects

function spot(m, type, team = 0) {
  const b = m.map.bases[team];
  const ctx = () => ({ ...m.placementContext(team), flux: 1e9, tech: new Set(['armory', 'nanolab', 'siege']) });
  for (let r = 20; r < 70; r += 4) for (let a = 0; a < 6.28; a += 0.4) {
    const res = canPlace(ctx(), team, type, b.x + Math.sin(a) * r, b.z + Math.cos(a) * r, 0);
    if (res.ok) return res;
  }
  throw new Error(`no spot for ${type}`);
}
const place = (m, type, team = 0) => { const at = spot(m, type, team); return m.addStructure(team, type, at.x, at.z, at.rot ?? 0, 0); };

test('effects: damage, speed, respawn time and hp through the soldier hooks', () => {
  const { m } = setup();
  const p = [...m.players.values()].find((q) => q.team === 0 && q.bot);
  const e = [...m.players.values()].find((q) => q.team === 1 && q.bot);
  m.refreshStats(p); m.refreshStats(e);
  const base = { ...m.statsOf(p) };
  m.perks.grant(0, 'assault.dmg');
  m.perks.grant(0, 'hunter.hp');
  assert.ok(Math.abs(m.statsOf(p).dmgPlayers - base.dmgPlayers * 1.08) < 1e-9);
  assert.equal(m.statsOf(p).maxHp, base.maxHp + 12);
  assert.equal(m.statsOf(e).dmgPlayers, base.dmgPlayers, 'the other team is unchanged');
  m.perks.grant(0, 'assault.respawn');
  m.kill(p, null, null);
  m.kill(e, null, null);
  assert.equal(p.respawnAt - m.time, MATCH.respawnTime - 2);
  assert.equal(e.respawnAt - m.time, MATCH.respawnTime);
});

test('effects: structure cost, hp, range, build time, damage taken and income', () => {
  const { m } = setup();
  const sentry0 = place(m, 'sentry', 0), sentry1 = place(m, 'sentry', 1);
  assert.equal(sentry0.maxHp, STRUCTURES.sentry.hp);
  m.perks.grant(0, 'bastion.turret');
  m.perks.grant(0, 'bastion.walls');
  m.perks.grant(0, 'bastion.range');
  m.perks.grant(0, 'bastion.armor');
  m.perks.grant(0, 'logistics.income');
  m.perks.grant(0, 'logistics.build');
  assert.equal(m.structureCost(0, 'wall'), Math.round(STRUCTURES.wall.cost * 0.7));
  assert.equal(m.structureCost(1, 'wall'), STRUCTURES.wall.cost);
  assert.equal(m.structureCost(0, 'sentry'), STRUCTURES.sentry.cost, 'turrets cost the same');
  assert.ok(Math.abs(place(m, 'sentry', 0).maxHp - STRUCTURES.sentry.hp * 1.2) < 1e-9);
  assert.equal(place(m, 'wall', 0).maxHp, STRUCTURES.wall.hp, 'walls are not turrets');
  assert.ok(Math.abs(m.turretRange(sentry0) - STRUCTURES.sentry.turret.range * 1.1) < 1e-9);
  assert.equal(m.turretRange(sentry1), STRUCTURES.sentry.turret.range);
  assert.ok(Math.abs(m.reduce('modifyStructureDamage', 100, sentry0) - 92) < 1e-9);
  assert.equal(m.reduce('modifyStructureDamage', 100, sentry1), 100);
  assert.ok(Math.abs(m.reduce('teamIncome', 2, 0, m.teams[0].stronghold) - 2.2) < 1e-9);
  assert.equal(m.reduce('teamIncome', 2, 1, m.teams[1].stronghold), 2);
  assert.ok(Math.abs(place(m, 'armory', 0).buildTime - STRUCTURES.armory.time * 0.85) < 1e-9);
});

test('effects: power cost and Nano Surge repair', () => {
  const { m } = setup();
  m.perks.grant(0, 'logistics.power');
  m.perks.grant(0, 'logistics.repair');
  assert.equal(m.powerCost(0, 'strike'), Math.round(POWERS.strike.cost * 0.9));
  assert.equal(m.powerCost(1, 'strike'), POWERS.strike.cost);
  const cast = m.reduce('powerCast', { kind: 'surge', x: 0, z: 0, cooldown: 40, radius: 24, heal: 100, repair: 400 }, 0);
  assert.equal(cast.repair, 500);
  assert.equal(m.reduce('powerCast', { kind: 'surge', repair: 400 }, 1).repair, 400);
});

test('Fortress: the stronghold regenerates 10 hp/s; Blitz: relays build in half the time', () => {
  const { m } = setup();
  const s = m.teams[0].stronghold, s1 = m.teams[1].stronghold;
  s.hp -= 1000; s1.hp -= 1000;
  m.perks.grant(0, 'bastion.fortress');
  const hp = s.hp, hp1 = s1.hp;
  run(m, 5);
  assert.ok(Math.abs(s.hp - hp - 50) < 0.5, `regenerated ${s.hp - hp}`);
  assert.equal(s1.hp, hp1);
  run(m, 200);
  assert.equal(s.hp, s.maxHp, 'stops at full health');
  const b0 = place(m, 'beacon', 0).buildTime;
  m.perks.grant(0, 'assault.blitz');
  assert.ok(Math.abs(place(m, 'beacon', 0).buildTime - b0 * 0.5) < 1e-9);
});

test('effects: Trophy Hunters and the Xenologist module scale alien xp', () => {
  const { m } = setup();
  m.perks.grant(0, 'hunter.xp');
  kill(m, 0, 100);
  assert.ok(Math.abs(m.perks.xp(0) - 115) < 1e-9);
  m.teamModules = () => ({ teamAlienXp: 1.1 });
  kill(m, 1, 100);
  assert.ok(Math.abs(m.perks.xp(1) - 110) < 1e-9);
});

test('score: capstones and same-branch cards rank higher; stubs rank lower', () => {
  const { m } = setup();
  const before = m.perks.score(0, 'assault.speed');
  m.perks.grant(0, 'assault.dmg');
  assert.ok(m.perks.score(0, 'assault.speed') > before);
  assert.ok(m.perks.score(0, 'bastion.fortress') > m.perks.score(0, 'bastion.turret'));
  assert.ok(m.perks.score(0, 'hunter.tamer') < m.perks.score(0, 'hunter.hp'), 'a stub capstone is not chosen by the AI');
  m.perks.grant(1, 'bastion.fortress');
  assert.ok(m.perks.score(0, 'assault.blitz') > 0);
});

test('a whole AI-only match: both teams level and pick when aliens die', () => {
  const m = new Match({ seed: 7, soldiers: 3 });
  for (let i = 0; i < 20 * 120; i++) {
    m.tick(0.05);
    if (i % 100 === 0) for (const t of [0, 1]) {
      const a = m.aliens.list()[0];
      const bot = [...m.players.values()].find((p) => p.team === t && p.bot);
      if (a && bot) m.aliens.kill(a, bot);
    }
  }
  for (const t of [0, 1]) {
    assert.ok(m.perks.level(t) >= 2, `team ${t} level ${m.perks.level(t)}`);
    assert.equal(m.perks.owned(t).length, m.perks.level(t) - 1, 'every level was picked');
  }
});
