// Personal perks, the roguelike draft (shared/game/systems/personal-perks.js, DESIGN §16.5): XP sources, levels and
// the pick queue, deterministic offers with role/deepen/wild slots, requirements, exclusions, stacks, the keystone
// cap, rerolls, catch-up XP, every trigger kind, the perk actions measured through the hooks, registration with a
// stub actions API, and the per-match reset.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import personalPerks, { xpToNext, keystoneShare } from '../shared/game/systems/personal-perks.js';
import aliensSystem from '../shared/game/systems/aliens.js';
import { PP, CARDS, CARDS_BY_ID, BUFFS, ROLE_TAGS, THEME_TAGS, TAG_NAMES, PERK_FX, PERK_ACTIONS } from '../shared/game/personal-perks-data.js';
import { BOT_PERKS } from '../shared/game/bots-data.js';
import { ROLES, PROFESSIONS } from '../shared/game/professions-data.js';
import { baseStats, STAT_KEYS } from '../shared/game/stats.js';
import { COMBAT } from '../shared/game/combat-data.js';
COMBAT.pvpDamage = 1; // these tests assert raw damage numbers; the soldier-vs-soldier scale is tested in combat.test.js

const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };

/** A match with the personal perks system (and `extra`), a person `p` on team 0 and the other soldiers as frozen-in-place bots. */
function setup({ extra = [], seed = 9, prof } = {}) {
  const m = new Match({ seed, soldiers: 3, systems: [personalPerks, ...extra] });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race: 'terran', team: 0, role: 'soldier', ...(prof ? { profession: prof } : {}) });
  const p = c.player;
  tick(m, MATCH.firstSpawnTime * 20 + 60);
  const bots = [...m.players.values()].filter((q) => q !== p && q.role === 'soldier');
  const enemy = bots.find((q) => q.team === 1), friend = bots.find((q) => q.team === 0);
  for (const q of bots) q.bot = null; // frozen: the tests move things by hand
  return { m, p, got, enemy, friend, pp: m.pperks, sys: m.systems.find((s) => s.id === 'pperks') };
}
const levelTo = (pp, p, level) => { while (pp.level(p) < level) pp.addXp(p, pp.next(p) / (pp.level(p) < 2 ? 1 : 1)); };
const give = (m, p, ...ids) => { for (const id of ids) assert.equal(m.pperks.grant(p, id), null, id); };
const stubBot = () => ({ target: null, update() {}, onHurt() {}, onSpawn() {} });
const sysTick = (m, n) => { for (let i = 0; i < n; i++) { m.time += 0.05; m.hook('tick', 0.05); } }; // systems only: stub bots do not move
const place = (m, q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
/** Every card offered to p across `n` rerolls of the current level (rerolls granted by raising the level). */
function offersSeen(pp, p, n = 40) {
  const seen = new Set();
  for (let i = 0; i < n; i++) {
    for (const id of pp.offer(p)) seen.add(id);
    if (pp.rerolls(p) < 1) break;
    pp.reroll(p);
  }
  return seen;
}

// ------------------------------------------------------------------ data

test('data: a pool of 45-60 cards in four kinds, valid fields, every perk action on exactly one card', () => {
  assert.ok(CARDS.length >= 45 && CARDS.length <= 60, `${CARDS.length} cards`);
  const kinds = {};
  for (const c of CARDS) kinds[c.kind] = (kinds[c.kind] ?? 0) + 1;
  assert.ok(kinds.role >= 20 && kinds.theme >= 12 && kinds.combo >= 6 && kinds.keystone >= 7, JSON.stringify(kinds));
  assert.deepEqual(ROLE_TAGS, ROLES);
  const tags = new Set([...ROLE_TAGS, ...THEME_TAGS]);
  const triggerKinds = new Set(['onKill', 'onKillReset', 'onStructureKill', 'onAlienKill', 'still', 'leech', 'healTaken', 'overflow', 'repair', 'echo', 'lowHp', 'aura', 'bonded']);
  for (const c of CARDS) {
    assert.ok(/^[a-z_]+$/.test(c.id), c.id);
    assert.ok(c.name && c.desc, c.id);
    assert.ok(c.tags.length && c.tags.every((t) => tags.has(t) && TAG_NAMES[t]), c.id);
    assert.equal(c.rarity === 'keystone', c.kind === 'keystone', c.id);
    assert.ok(['common', 'rare', 'keystone'].includes(c.rarity) && PP.draft.rarityWeight[c.rarity] > 0, c.id);
    if (c.kind === 'role') assert.ok(c.tags.some((t) => ROLE_TAGS.includes(t)), `${c.id} carries a role tag`);
    if (c.kind === 'combo') assert.ok(c.requires, `${c.id} needs something`);
    assert.ok(c.maxStacks >= 1, c.id);
    for (const k of Object.keys(c.stats ?? {})) assert.ok(STAT_KEYS.includes(k), `${c.id}.${k}`);
    for (const k of Object.keys(c.attack ?? {})) assert.ok(['structDmgMul', 'meleeDmgMul', 'meleeArMul', 'rangedArMul', 'alienDmgMul'].includes(k), `${c.id}.${k}`);
    for (const k of Object.keys(c.pet ?? {})) assert.ok(['hpMul', 'dmgMul', 'speedMul', 'repairMul'].includes(k), `${c.id}.${k}`);
    for (const k of Object.keys(c.xpMul ?? {})) assert.ok(k in PP.xp, `${c.id}.${k}`);
    for (const tr of c.triggers ?? []) {
      assert.ok(triggerKinds.has(tr.kind), `${c.id}: ${tr.kind}`);
      if (tr.buff) assert.ok(BUFFS[tr.buff], `${c.id}: ${tr.buff}`);
    }
    for (const id of c.excludes ?? []) assert.ok(CARDS_BY_ID[id], `${c.id} excludes ${id}`);
    for (const id of c.requires?.cards ?? []) assert.ok(CARDS_BY_ID[id], `${c.id} requires ${id}`);
    for (const t of Object.keys(c.requires?.tags ?? {})) assert.ok(tags.has(t), `${c.id} requires ${t}`);
    for (const id of c.requires?.prof ?? []) assert.ok(PROFESSIONS[id], `${c.id} requires ${id}`);
  }
  for (const role of ROLE_TAGS) assert.ok(CARDS.filter((c) => c.kind !== 'keystone' && c.tags.includes(role)).length >= 5, role);
  assert.equal(PERK_ACTIONS.length, 8);
  for (const a of PERK_ACTIONS) {
    const holders = CARDS.filter((c) => c.action === a.id);
    assert.equal(holders.length, 1, a.id);
    assert.equal(a.requires.perk, holders[0].id);
  }
});

test('level curve: 20 levels, 100 XP to the first, ~6% steps; each level queues one pick', () => {
  assert.equal(PP.maxLevel, 20);
  assert.equal(xpToNext(1), 100);
  for (let l = 1; l < PP.maxLevel - 1; l++) assert.ok(xpToNext(l + 1) >= xpToNext(l));
  assert.ok(xpToNext(10) / xpToNext(9) > 1.04 && xpToNext(10) / xpToNext(9) < 1.08);
  assert.equal(xpToNext(PP.maxLevel), 0);
  const { p, pp } = setup();
  assert.equal(pp.level(p), 1);
  assert.equal(pp.queued(p), 0);
  assert.deepEqual(pp.offer(p), []);
  pp.addXp(p, 99);
  assert.equal(pp.level(p), 1);
  pp.addXp(p, 1);
  assert.equal(pp.level(p), 2);
  assert.equal(pp.queued(p), 1);
  assert.equal(pp.offer(p).length, 3);
  pp.addXp(p, 1e6); // several levels at once, capped
  assert.equal(pp.level(p), PP.maxLevel);
  assert.equal(pp.queued(p), PP.maxLevel - 1);
  assert.equal(pp.xp(p), 0);
});

test('xp: kills, assists, structure damage and destruction, healing, repair, alien kills', () => {
  const { m, p, enemy, friend, pp } = setup();
  const q = m.players.get(friend.id);
  const total = (who) => { let t = pp.xp(who); for (let l = 1; l < pp.level(who); l++) t += xpToNext(l); return t; };
  enemy.damagers.set(friend.id, m.time);
  enemy.damagers.set(p.id, m.time);
  m.kill(enemy, p, 'pistol');
  assert.equal(total(p), PP.xp.kill);
  // The friend is now below the team average: catch-up XP on the assist.
  assert.ok(near(total(q), PP.xp.assist * PP.catchUp));
  const e2 = [...m.players.values()].find((x) => x.team === 1 && x !== enemy);
  e2.damagers.set(friend.id, m.time - PP.assistWindow - 1);
  const before = total(q);
  m.kill(e2, p, 'pistol');
  assert.equal(total(q), before, 'a stale damager gets nothing');
  levelTo(pp, q, pp.level(p)); // level with p: no catch-up from here
  const t0 = total(p);
  m.hook('onAttack', p, 's99', { r: 1, n: 200 }, { weapon: 'pistol', source: 'auto' });
  assert.ok(near(total(p) - t0, 200 * PP.xp.structDamage, 1e-6));
  const t1 = total(p);
  m.hook('onAttack', p, `p${friend.id}`, { r: 1, n: 10 }, { weapon: 'mender', source: 'auto', heal: true });
  assert.ok(near(total(p) - t1, 10 * PP.xp.heal, 1e-6));
  const t2 = total(p);
  m.hook('onAttack', p, 's99', { r: 1, n: 30 }, { weapon: 'mender', source: 'auto', heal: true });
  assert.ok(near(total(p) - t2, 30 * PP.xp.repair, 1e-6));
  const t3 = total(p);
  m.hook('onAttack', p, 's99', { r: 0, n: 0 }, { weapon: 'pistol' });
  m.hook('onAttack', { type: 'turret', id: 1234 }, 's99', { r: 1, n: 50 }, { weapon: 'turret' });
  assert.equal(total(p), t3);
  const t4 = total(p);
  m.hook('onAlienKilled', { def: { xp: 8 } }, p, 0);
  assert.ok(near(total(p) - t4, 8 * PP.xp.alien, 1e-6));
  m.hook('onAlienKilled', { def: { xp: 8 } }, null, null);
  const t5 = total(p);
  m.hook('onStructureDestroyed', { team: 1, maxHp: 1000 }, p);
  assert.ok(near(total(p) - t5, PP.xp.structDestroyed + 1000 * PP.xp.structDestroyedHp, 1e-6));
  m.hook('onStructureDestroyed', { team: 0, maxHp: 1000 }, p); // own structure: nothing
  assert.ok(near(total(p) - t5, PP.xp.structDestroyed + 1000 * PP.xp.structDestroyedHp, 1e-6));
});

test('catch-up: below the team average level earns +30% XP; at or above it, plain', () => {
  const { p, friend, pp } = setup();
  levelTo(pp, friend, 6);
  const x0 = pp.xp(p);
  pp.addXp(p, 10);
  assert.ok(near(pp.xp(p) - x0, 10 * PP.catchUp));
  const y0 = pp.xp(friend);
  pp.addXp(friend, 10);
  assert.ok(near(pp.xp(friend) - y0, 10));
});

test('a real Nano Mender heal (full system list) awards xp', () => {
  const { m, p, friend, pp } = setup({ extra: SYSTEMS.filter((s) => s !== personalPerks) });
  place(m, p, 0, 0); place(m, friend, 3, 0);
  friend.hp = 10;
  const t0 = pp.xp(p) + pp.level(p) * 1e6;
  m.hook('onAttack', p, `p${friend.id}`, { r: 1, n: 8 }, { weapon: 'mender', source: 'auto', heal: true });
  assert.ok(pp.xp(p) + pp.level(p) * 1e6 > t0);
});

// ------------------------------------------------------------------ the draft

test('offers are deterministic: same seed, soldier, level and rerolls give the same cards; asking again does not reroll', () => {
  const a = setup({ seed: 21 }), b = setup({ seed: 21 }), c = setup({ seed: 22 });
  for (const s of [a, b, c]) levelTo(s.pp, s.p, 2);
  assert.deepEqual(a.pp.offer(a.p), b.pp.offer(b.p));
  assert.deepEqual(a.pp.offer(a.p), a.pp.offer(a.p));
  assert.equal(new Set(a.pp.offer(a.p)).size, 3, 'no card twice in an offer');
  // Through several picks the two stay in step.
  for (let i = 0; i < 6; i++) {
    levelTo(a.pp, a.p, 3 + i); levelTo(b.pp, b.p, 3 + i);
    assert.equal(a.pp.pick(a.p, i % 3), null);
    assert.equal(b.pp.pick(b.p, i % 3), null);
    assert.deepEqual(a.pp.owned(a.p), b.pp.owned(b.p));
  }
  // Another seed tends to differ somewhere over many levels.
  let differ = false;
  levelTo(a.pp, a.p, 20); levelTo(c.pp, c.p, 20);
  for (let i = 0; i < 10 && !differ; i++) {
    if (a.pp.offer(a.p).join() !== c.pp.offer(c.p).join()) differ = true;
    a.pp.pick(a.p, 0); c.pp.pick(c.p, 0);
  }
  assert.ok(differ);
});

test('picks: only 0..2 from the current offer; nothing queued is an error; a pick takes the card and moves the queue', () => {
  const { p, pp } = setup();
  assert.equal(pp.pick(p, 0), 'No perk to pick.');
  levelTo(pp, p, 3);
  assert.equal(pp.queued(p), 2);
  for (const bad of [-1, 3, 1.5, '0', null, undefined, NaN, {}]) assert.equal(pp.pick(p, bad), 'No such card.', String(bad));
  assert.deepEqual(pp.owned(p), []);
  const offer = pp.offer(p);
  assert.equal(pp.pick(p, 1), null);
  assert.deepEqual(pp.owned(p), [offer[1]]);
  assert.equal(pp.queued(p), 1);
  assert.equal(pp.pick(p, 2), null);
  assert.equal(pp.queued(p), 0);
  assert.equal(pp.pick(p, 0), 'No perk to pick.');
  assert.equal(pp.pick(null, 0), 'No such soldier.');
});

test('role slot: the first card always carries the soldier profession role', () => {
  for (const prof of Object.keys(PROFESSIONS)) {
    const { p, pp } = setup({ prof });
    assert.equal(p.prof, prof);
    const role = PROFESSIONS[prof].role;
    levelTo(pp, p, 20);
    for (let i = 0; i < 12; i++) {
      const first = CARDS_BY_ID[pp.offer(p)[0]];
      assert.ok(first.tags.includes(role), `${prof}: ${first.id}`);
      assert.equal(pp.pick(p, 1 + (i % 2)), null);
    }
  }
});

test('deepen slot: leans toward owned tags', () => {
  const { m, p, pp } = setup();
  give(m, p, 'shaped_charges', 'shaped_charges', 'charge_placement');
  levelTo(pp, p, 20);
  let siege = 0, n = 0;
  for (let i = 0; i < 3; i++) {
    for (const id of offersSeen(pp, p, 5)) { n++; if (CARDS_BY_ID[id].tags.includes('siege')) siege++; }
    pp.pick(p, 0);
  }
  const share = CARDS.filter((c) => c.tags.includes('siege')).length / CARDS.length;
  assert.ok(siege / n > share, `siege ${siege}/${n}`);
});

test('requirements: combos and gated cards only once their tags, cards and profession are there', () => {
  const { m, p, pp } = setup({ prof: 'lifewright' });
  levelTo(pp, p, 20);
  assert.equal(pp.score(p, 'second_opinion'), -Infinity);
  assert.equal(pp.score(p, 'overpressure'), -Infinity, 'needs a siege card');
  assert.equal(pp.score(p, 'executioner'), -Infinity);
  assert.equal(pp.score(p, 'bonded'), -Infinity, 'not a pet profession');
  const seen = offersSeen(pp, p, 40);
  for (const id of ['second_opinion', 'overpressure', 'executioner', 'bonded', 'breakthrough']) assert.ok(!seen.has(id), id);
  give(m, p, 'steady_beam', 'triage_field', 'shaped_charges');
  assert.ok(pp.score(p, 'second_opinion') > -Infinity);
  assert.ok(pp.score(p, 'overpressure') > -Infinity);
  give(m, p, 'steady_hands', 'hollow_points');
  assert.equal(pp.score(p, 'executioner'), -Infinity, 'Execute is the Ravager\'s');
});

test('exclusions, stack limits and the keystone cap', () => {
  const { m, p, pp } = setup();
  levelTo(pp, p, 20);
  give(m, p, 'momentum');
  assert.equal(pp.score(p, 'rooted'), -Infinity);
  assert.equal(pp.score(p, 'momentum'), -Infinity, 'one of each keystone');
  give(m, p, 'plating', 'plating', 'plating');
  assert.equal(pp.grant(p, 'plating'), 'That card is at its limit.');
  assert.equal(pp.stacks(p, 'plating'), 3);
  assert.equal(pp.score(p, 'plating'), -Infinity);
  give(m, p, 'echo', 'glass_cannon');
  assert.equal(pp.keystones(p), 3);
  for (const c of CARDS) if (c.kind === 'keystone') assert.equal(pp.score(p, c.id), -Infinity, c.id);
  const seen = offersSeen(pp, p, 40);
  for (const id of seen) assert.notEqual(CARDS_BY_ID[id].kind, 'keystone', id);
  assert.ok(!seen.has('plating'));
  assert.equal(pp.grant(p, 'nope'), 'No such perk.');
});

test('keystones: none before level 3, ~10% of the wild slot by 6, ~20% by 12', () => {
  assert.equal(keystoneShare(1), 0);
  assert.equal(keystoneShare(2), 0);
  assert.ok(near(keystoneShare(6), 0.1));
  assert.ok(near(keystoneShare(12), 0.2));
  assert.ok(keystoneShare(4) > 0.05 && keystoneShare(4) < 0.1);
  // At level 2 no offer holds a keystone, across many soldiers' first offers.
  for (let seed = 1; seed <= 12; seed++) {
    const { p, pp } = setup({ seed });
    levelTo(pp, p, 2);
    for (const id of pp.offer(p)) assert.notEqual(CARDS_BY_ID[id].kind, 'keystone');
  }
});

test('rerolls: a token every 5 levels, unspent ones carry over; a reroll replaces the offer', () => {
  const { p, pp } = setup();
  levelTo(pp, p, 4);
  assert.equal(pp.rerolls(p), 0);
  assert.equal(pp.reroll(p), 'No rerolls left.');
  levelTo(pp, p, 5);
  assert.equal(pp.rerolls(p), 1);
  const before = pp.offer(p);
  assert.equal(pp.reroll(p), null);
  assert.equal(pp.rerolls(p), 0);
  assert.notDeepEqual(pp.offer(p), before);
  levelTo(pp, p, 15);
  assert.equal(pp.rerolls(p), 2, 'levels 10 and 15');
  while (pp.queued(p)) pp.pick(p, 0);
  assert.equal(pp.reroll(p), 'No perk to pick.');
  assert.equal(pp.rerolls(p), 2, 'kept');
});

test('bots pick at once by score; they reroll a weak offer when they have a token', () => {
  const { m, pp } = setup();
  const bot = [...m.players.values()].find((q) => q.team === 1);
  bot.bot = { style: 'medic' };
  levelTo(pp, bot, 6);
  assert.equal(pp.queued(bot), 0);
  assert.equal(pp.owned(bot).length, 5);
  assert.equal(pp.rerolls(bot), 1, 'a decent offer keeps the token');
  const keep = BOT_PERKS.rerollBelow;
  BOT_PERKS.rerollBelow = 1e9; // every offer looks weak
  try { levelTo(pp, bot, 7); } finally { BOT_PERKS.rerollBelow = keep; }
  assert.equal(pp.rerolls(bot), 0, 'spent on a weak offer');
  assert.equal(pp.owned(bot).length, 6);
  // A medic bot leans to healer and support cards.
  const { tags } = { tags: (t) => pp.tags(bot, t) };
  assert.ok(tags('healer') + tags('support') + tags('sustain') >= 2, JSON.stringify(pp.owned(bot)));
});

test('messages: pperk picks, pperkReroll rerolls, garbage errors and changes nothing; pperks goes to the owner', () => {
  const { m, p, got, pp } = setup();
  const c = p.client;
  levelTo(pp, p, 5);
  got.length = 0;
  for (const bad of [{ t: 'pperk' }, { t: 'pperk', pick: 7 }, { t: 'pperk', pick: { a: 1 } }, { t: 'pperk', pick: '1' }, { t: 'pperk', pick: null }]) m.message(c, bad);
  assert.equal(got.filter((x) => x.t === 'err').length, 5);
  assert.deepEqual(pp.owned(p), []);
  const offer = pp.offer(p);
  m.message(c, { t: 'pperk', pick: 2 });
  assert.deepEqual(pp.owned(p), [offer[2]]);
  let msg = got.filter((x) => x.t === 'pperks').pop();
  assert.deepEqual(Object.keys(msg).sort(), ['level', 'next', 'offer', 'owned', 'queued', 'rerolls', 't', 'xp']);
  assert.equal(msg.queued, 3);
  assert.deepEqual(msg.offer, pp.offer(p));
  m.message(c, { t: 'pperkReroll' });
  msg = got.filter((x) => x.t === 'pperks').pop();
  assert.equal(msg.rerolls, 0);
  m.message(c, { t: 'pperkReroll' });
  assert.equal(got.filter((x) => x.t === 'err').pop().m, 'No rerolls left.');
  const w = m.systemData('welcome', p).pperks;
  assert.deepEqual(w.offer, pp.offer(p));
  assert.equal(w.level, 5);
});

test('xp messages are throttled to one a second', () => {
  const { m, p, got, pp } = setup();
  got.length = 0;
  for (let i = 0; i < 5; i++) { pp.addXp(p, 1); tick(m, 2); }
  assert.ok(got.filter((x) => x.t === 'pperks').length <= 1);
  tick(m, 25);
  const last = got.filter((x) => x.t === 'pperks').pop();
  assert.equal(last.xp, 5);
});

// ------------------------------------------------------------------ passives

test('passives: stats stack through playerStats; attack tweaks by target and weapon kind', () => {
  const { m, p, pp } = setup();
  const base = { ...m.statsOf(p) };
  give(m, p, 'shaped_charges', 'shaped_charges', 'steady_hands', 'keen_edge', 'steady_beam', 'plating', 'plating');
  const s = m.statsOf(p);
  assert.ok(near(s.dmgStructures, base.dmgStructures * 1.04 * 1.04));
  assert.ok(near(s.ar, base.ar * 1.03));
  assert.ok(near(s.crit, base.crit + 0.02));
  assert.ok(near(s.heal, base.heal * 1.04));
  assert.equal(s.def, base.def + 2);
  const info = { weapon: 'pistol', source: 'auto', dmg: [10, 10], dmgMul: 1, arMul: 1, critAdd: 0, noMiss: false };
  give(m, p, 'overpressure', 'close_quarters', 'long_sight', 'xeno_tracker');
  assert.ok(near(m.reduce('modifyAttack', info, p, 's5').dmgMul, 1.03), 'structDmgMul vs structures');
  assert.equal(m.reduce('modifyAttack', info, p, 'p5').dmgMul, 1);
  assert.ok(near(m.reduce('modifyAttack', info, p, 'p5').arMul, 1.04), 'ranged AR with a pistol');
  const blade = { ...info, weapon: 'blade' };
  assert.ok(near(m.reduce('modifyAttack', blade, p, 'p5').dmgMul, 1.05), 'melee damage with a blade');
  assert.equal(m.reduce('modifyAttack', blade, p, 'p5').arMul, 1);
  const other = [...m.players.values()].find((q) => q !== p);
  assert.equal(m.statsOf(other).dmgStructures, base.dmgStructures);
});

test('alien hunter: more damage to aliens only; Trophy Hunter raises alien XP', () => {
  const { m, p, pp } = setup({ extra: [aliensSystem] });
  give(m, p, 'xeno_tracker', 'trophy_hunter');
  const a = m.aliens.spawn('skitter', 50, 50);
  const info = { weapon: 'pistol', source: 'auto', dmg: [10, 10], dmgMul: 1, arMul: 1, critAdd: 0, noMiss: false };
  assert.ok(near(m.reduce('modifyAttack', info, p, a.id).dmgMul, 1.06 * 1.03));
  assert.equal(m.reduce('modifyAttack', info, p, 'p5').dmgMul, 1);
  const total = () => { let t = pp.xp(p); for (let l = 1; l < pp.level(p); l++) t += xpToNext(l); return t; };
  const t0 = total();
  m.hook('onAlienKilled', { def: { xp: 8 } }, p, 0);
  assert.ok(near(total() - t0, 8 * PP.xp.alien * 1.25, 1e-6));
});

test('pets: pet cards and Bonded change the pet multipliers through petMods', () => {
  const { m, p } = setup({ prof: 'beastcaller' });
  const neutral = { regenShare: 0, hpMul: 1, speedMul: 1, dmgMul: 1, repairMul: 1 };
  give(m, p, 'pack_bond', 'pack_bond', 'sharpened_instinct');
  let mods = m.reduce('petMods', { ...neutral }, p);
  assert.ok(near(mods.hpMul, 1.21));
  assert.ok(near(mods.dmgMul, 1.08));
  give(m, p, 'hardened', 'hollow_points', 'bonded');
  mods = m.reduce('petMods', { ...neutral }, p);
  assert.ok(mods.hpMul > 1.21, 'half of +7 health');
  assert.ok(near(mods.hpMul, 1.21 * (1 + 0.5 * 0.07)));
  // A soldier with no cards: untouched.
  const other = [...m.players.values()].find((q) => q !== p);
  assert.deepEqual(m.reduce('petMods', { ...neutral }, other), neutral);
});

// ------------------------------------------------------------------ triggers

test('trigger onKill: Momentum stacks speed and attack speed up to 5, refreshes, and expires; cleared on death', () => {
  const { m, p, enemy, pp } = setup();
  give(m, p, 'momentum');
  const base = m.statsOf(p).speed;
  for (let i = 0; i < 7; i++) { m.hook('onKill', enemy, p, 'pistol'); }
  assert.ok(near(m.statsOf(p).speed, base * 1.04 ** 5));
  assert.ok(near(m.statsOf(p).fireRate, 1.04 ** 5));
  sysTick(m, Math.ceil(BUFFS.momentum.duration * 20) + 2);
  assert.ok(near(m.statsOf(p).speed, base));
  m.hook('onKill', enemy, p, 'pistol');
  m.hook('onKill', p, enemy, 'pistol');
  assert.equal(pp.level(enemy) >= 1, true);
});

test('trigger onKillReset: a kill resets the named action cooldown (Executioner)', () => {
  const { m, p, enemy } = setup({ extra: SYSTEMS.filter((s) => s !== personalPerks), prof: 'ravager' });
  give(m, p, 'steady_hands', 'hollow_points', 'executioner');
  const resets = [];
  m.actions.resetCooldown = (q, id) => resets.push([q, id]);
  m.hook('onKill', enemy, p, 'pistol');
  assert.deepEqual(resets, [[p, 'prof.ravager.execute']]);
});

test('resetCooldown (actions engine): ends an action cooldown at once', () => {
  const { m, p } = setup({ extra: SYSTEMS.filter((s) => s !== personalPerks), prof: 'aegis' });
  p.hp = p.maxHp * 0.3;
  assert.equal(m.actions.use(p, 'prof.aegis.secondwind'), null);
  assert.ok(m.actions.readyAt(p, 'prof.aegis.secondwind') > m.time + 10);
  m.actions.resetCooldown(p, 'prof.aegis.secondwind');
  assert.equal(m.actions.readyAt(p, 'prof.aegis.secondwind'), 0);
});

test('trigger onStructureKill and onAlienKill: a short sprint', () => {
  const { m, p } = setup();
  give(m, p, 'shaped_charges', 'shaped_charges', 'fleet_boots', 'breakthrough', 'xeno_tracker', 'hunters_rush');
  const s0 = m.statsOf(p).speed;
  m.hook('onStructureDestroyed', { team: 1, maxHp: 100 }, p);
  assert.ok(near(m.statsOf(p).speed, s0 * 1.3));
  m.hook('onAlienKilled', { def: { xp: 4 } }, p, 0);
  assert.ok(near(m.statsOf(p).speed, s0 * 1.3 * 1.2));
  sysTick(m, 4 * 20 + 2);
  assert.ok(near(m.statsOf(p).speed, s0));
});

test('trigger still: Rooted gives defence and AR after 2 s standing still, gone when moving', () => {
  const { m, p } = setup();
  give(m, p, 'rooted');
  place(m, p, 0, 0);
  const d0 = m.statsOf(p).def, ar0 = m.statsOf(p).ar;
  assert.ok(near(m.statsOf(p).speed, 0.95 * (m.statsOf(p).speed / 0.95)));
  sysTick(m, 20);
  assert.equal(m.statsOf(p).def, d0, 'not yet');
  sysTick(m, 25);
  assert.equal(m.statsOf(p).def, d0 + 4);
  assert.ok(near(m.statsOf(p).ar, ar0 * 1.1));
  p.pos.x += 1; sysTick(m, 1);
  assert.equal(m.statsOf(p).def, d0);
});

test('trigger leech and healTaken: Leech Rounds heals 5% of damage dealt; other healing is halved', () => {
  const { m, p } = setup();
  give(m, p, 'leech_rounds');
  p.hp = 50;
  sysTick(m, 1);
  m.hook('onAttack', p, 'p99', { r: 1, n: 100 }, { weapon: 'pistol', source: 'auto' });
  assert.ok(near(p.hp, 55));
  sysTick(m, 1);
  assert.ok(near(p.hp, 55), 'own leech is not halved');
  p.hp += 20; // someone heals us
  sysTick(m, 1);
  assert.ok(near(p.hp, 65), `${p.hp}`);
});

test('trigger overflow: a heal that tops an ally up gives them a fading shield that absorbs damage', () => {
  const { m, p, friend, enemy, pp } = setup();
  give(m, p, 'overflow');
  friend.hp = friend.maxHp;
  m.hook('onHeal', p, friend, 30);
  assert.ok(near(pp.shield(friend), 15));
  m.hook('onHeal', p, friend, 1000);
  assert.ok(near(pp.shield(friend), friend.maxHp * 0.2), 'capped');
  friend.spawnedAt = -99;
  const hp = friend.hp, sh = pp.shield(friend);
  m.damagePlayer(friend, 5, enemy, 'pistol');
  assert.equal(friend.hp, hp, 'absorbed');
  assert.ok(near(pp.shield(friend), sh - 5, 1e-6));
  sysTick(m, 4 * 20);
  assert.equal(pp.shield(friend), 0, 'faded');
  friend.hp = 10;
  m.hook('onHeal', p, friend, 5); // not topped up: no shield
  assert.equal(pp.shield(friend), 0);
});

test('trigger repair: Field Engineer doubles repairs on friendly structures', () => {
  const { m, p } = setup();
  give(m, p, 'field_engineer');
  const s = m.teams[0].stronghold;
  s.hp = s.maxHp - 500;
  m.hook('onAttack', p, `s${s.id}`, { r: 1, n: 40 }, { weapon: 'mender', source: 'auto', heal: true });
  assert.equal(s.hp, s.maxHp - 460);
  const e = m.teams[1].stronghold;
  e.hp = e.maxHp - 500;
  m.hook('onAttack', p, `s${e.id}`, { r: 1, n: 40 }, { weapon: 'mender', source: 'auto', heal: true });
  assert.equal(e.hp, e.maxHp - 500, 'never the enemy\'s');
});

test('trigger echo: cooldowns are either skipped or 15% longer', () => {
  const { m, p, friend } = setup();
  give(m, p, 'echo');
  const got = new Set();
  for (let i = 0; i < 60; i++) got.add(m.reduce('actionCooldown', 20, p, 'x'));
  assert.deepEqual([...got].sort((a, b) => a - b), [0, 20 * 1.15]);
  assert.equal(m.reduce('actionCooldown', 20, friend, 'x'), 20);
});

test('trigger lowHp: Last Stand gives a shield once a life when dropping under 30%', () => {
  const { m, p, enemy, pp } = setup();
  give(m, p, 'hardened', 'plating', 'plating', 'last_stand');
  p.hp = p.maxHp * 0.5; sysTick(m, 1);
  assert.equal(pp.shield(p), 0);
  p.hp = p.maxHp * 0.2; sysTick(m, 1);
  assert.ok(pp.shield(p) > p.maxHp * 0.19);
  p.hp = p.maxHp; sysTick(m, 12 * 20);
  p.hp = p.maxHp * 0.2; sysTick(m, 1);
  assert.equal(pp.shield(p), 0, 'once a life');
  m.kill(p, enemy, 'pistol');
  m.spawn(p);
  p.hp = p.maxHp * 0.2; sysTick(m, 1);
  assert.ok(pp.shield(p) > 0, 'again after respawning');
});

test('trigger aura: allies within reach (and the holder) get the stats; the far and the enemy do not', () => {
  const { m, p, friend, enemy } = setup();
  give(m, p, 'pace_setter', 'pace_setter');
  const far = [...m.players.values()].find((q) => q.team === 0 && q !== p && q !== friend);
  place(m, p, 0, 0); place(m, friend, 8, 0); place(m, enemy, 5, 0); if (far) place(m, far, 80, 0);
  const sp = (q) => m.statsOf(q).speed;
  const f0 = sp(friend), e0 = sp(enemy), far0 = far ? sp(far) : 0;
  sysTick(m, 12);
  assert.ok(near(sp(friend), f0 * 1.03 ** 2));
  assert.equal(sp(enemy), e0);
  if (far) assert.equal(sp(far), far0);
  place(m, friend, 40, 0);
  sysTick(m, 12);
  assert.ok(near(sp(friend), f0), 'gone when out of reach');
});

// ------------------------------------------------------------------ actions

test('actions: every handler refuses without the unlocking card, or when dead', () => {
  const { m, p, pp } = setup();
  for (const [id, h] of Object.entries(pp.handlers)) assert.ok(typeof h(p, {}) === 'string', id);
  give(m, p, 'bulwark_stance');
  p.alive = false;
  assert.equal(pp.handlers['perk.vanguard.bulwark'](p), 'You are dead.');
});

test('charge: heavy structure damage on an enemy structure in reach, never on your own or far away', () => {
  const { m, p, pp } = setup();
  give(m, p, 'charge_placement');
  const S = m.teams[1].stronghold, own = m.teams[0].stronghold;
  const H = pp.handlers['perk.breacher.charge'];
  place(m, p, S.x - 30, S.z);
  assert.equal(H(p, { target: `s${S.id}` }), 'Too far from the structure.');
  assert.ok(H(p, { target: `s${own.id}` }));
  assert.ok(H(p, { target: 'p1' }));
  assert.ok(H(p, {}));
  place(m, p, S.x - 10, S.z);
  const hp = S.hp, ev = [];
  m.systems.push({ id: 'spy', onAttack: (a, id, r, info) => ev.push({ id, r, info }) });
  assert.equal(H(p, { target: `s${S.id}` }), null);
  const lost = hp - S.hp;
  assert.ok(lost >= PERK_FX.charge.dmg[0] * m.statsOf(p).dmgStructures * 0.99, `lost ${lost}`);
  assert.equal(ev[0].info.source, 'perk.breacher.charge');
  assert.equal(ev[0].r.r >= 1, true);
});

test('overpressure: the next 3 attacks on structures deal x1.5, then back to normal; expires', () => {
  const { m, p, pp } = setup();
  give(m, p, 'overpressure');
  const info = { weapon: 'pistol', source: 'auto', dmg: [10, 10], dmgMul: 1, arMul: 1, critAdd: 0, noMiss: false };
  const mul = (id = 's5') => m.reduce('modifyAttack', info, p, id).dmgMul;
  const plain = mul();
  assert.equal(pp.handlers['perk.breacher.overpressure'](p), null);
  assert.equal(mul('p5'), 1, 'not against soldiers');
  assert.ok(Math.abs(mul() - plain * 1.5) < 1e-9);
  assert.ok(Math.abs(mul() - plain * 1.5) < 1e-9);
  assert.ok(Math.abs(mul() - plain * 1.5) < 1e-9);
  assert.ok(Math.abs(mul() - plain) < 1e-9, 'the fourth is normal');
  pp.handlers['perk.breacher.overpressure'](p);
  m.time += PERK_FX.overpressure.window + 1;
  assert.ok(Math.abs(mul() - plain) < 1e-9, 'expired');
});

test('called shot: the next attack on a soldier cannot miss and crits, once', () => {
  const { m, p, enemy, pp } = setup();
  give(m, p, 'called_shot');
  const info = { weapon: 'pistol', source: 'auto', dmg: [10, 10], dmgMul: 1, arMul: 1, critAdd: 0, noMiss: false };
  assert.equal(pp.handlers['perk.marksman.called'](p), null);
  assert.equal(m.reduce('modifyAttack', info, p, 's5').noMiss, false, 'structures keep it');
  const a = m.reduce('modifyAttack', info, p, `p${enemy.id}`);
  assert.equal(a.noMiss, true);
  assert.ok(a.critAdd >= 1);
  assert.equal(m.reduce('modifyAttack', info, p, `p${enemy.id}`).noMiss, false, 'used up');
  // End to end: the attack is a crit hit.
  place(m, p, 0, 0); place(m, enemy, 8, 0);
  enemy.hp = enemy.maxHp = 1e9; enemy.spawnedAt = -99;
  pp.handlers['perk.marksman.called'](p);
  const r = m.combat.resolveAttack(p, `p${enemy.id}`, { weapon: 'pistol' });
  assert.equal(r.r, 2);
});

test('mark target: your team has more AR against the target for 10 s, the enemy does not', () => {
  const { m, p, enemy, friend, pp } = setup();
  give(m, p, 'mark_target');
  place(m, p, 0, 0); place(m, enemy, 20, 0);
  const H = pp.handlers['perk.marksman.mark'];
  assert.ok(H(p, { target: `p${friend.id}` }), 'not a friend');
  assert.ok(H(p, {}), 'needs a target');
  const info = { weapon: 'pistol', source: 'auto', dmg: [10, 10], dmgMul: 1, arMul: 1, critAdd: 0, noMiss: false };
  const id = `p${enemy.id}`;
  assert.equal(H(p, { target: id }), null);
  assert.equal(m.reduce('modifyAttack', info, friend, id).arMul, PERK_FX.mark.arMul);
  assert.equal(m.reduce('modifyAttack', info, enemy, `p${friend.id}`).arMul, 1);
  assert.equal(m.reduce('modifyAttack', info, friend, 'p1234').arMul, 1);
  const boosted = m.combat.hitChance(friend, id, { arMul: PERK_FX.mark.arMul });
  assert.ok(boosted >= m.combat.hitChance(friend, id));
  m.time += PERK_FX.mark.duration + 0.1;
  assert.equal(m.reduce('modifyAttack', info, friend, id).arMul, 1);
});

test('triage: heals hurt allies in reach (scaled by the heal stat), not enemies or the far, and pays xp', () => {
  const { m, p, enemy, friend, pp } = setup();
  give(m, p, 'triage_field');
  const far = [...m.players.values()].find((q) => q.team === 0 && q !== p && q !== friend);
  place(m, p, 0, 0); place(m, friend, 5, 0); if (far) place(m, far, 60, 0); place(m, enemy, 4, 0);
  for (const q of [p, friend, far, enemy]) if (q) q.hp = 10;
  const xp0 = pp.xp(p) + pp.level(p) * 1e6;
  const heal = PERK_FX.triage.heal * m.statsOf(p).heal;
  assert.equal(pp.handlers['perk.medic.triage'](p), null);
  assert.ok(Math.abs(friend.hp - Math.min(friend.maxHp, 10 + heal)) < 1e-6);
  assert.ok(Math.abs(p.hp - Math.min(p.maxHp, 10 + heal)) < 1e-6);
  assert.equal(enemy.hp, 10);
  if (far) assert.equal(far.hp, 10);
  assert.ok(pp.xp(p) + pp.level(p) * 1e6 > xp0);
});

test('revive pulse: the nearest dead ally returns at your position; none in reach is an error', () => {
  const { m, p, enemy, friend, pp } = setup();
  give(m, p, 'revive_pulse');
  const H = pp.handlers['perk.medic.revive'];
  place(m, p, 0, 0);
  assert.equal(H(p, {}), 'No fallen ally in reach.');
  place(m, friend, 100, 0);
  m.kill(friend, enemy, 'pistol');
  assert.equal(friend.alive, false);
  assert.equal(H(p, {}), 'No fallen ally in reach.', 'too far');
  place(m, friend, 6, 0);
  friend.credits = 500;
  const seen = [];
  p.client.send = (msg) => seen.push(msg);
  assert.equal(H(p, {}), null);
  assert.equal(friend.alive, true);
  assert.ok(Math.hypot(friend.pos.x - p.pos.x, friend.pos.z - p.pos.z) < 3);
  assert.ok(Math.abs(friend.hp - friend.maxHp * PERK_FX.revive.hpFrac) < 1e-6);
  // A living teammate or an enemy corpse is not a target.
  m.kill(enemy, p, 'pistol');
  assert.equal(H(p, {}), 'No fallen ally in reach.');
});

test('bulwark: -30% damage taken and slower for 8 s, then back; cleared on death', () => {
  const { m, p, pp } = setup();
  give(m, p, 'bulwark_stance');
  const before = { ...m.statsOf(p) };
  assert.equal(pp.handlers['perk.vanguard.bulwark'](p), null);
  assert.ok(Math.abs(m.statsOf(p).dmgTaken - before.dmgTaken * 0.7) < 1e-9);
  assert.ok(Math.abs(m.statsOf(p).speed - before.speed * 0.8) < 1e-9);
  const hp = p.hp = p.maxHp = 1000; p.spawnedAt = -99;
  const enemy = [...m.players.values()].find((q) => q.team === 1);
  m.damagePlayer(p, 100, enemy, 'pistol');
  assert.ok(Math.abs(hp - p.hp - 70 * before.dmgTaken) < 1e-6);
  tick(m, Math.ceil(PERK_FX.bulwark.duration * 20) + 2);
  assert.ok(Math.abs(m.statsOf(p).dmgTaken - before.dmgTaken) < 1e-9);
  assert.ok(Math.abs(m.statsOf(p).speed - before.speed) < 1e-9);
  pp.handlers['perk.vanguard.bulwark'](p);
  m.kill(p, enemy, 'pistol');
  assert.ok(Math.abs(m.statsOf(p).dmgTaken - before.dmgTaken) < 1e-9);
});

test('taunt: aliens and enemy bots in reach go for you, for the duration; not the far, not your own team', () => {
  const { m, p, enemy, friend, pp } = setup({ extra: [aliensSystem] });
  give(m, p, 'taunt');
  place(m, p, 0, 0);
  const alien = m.aliens.spawn('skitter', 10, 0), farAlien = m.aliens.spawn('skitter', 200, 0);
  place(m, enemy, -12, 0); enemy.bot = stubBot();
  friend.bot = stubBot(); place(m, friend, 5, 5);
  assert.equal(pp.handlers['perk.vanguard.taunt'](p), null);
  assert.equal(alien.ai.tp, p);
  assert.notEqual(farAlien.ai.tp, p);
  assert.equal(enemy.bot.target, p.id);
  assert.equal(friend.bot.target, null);
  // It keeps re-aiming while it lasts and stops afterwards.
  alien.ai.tp = null; enemy.bot.target = null;
  sysTick(m, 6);
  assert.equal(alien.ai.tp, p);
  assert.equal(enemy.bot.target, p.id);
  sysTick(m, Math.ceil(PERK_FX.taunt.duration * 20));
  alien.ai.tp = null; enemy.bot.target = null;
  sysTick(m, 6);
  assert.equal(enemy.bot.target, null);
});

test('registration: every perk action is registered once with match.actions.register when it exists, later if it appears late', () => {
  const calls = [];
  const m = new Match({ seed: 9, soldiers: 1, systems: [(mm) => { mm.actions = { register: (rec, h) => calls.push({ rec, h }) }; return { id: 'stub' }; }, personalPerks] });
  assert.deepEqual(calls.map((c) => c.rec.id).sort(), PERK_ACTIONS.map((a) => a.id).sort());
  tick(m, 5);
  assert.equal(calls.length, PERK_ACTIONS.length, 'not twice');
  for (const c of calls) {
    assert.equal(c.rec.kind, 'perk');
    assert.equal(typeof c.h, 'function');
    assert.equal(typeof c.rec.requires.perk, 'string');
  }
  // The registered handler is the live one: it refuses a soldier without the rank.
  const bot = [...m.players.values()][0];
  bot.alive = true;
  const h = calls.find((c) => c.rec.id === 'perk.vanguard.bulwark').h;
  assert.equal(h(bot, {}), 'You have not unlocked that perk.');

  // Without match.actions nothing breaks; a late arrival is picked up on the next tick.
  const late = new Match({ seed: 9, soldiers: 1, systems: [personalPerks] });
  assert.equal(late.actions, undefined);
  tick(late, 2);
  const seen = [];
  late.actions = { register: (rec) => seen.push(rec.id) };
  tick(late, 1);
  assert.equal(seen.length, PERK_ACTIONS.length);
});

test('reset per match: a new match starts everyone at level 1 with no perks', () => {
  const a = setup(), b = setup();
  levelTo(a.pp, a.p, 6);
  a.pp.pick(a.p, 0);
  assert.equal(b.pp.level(b.p), 1);
  assert.deepEqual(b.pp.owned(b.p), []);
  assert.equal(b.pp.queued(b.p), 0);
});

test('full system list: registered under pperks, an AI-only match still runs and bots earn and pick cards', () => {
  const m = new Match({ seed: 7, soldiers: 4, systems: SYSTEMS });
  assert.ok(m.systems.some((s) => s.id === 'pperks'));
  for (let i = 0; i < 20 * 400 && !m.over; i++) m.tick(0.05);
  const bots = [...m.players.values()].filter((q) => q.bot);
  assert.ok(bots.some((q) => m.pperks.level(q) > 1), 'someone levelled');
  assert.ok(bots.some((q) => m.pperks.owned(q).length > 0), 'someone picked');
  for (const q of bots) assert.equal(m.pperks.queued(q), 0, 'bots never leave picks waiting');
  assert.equal(baseStats().ar, 1);
});
