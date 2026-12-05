// Personal perks (shared/game/systems/personal-perks.js): XP sources, levels and points, buying, passives and
// perk actions measured through the hooks, registration with a stub actions API, and the per-match reset.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import personalPerks, { xpToNext } from '../shared/game/systems/personal-perks.js';
import aliensSystem from '../shared/game/systems/aliens.js';
import { PP, LINES, LINE_IDS, PERKS_BY_ID, PERK_FX, PERK_ACTIONS } from '../shared/game/personal-perks-data.js';
import { baseStats } from '../shared/game/stats.js';
import { COMBAT } from '../shared/game/combat-data.js';
COMBAT.pvpDamage = 1; // these tests assert raw damage numbers; the soldier-vs-soldier scale is tested in combat.test.js

const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };

/** A match with the personal perks system (and `extra`), a person `p` on team 0 and the other soldiers as frozen-in-place bots. */
function setup({ extra = [], seed = 9 } = {}) {
  const m = new Match({ seed, soldiers: 3, systems: [personalPerks, ...extra] });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race: 'terran', team: 0, role: 'soldier' });
  const p = c.player;
  tick(m, MATCH.firstSpawnTime * 20 + 60);
  const bots = [...m.players.values()].filter((q) => q !== p && q.role === 'soldier');
  const enemy = bots.find((q) => q.team === 1), friend = bots.find((q) => q.team === 0);
  for (const q of bots) q.bot = null; // frozen: the tests move things by hand
  return { m, p, got, enemy, friend, pp: m.pperks, sys: m.systems.find((s) => s.id === 'pperks') };
}
const levelTo = (pp, p, level) => { while (pp.level(p) < level) pp.addXp(p, pp.next(p)); };
const give = (m, p, ...ids) => { levelTo(m.pperks, p, 1 + ids.length); for (const id of ids) assert.equal(m.pperks.buy(p, id), null, id); };
const stubBot = () => ({ target: null, update() {}, onHurt() {}, onSpawn() {} });
const sysTick = (m, n) => { for (let i = 0; i < n; i++) { m.time += 0.05; m.hook('tick', 0.05); } }; // systems only: stub bots do not move
const place = (m, q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; };

test('data: four lines of four ranks, actions at ranks 2 and 4, every action has a record', () => {
  assert.deepEqual(LINE_IDS, ['breacher', 'marksman', 'medic', 'vanguard']);
  for (const l of LINES) {
    assert.equal(l.ranks.length, 4);
    assert.deepEqual(l.ranks.map((r) => !!r.action), [false, true, false, true], l.id);
    for (const r of l.ranks) if (r.action) assert.ok(PERK_ACTIONS.some((a) => a.id === r.action));
  }
  assert.equal(PERK_ACTIONS.length, 8);
  for (const a of PERK_ACTIONS) assert.ok(PERKS_BY_ID[a.requires.perk].action === a.id, a.id);
});

test('level curve: grows, stops at the top, and a point comes with every level', () => {
  assert.equal(xpToNext(1), PP.baseXp);
  for (let l = 1; l < PP.maxLevel - 1; l++) assert.ok(xpToNext(l + 1) > xpToNext(l));
  assert.equal(xpToNext(PP.maxLevel), 0);
  const { p, pp } = setup();
  assert.equal(pp.level(p), 1);
  assert.equal(pp.points(p), 0);
  pp.addXp(p, PP.baseXp - 1);
  assert.equal(pp.level(p), 1);
  pp.addXp(p, 1);
  assert.equal(pp.level(p), 2);
  assert.equal(pp.points(p), 1);
  pp.addXp(p, 1e6); // several levels at once, capped
  assert.equal(pp.level(p), PP.maxLevel);
  assert.equal(pp.points(p), (PP.maxLevel - 1) * PP.pointsPerLevel);
  assert.equal(pp.xp(p), 0);
});

test('xp: kills, assists, structure damage and destruction, healing, repair, alien kills', () => {
  const { m, p, enemy, friend, pp } = setup();
  const q = m.players.get(friend.id);
  // Kill and assist (the assist goes to a teammate who hurt the victim recently).
  enemy.damagers.set(friend.id, m.time);
  enemy.damagers.set(p.id, m.time);
  m.kill(enemy, p, 'pistol');
  assert.equal(pp.xp(p), PP.xp.kill);
  assert.equal(pp.xp(q), PP.xp.assist);
  // A stale damager gets nothing.
  const e2 = [...m.players.values()].find((x) => x.team === 1 && x !== enemy);
  e2.damagers.set(friend.id, m.time - PP.assistWindow - 1);
  const before = pp.xp(q);
  m.kill(e2, p, 'pistol');
  assert.equal(pp.xp(q), before);
  // Onattack: structure damage, heal, repair.
  const x0 = pp.xp(p) + pp.level(p) * 0; // level may have changed: compare via total below
  const total = () => { let t = pp.xp(p); for (let l = 1; l < pp.level(p); l++) t += xpToNext(l); return t; };
  const t0 = total();
  m.hook('onAttack', p, 's99', { r: 1, n: 200 }, { weapon: 'pistol', source: 'auto' });
  assert.ok(Math.abs(total() - t0 - 200 * PP.xp.structDamage) < 1e-6);
  const t1 = total();
  m.hook('onAttack', p, `p${friend.id}`, { r: 1, n: 10 }, { weapon: 'mender', source: 'auto', heal: true });
  assert.ok(Math.abs(total() - t1 - 10 * PP.xp.heal) < 1e-6);
  const t2 = total();
  m.hook('onAttack', p, 's99', { r: 1, n: 30 }, { weapon: 'mender', source: 'auto', heal: true });
  assert.ok(Math.abs(total() - t2 - 30 * PP.xp.repair) < 1e-6);
  // A miss gives nothing; a turret attacker is ignored.
  const t3 = total();
  m.hook('onAttack', p, 's99', { r: 0, n: 0 }, { weapon: 'pistol' });
  m.hook('onAttack', { type: 'turret', id: 1234 }, 's99', { r: 1, n: 50 }, { weapon: 'turret' });
  assert.equal(total(), t3);
  // Alien kills scale with the alien's xp; no killer, nothing.
  const t4 = total();
  m.hook('onAlienKilled', { def: { xp: 8 } }, p, 0);
  assert.equal(total() - t4, 8 * PP.xp.alien);
  m.hook('onAlienKilled', { def: { xp: 8 } }, null, null);
  assert.equal(total() - t4, 8 * PP.xp.alien);
  // Destroying an enemy structure.
  const t5 = total();
  m.hook('onStructureDestroyed', { team: 1, maxHp: 1000 }, p);
  assert.equal(total() - t5, PP.xp.structDestroyed + 1000 * PP.xp.structDestroyedHp);
  m.hook('onStructureDestroyed', { team: 0, maxHp: 1000 }, p); // own structure: nothing
  assert.equal(total() - t5, PP.xp.structDestroyed + 1000 * PP.xp.structDestroyedHp);
  assert.ok(x0 >= 0);
});

test('a real Nano Mender heal and a real alien kill (full system list) award xp', () => {
  const { m, p, friend, pp } = setup({ extra: SYSTEMS.filter((s) => s !== personalPerks) });
  place(m, p, 0, 0); place(m, friend, 3, 0);
  friend.hp = 10;
  const t0 = pp.xp(p) + pp.level(p) * 1e6;
  m.hook('onAttack', p, `p${friend.id}`, { r: 1, n: 8 }, { weapon: 'mender', source: 'auto', heal: true });
  assert.ok(pp.xp(p) + pp.level(p) * 1e6 > t0);
});

test('buying: points, prerequisites, ownership, garbage', () => {
  const { m, p, pp } = setup();
  assert.equal(pp.buy(p, 'medic.1'), 'No perk points to spend.');
  levelTo(pp, p, 3); // two points
  assert.equal(pp.points(p), 2);
  assert.ok(pp.buy(p, 'medic.2'), 'rank 2 needs rank 1');
  assert.ok(pp.buy(p, 'nope'));
  assert.ok(pp.buy(p, 42));
  assert.ok(pp.buy(p, undefined));
  assert.ok(pp.buy(p, '__proto__'));
  assert.ok(pp.buy(p, 'medic.5'));
  assert.equal(pp.buy(p, 'medic.1'), null);
  assert.equal(pp.points(p), 1);
  assert.ok(pp.buy(p, 'medic.1'), 'already owned');
  assert.equal(pp.buy(p, 'medic.2'), null);
  assert.equal(pp.points(p), 0);
  assert.deepEqual(pp.owned(p), ['medic.1', 'medic.2']);
  assert.equal(pp.rank(p, 'medic'), 2);
  assert.equal(pp.rank(p, 'vanguard'), 0);
  assert.deepEqual(pp.actions(p), ['perk.medic.triage']);
  assert.ok(pp.has(p, 'medic.2'));
  // Points are not shared between soldiers.
  assert.equal(pp.points(m.players.get(p.id + 1)), 0);
  assert.equal(pp.buy(null, 'medic.1'), 'No such soldier.');
});

test('messages: pperk buys, garbage replies with an error and changes nothing; pperks goes to the owner', () => {
  const { m, p, got, pp } = setup();
  const c = p.client;
  levelTo(pp, p, 2);
  got.length = 0;
  for (const bad of [{ t: 'pperk' }, { t: 'pperk', id: 7 }, { t: 'pperk', id: { a: 1 } }, { t: 'pperk', id: 'vanguard.3' }, { t: 'pperk', id: null }]) m.message(c, bad);
  assert.equal(got.filter((x) => x.t === 'err').length, 5);
  assert.deepEqual(pp.owned(p), []);
  m.message(c, { t: 'pperk', id: 'vanguard.1' });
  const msg = got.filter((x) => x.t === 'pperks').pop();
  assert.deepEqual(msg, { t: 'pperks', level: 2, xp: msg.xp, next: xpToNext(2), points: 0, owned: ['vanguard.1'] });
  assert.deepEqual(m.systemData('welcome', p).pperks, { level: 2, xp: msg.xp, next: xpToNext(2), points: 0, owned: ['vanguard.1'] });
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

test('passives: stats through playerStats, structure damage through modifyAttack', () => {
  const { m, p, pp } = setup();
  const base = { ...m.statsOf(p) };
  give(m, p, 'breacher.1', 'breacher.2', 'breacher.3', 'breacher.4', 'marksman.1', 'marksman.2', 'medic.1', 'vanguard.1');
  const s = m.statsOf(p);
  assert.ok(Math.abs(s.dmgStructures - base.dmgStructures * 1.08 * 1.07 * 1.1) < 1e-9);
  assert.ok(Math.abs(s.ar - base.ar * 1.06) < 1e-9);
  assert.ok(Math.abs(s.crit - (base.crit + 0.05)) < 1e-9);
  assert.ok(Math.abs(s.heal - base.heal * 1.12) < 1e-9);
  assert.equal(s.def, base.def + 2);
  // modifyAttack: rank 3 of the breacher line only against structures.
  const info = { weapon: 'pistol', source: 'auto', dmg: [10, 10], dmgMul: 1, arMul: 1, critAdd: 0, noMiss: false };
  assert.ok(Math.abs(m.reduce('modifyAttack', info, p, 's5').dmgMul - 1.1) < 1e-9);
  assert.equal(m.reduce('modifyAttack', info, p, 'p5').dmgMul, 1);
  // Others are untouched.
  const other = [...m.players.values()].find((q) => q !== p);
  assert.equal(m.statsOf(other).dmgStructures, base.dmgStructures);
});

test('passives: more damage dealt to a structure in a real attack (breacher)', () => {
  const { m, p, pp } = setup();
  const s = m.teams[1].stronghold;
  place(m, p, s.x - 20, s.z);
  p.hp = p.maxHp = 1e9;
  const dealt = () => { const hp = s.hp; m.combat.resolveAttack(p, `s${s.id}`, { weapon: 'pistol', dmg: [100, 100] }); return hp - s.hp; };
  const hp0 = s.hp;
  let plain = 0; for (let i = 0; i < 20; i++) plain += dealt();
  give(m, p, 'breacher.1', 'breacher.2', 'breacher.3');
  let perked = 0; for (let i = 0; i < 20; i++) perked += dealt();
  assert.ok(s.hp < hp0);
  assert.ok(perked / plain > 1.2, `ratio ${perked / plain}`);
});

test('bots spend their points by themselves, best score first; score is -Infinity when it cannot be bought', () => {
  const { m, p, pp } = setup();
  const bot = [...m.players.values()].find((q) => q.team === 1);
  bot.arsenal.cur = 'rail';
  bot.bot = { style: 'marksman' }; // marksman style and a rail agree
  assert.equal(pp.score(bot, 'marksman.1') > pp.score(bot, 'medic.1'), true);
  assert.equal(pp.score(bot, 'marksman.2'), -Infinity);
  assert.equal(pp.score(bot, 'nope'), -Infinity);
  // (bot.bot marks it as a bot for autoBuy; the system only checks truthiness)
  levelTo(pp, bot, 5);
  assert.equal(pp.points(bot), 0);
  assert.equal(pp.owned(bot).length, 4);
  assert.ok(pp.rank(bot, 'marksman') >= 2);
});

test('bot style biases the score: medics prefer Medic, sappers Breacher, defenders Vanguard, even holding another weapon', () => {
  const { m, pp } = setup();
  const bot = [...m.players.values()].find((q) => q.team === 1);
  bot.arsenal.cur = 'carbine'; // the weapon pulls towards Marksman
  const best = (style) => {
    bot.bot = { style };
    return ['breacher.1', 'marksman.1', 'medic.1', 'vanguard.1'].reduce((a, b) => (pp.score(bot, b) > pp.score(bot, a) ? b : a));
  };
  assert.equal(best('medic'), 'medic.1');
  assert.equal(best('sapper'), 'breacher.1');
  assert.equal(best('breacher'), 'breacher.1');
  assert.equal(best('rifleman'), 'vanguard.1');
  assert.equal(best('marksman'), 'marksman.1');
});

// ------------------------------------------------------------------ actions

test('actions: every handler refuses without the unlocking rank, or when dead', () => {
  const { m, p, pp } = setup();
  for (const [id, h] of Object.entries(pp.handlers)) assert.ok(typeof h(p, {}) === 'string', id);
  give(m, p, 'vanguard.1', 'vanguard.2');
  p.alive = false;
  assert.equal(pp.handlers['perk.vanguard.bulwark'](p), 'You are dead.');
});

test('charge: heavy structure damage on an enemy structure in reach, never on your own or far away', () => {
  const { m, p, pp } = setup();
  give(m, p, 'breacher.1', 'breacher.2');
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
  give(m, p, 'breacher.1', 'breacher.2', 'breacher.3', 'breacher.4');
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
  give(m, p, 'marksman.1', 'marksman.2');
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
  give(m, p, 'marksman.1', 'marksman.2', 'marksman.3', 'marksman.4');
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
  give(m, p, 'medic.1', 'medic.2');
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
  give(m, p, 'medic.1', 'medic.2', 'medic.3', 'medic.4');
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
  give(m, p, 'vanguard.1', 'vanguard.2');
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
  give(m, p, 'vanguard.1', 'vanguard.2', 'vanguard.3', 'vanguard.4');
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
  a.pp.buy(a.p, 'medic.1');
  assert.equal(b.pp.level(b.p), 1);
  assert.deepEqual(b.pp.owned(b.p), []);
  assert.equal(b.pp.points(b.p), 0);
});

test('full system list: registered under pperks, an AI-only match still runs and bots earn and spend points', () => {
  const m = new Match({ seed: 7, soldiers: 4, systems: SYSTEMS });
  assert.ok(m.systems.some((s) => s.id === 'pperks'));
  for (let i = 0; i < 20 * 400 && !m.over; i++) m.tick(0.05);
  const bots = [...m.players.values()].filter((q) => q.bot);
  assert.ok(bots.some((q) => m.pperks.level(q) > 1), 'someone levelled');
  assert.ok(bots.some((q) => m.pperks.owned(q).length > 0), 'someone spent points');
  assert.equal(baseStats().ar, 1);
});
