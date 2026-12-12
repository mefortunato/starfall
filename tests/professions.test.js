// Professions (shared/game/systems/professions.js, professions-data.js): the choice at join and its lock, the
// stat and attack contributions, every signature action's rules through match.actions, the pet stubs and bots.

import { runUntil } from './helpers/run.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { COMBAT } from '../shared/game/combat-data.js';
import { ACTION_CONFIG } from '../shared/game/actions-data.js';
import actions from '../shared/game/systems/actions.js';
import professions from '../shared/game/systems/professions.js';
import aliensSystem from '../shared/game/systems/aliens.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import {
  PROFESSIONS, PROFESSION_IDS, DEFAULT_PROFESSION, ACTION_LIST, ACTION_BY_ID, EFFECTS, PROF_FX, PET_STUB_ERROR,
  BOT_PROFESSIONS, pickBotProfession,
} from '../shared/game/professions-data.js';
import { DECIDE } from '../shared/game/bot-roles.js';
import { BOT_COMPOSITION } from '../shared/game/bots-roles-data.js';
COMBAT.pvpDamage = 1;

const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };
const sysTick = (m, n) => { for (let i = 0; i < n; i++) { m.time += 0.05; m.hook('tick', 0.05); } };
const secs = (m, s) => sysTick(m, Math.ceil(s * 20) + 1);
const place = (m, q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; };
const stubBot = () => ({ target: null, update() {}, onHurt() {}, onSpawn() {} });

/** A match with actions + professions (+ `extra`), a person on team 0 with `profession`, every other soldier frozen. */
function setup({ profession, extra = [], seed = 9 } = {}) {
  const m = new Match({ seed, soldiers: 3, systems: [actions, professions, ...extra] });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race: 'terran', team: 0, role: 'soldier', profession });
  const p = c.player;
  tick(m, MATCH.firstSpawnTime * 20 + 60);
  const others = [...m.players.values()].filter((q) => q !== p && q.role === 'soldier');
  const enemy = others.find((q) => q.team === 1), friend = others.find((q) => q.team === 0);
  for (const q of others) q.bot = null;
  place(m, p, 0, 0);
  return { m, p, c, got, enemy, friend, others };
}
/** Uses an action as `p` after clearing its cooldowns; returns the error (null = used). */
function use(m, p, id, target = null) {
  m.actions.reset(p);
  return m.actions.use(p, id, target);
}

test('data: seven professions, every role covered, 2 to 4 actions each, each with a record', () => {
  assert.equal(PROFESSION_IDS.length, 7);
  const roles = new Set(PROFESSION_IDS.map((id) => PROFESSIONS[id].role));
  for (const r of ['tank', 'healer', 'support', 'damage', 'pet']) assert.ok(roles.has(r), r);
  assert.equal(PROFESSION_IDS.filter((id) => PROFESSIONS[id].role === 'damage').length, 2);
  assert.deepEqual(PROFESSION_IDS.filter((id) => PROFESSIONS[id].pet), ['beastcaller', 'dronewright']);
  assert.ok(PROFESSIONS[DEFAULT_PROFESSION] && !PROFESSIONS[DEFAULT_PROFESSION].pet);
  for (const id of PROFESSION_IDS) {
    const P = PROFESSIONS[id];
    assert.equal(P.id, id);
    assert.ok(P.name && P.blurb && P.stats && P.attack);
    assert.ok(P.actions.length >= 2 && P.actions.length <= 4, id);
    for (const a of P.actions) assert.ok(ACTION_BY_ID[a], a);
  }
  assert.equal(ACTION_LIST.length, new Set(ACTION_LIST.map((a) => a.id)).size);
  for (const a of ACTION_LIST) assert.ok(PROFESSION_IDS.some((id) => PROFESSIONS[id].actions.includes(a.id)), `${a.id} belongs to a profession`);
  for (const [style, pool] of Object.entries(BOT_PROFESSIONS)) for (const id of pool) assert.ok(PROFESSIONS[id] && !PROFESSIONS[id].pet, style);
  for (const id of PROFESSION_IDS) assert.equal(typeof DECIDE[PROFESSIONS[id].role], 'function', `role AI for ${id}`); // bot-roles.js (N.1d)
});

test('the shipped systems list includes professions after the actions system', () => {
  assert.ok(SYSTEMS.includes(professions));
  assert.ok(SYSTEMS.indexOf(professions) > SYSTEMS.indexOf(actions));
});

test('join: a valid profession is kept, unknown or missing falls back to the default, and the roster shows it', () => {
  for (const id of PROFESSION_IDS) assert.equal(setup({ profession: id }).p.prof, id);
  for (const bad of [undefined, null, 'wizard', 42, '__proto__', 'toString']) assert.equal(setup({ profession: bad }).p.prof, DEFAULT_PROFESSION, String(bad));
  const { m, got, p } = setup({ profession: 'herald' });
  const welcome = got.find((x) => x.t === 'welcome');
  assert.equal(welcome.players.find((e) => e.id === p.id).prof, 'herald');
  assert.ok(welcome.players.every((e) => PROFESSIONS[e.prof] && !PROFESSIONS[e.prof].pet), 'bots too');
  const seen = [];
  const c2 = m.addClient((msg) => seen.push(msg));
  m.message(c2, { t: 'join', name: 'Second', race: 'terran', team: 1, profession: 'aegis' });
  assert.equal(seen.find((x) => x.t === 'welcome').players.find((e) => e.id === c2.player.id).prof, 'aegis');
  assert.equal(got.find((x) => x.t === 'pj' && x.p.id === c2.player.id).p.prof, 'aegis');
});

test('locked: death and respawn keep the profession, and no message changes it', () => {
  const { m, p, c, enemy } = setup({ profession: 'lifewright' });
  m.message(c, { t: 'profession', id: 'aegis', profession: 'aegis' });
  m.kill(p, enemy, 'pistol');
  assert.equal(p.alive, false);
  assert.equal(p.prof, 'lifewright');
  m.message(c, { t: 'deploy' });
  tick(m, 20 * 12);
  assert.equal(p.alive, true);
  assert.equal(p.prof, 'lifewright');
  assert.equal(m.professions.of(p), 'lifewright');
});

test('bots get a profession from their style (a healer per squad; no pet one without the pets system), and each team gets a spread', () => {
  const m = new Match({ seed: 7, soldiers: 12, systems: [actions, professions] });
  for (const t of [0, 1]) {
    const bots = [...m.players.values()].filter((q) => q.bot && q.team === t);
    assert.equal(bots.length, 12);
    for (const b of bots) assert.ok(BOT_PROFESSIONS[b.bot.style].includes(b.prof) || b.prof === 'lifewright', `${b.bot.style} -> ${b.prof}`);
    assert.ok(bots.filter((b) => b.prof === 'lifewright').length >= Math.floor(12 / BOT_COMPOSITION.healerEvery));
    const counts = m.professions.counts(t);
    assert.ok(Object.keys(counts).length >= 3, JSON.stringify(counts));
  }
  // Deterministic: the same seed gives the same professions.
  const m2 = new Match({ seed: 7, soldiers: 12, systems: [actions, professions] });
  assert.deepEqual([...m.players.values()].map((q) => q.prof), [...m2.players.values()].map((q) => q.prof));
  assert.equal(pickBotProfession('medic', { lifewright: 3 }, 5), 'herald', 'the one the team has fewest of');
});

test('stats: a profession adds its passives; the tank is tougher, the healer heals more', () => {
  const base = setup({ profession: DEFAULT_PROFESSION });
  const aegis = setup({ profession: 'aegis' }), life = setup({ profession: 'lifewright' });
  const s = aegis.m.statsOf(aegis.p);
  assert.equal(s.maxHp, PROFESSIONS.aegis.stats.maxHp);
  assert.ok(s.dmgTaken < 1 && s.def > base.m.statsOf(base.p).def);
  assert.equal(aegis.p.maxHp, base.p.maxHp + PROFESSIONS.aegis.stats.maxHp);
  assert.equal(base.m.statsOf(base.p).maxHp, 0, 'the default profession has no passives');
  assert.equal(life.m.statsOf(life.p).heal, PROFESSIONS.lifewright.stats.heal);
  const hp = aegis.p.hp = aegis.p.maxHp = 1000; aegis.p.spawnedAt = -99;
  aegis.m.damagePlayer(aegis.p, 100, aegis.enemy, 'pistol');
  assert.ok(Math.abs(hp - aegis.p.hp - 100 * PROFESSIONS.aegis.stats.dmgTaken) < 1e-6);
});

test('attack: the tank hits harder up close, the ranged specialist is more accurate far away', () => {
  const { m, p, enemy } = setup({ profession: 'aegis' });
  const info = { weapon: 'carbine', source: 'auto', dmg: [10, 10], dmgMul: 1, arMul: 1, critAdd: 0, noMiss: false };
  const sys = m.systems.find((s) => s.id === 'professions');
  place(m, enemy, 5, 0);
  const near = sys.modifyAttack(info, p, `p${enemy.id}`);
  assert.equal(near.dmgMul, PROFESSIONS.aegis.attack.close.dmgMul);
  assert.equal(near.arMul, PROFESSIONS.aegis.attack.close.arMul);
  place(m, enemy, 40, 0);
  assert.equal(sys.modifyAttack(info, p, `p${enemy.id}`).dmgMul, 1, 'no bonus at range');
  const d = setup({ profession: 'deadeye' });
  const dsys = d.m.systems.find((s) => s.id === 'professions');
  place(d.m, d.enemy, 5, 0);
  const ranged = PROFESSIONS.deadeye.attack.ranged.arMul; // N.2a: the carbine is a ranged weapon, so the weapon-kind bonus applies at any distance
  assert.equal(dsys.modifyAttack(info, d.p, `p${d.enemy.id}`).arMul, ranged);
  place(d.m, d.enemy, 50, 0);
  assert.ok(Math.abs(dsys.modifyAttack(info, d.p, `p${d.enemy.id}`).arMul - ranged * PROFESSIONS.deadeye.attack.far.arMul) < 1e-9);
  assert.equal(d.m.statsOf(d.p).ar, PROFESSIONS.deadeye.stats.ar);
});

test('actions: a soldier is offered exactly its own profession\'s actions, with records', () => {
  for (const id of PROFESSION_IDS) {
    const { m, p } = setup({ profession: id });
    const avail = m.actions.available(p).filter((a) => a.startsWith('prof.'));
    assert.deepEqual(avail.sort(), [...PROFESSIONS[id].actions].sort(), id);
    for (const a of avail) assert.ok(m.actions.get(a), a);
  }
  const { m, p } = setup({ profession: 'aegis' });
  assert.equal(m.actions.use(p, 'prof.lifewright.mend', `p${p.id}`), 'unavailable');
});

test('taunt (Provoke): aliens and enemy bots in reach go for the tank for the duration, not the far or friendly', () => {
  const { m, p, enemy, friend } = setup({ profession: 'aegis', extra: [aliensSystem] });
  const alien = m.aliens.spawn('skitter', 10, 0), farAlien = m.aliens.spawn('skitter', 200, 0);
  place(m, enemy, -12, 0); enemy.bot = stubBot();
  friend.bot = stubBot(); place(m, friend, 5, 5);
  assert.equal(use(m, p, 'prof.aegis.provoke'), null);
  assert.equal(alien.ai.tp, p);
  assert.notEqual(farAlien.ai.tp, p);
  assert.equal(enemy.bot.target, p.id);
  assert.equal(friend.bot.target, null);
  assert.ok(m.professions.taunted(p));
  alien.ai.tp = null; enemy.bot.target = null;
  sysTick(m, 6);
  assert.equal(alien.ai.tp, p, 're-aimed while it lasts');
  secs(m, PROF_FX.provoke.duration);
  alien.ai.tp = null; enemy.bot.target = null;
  sysTick(m, 6);
  assert.equal(enemy.bot.target, null);
  assert.equal(m.professions.taunted(p), false);
});

test('iron stance: less damage taken and slower for its duration, cooldown after, cleared on death', () => {
  const { m, p, enemy } = setup({ profession: 'aegis' });
  const before = { ...m.statsOf(p) };
  assert.equal(use(m, p, 'prof.aegis.stance'), null);
  const E = EFFECTS.stance.stats;
  assert.ok(Math.abs(m.statsOf(p).dmgTaken - before.dmgTaken * E.dmgTaken) < 1e-9);
  assert.ok(Math.abs(m.statsOf(p).speed - before.speed * E.speed) < 1e-9);
  assert.ok(m.professions.has(p, 'stance'));
  secs(m, EFFECTS.stance.duration);
  assert.ok(Math.abs(m.statsOf(p).dmgTaken - before.dmgTaken) < 1e-9);
  assert.equal(m.actions.use(p, 'prof.aegis.stance'), 'cooldown');
  use(m, p, 'prof.aegis.stance');
  assert.ok(m.professions.has(p, 'stance'));
  m.kill(p, enemy, 'pistol');
  assert.deepEqual(m.professions.effects(p), []);
  m.spawn(p);
  assert.ok(Math.abs(m.statsOf(p).dmgTaken - before.dmgTaken) < 1e-9, 'a fresh body');
});

test('second wind: heals a share of max hp, refuses at full health', () => {
  const { m, p } = setup({ profession: 'aegis' });
  assert.equal(use(m, p, 'prof.aegis.secondwind'), 'need_heal');
  p.hp = 10;
  assert.equal(use(m, p, 'prof.aegis.secondwind'), null);
  assert.ok(Math.abs(p.hp - (10 + p.maxHp * PROF_FX.secondWind.frac)) < 1e-6);
});

test('mend: heals an ally in range after a short cast; out of range, wrong target and full health are errors', () => {
  const { m, p, friend, enemy } = setup({ profession: 'lifewright' });
  place(m, friend, 8, 0);
  friend.hp = 20;
  const fid = `p${friend.id}`;
  assert.equal(use(m, p, 'prof.lifewright.mend', fid), null);
  assert.ok(m.actions.casting(p), 'it is a cast');
  assert.equal(friend.hp, 20);
  secs(m, ACTION_BY_ID['prof.lifewright.mend'].cast);
  const got = friend.hp - 20, F = PROF_FX.mend, h = m.statsOf(p).heal;
  assert.ok(got >= F.heal[0] * h - 1e-6 && got <= F.heal[1] * h + 1e-6, String(got));
  friend.hp = friend.maxHp;
  assert.equal(use(m, p, 'prof.lifewright.mend', fid), null);
  secs(m, 2);
  assert.equal(m.actions.casting(p), null);
  assert.equal(friend.hp, friend.maxHp);
  place(m, friend, 80, 0); friend.hp = 10;
  assert.equal(use(m, p, 'prof.lifewright.mend', fid), 'range');
  assert.equal(use(m, p, 'prof.lifewright.mend', `p${enemy.id}`), 'bad_target');
  p.hp = 10; // with no target it heals itself
  m.combat.setTarget(p, null);
  assert.equal(use(m, p, 'prof.lifewright.mend'), null);
  secs(m, 2);
  assert.ok(p.hp > 40);
});

test('renewal: heals an ally over time, then ends; not stacked', () => {
  const { m, p, friend } = setup({ profession: 'lifewright' });
  place(m, friend, 6, 0);
  friend.maxHp = 1000; friend.hp = 10;
  const fid = `p${friend.id}`;
  assert.equal(use(m, p, 'prof.lifewright.renewal', fid), null);
  assert.ok(m.professions.has(friend, 'renewal'));
  assert.equal(use(m, p, 'prof.lifewright.renewal', fid), 'need_heal', 'already on it');
  secs(m, EFFECTS.renewal.duration + 1);
  const ticks = Math.floor(EFFECTS.renewal.duration / EFFECTS.renewal.hot.every);
  const total = ticks * EFFECTS.renewal.hot.heal * m.statsOf(p).heal;
  assert.ok(Math.abs(friend.hp - (10 + total)) < EFFECTS.renewal.hot.heal * 1.5, `${friend.hp} vs ${10 + total}`);
  assert.equal(m.professions.has(friend, 'renewal'), false);
  const hp = friend.hp;
  secs(m, 5);
  assert.equal(friend.hp, hp, 'no more healing after it ends');
});

test('resurrect: the nearest dead ally returns at the healer after a long cast; none in reach is an error; long cooldown', () => {
  const { m, p, friend, enemy } = setup({ profession: 'lifewright' });
  assert.equal(use(m, p, 'prof.lifewright.resurrect'), null);
  secs(m, ACTION_BY_ID['prof.lifewright.resurrect'].cast);
  assert.equal(m.actions.casting(p), null, 'no one was dead: the cast ends with an error, nothing else');
  place(m, friend, 100, 0);
  m.kill(friend, enemy, 'pistol');
  assert.equal(friend.alive, false);
  use(m, p, 'prof.lifewright.resurrect');
  secs(m, 6);
  assert.equal(friend.alive, false, 'too far');
  place(m, friend, 7, 0);
  friend.credits = 500;
  assert.equal(use(m, p, 'prof.lifewright.resurrect'), null);
  secs(m, 3);
  assert.equal(friend.alive, false, 'not until the cast completes');
  secs(m, 3);
  assert.equal(friend.alive, true);
  assert.ok(Math.hypot(friend.pos.x - p.pos.x, friend.pos.z - p.pos.z) < 3);
  assert.ok(Math.abs(friend.hp - friend.maxHp * PROF_FX.resurrect.hpFrac) < 1e-6);
  assert.equal(m.actions.use(p, 'prof.lifewright.resurrect'), 'cooldown');
  assert.ok(ACTION_BY_ID['prof.lifewright.resurrect'].cooldown >= 120);
});

test('resurrect: moving breaks the cast and costs nothing', () => {
  const { m, p, friend, enemy } = setup({ profession: 'lifewright' });
  place(m, friend, 100, 0); m.kill(friend, enemy, 'pistol'); place(m, friend, 7, 0);
  assert.equal(use(m, p, 'prof.lifewright.resurrect'), null);
  secs(m, 1);
  place(m, p, 9, 9);
  secs(m, 1);
  assert.equal(m.actions.casting(p), null);
  secs(m, 6);
  assert.equal(friend.alive, false);
  assert.equal(m.actions.readyAt(p, 'prof.lifewright.resurrect') <= m.time, true);
});

test('chant and fleetfoot: allies in reach (and the caster) get the buff for its duration; the far and enemies do not', () => {
  const { m, p, friend, enemy, others } = setup({ profession: 'herald' });
  place(m, friend, 10, 0); place(m, enemy, 5, 0);
  const far = others.find((q) => q.team === 0 && q !== friend);
  if (far) place(m, far, 150, 0);
  const b = { ...m.statsOf(friend) };
  assert.equal(use(m, p, 'prof.herald.chant'), null);
  for (const q of [p, friend]) assert.ok(m.professions.has(q, 'chant'));
  assert.ok(Math.abs(m.statsOf(friend).dmgPlayers - b.dmgPlayers * EFFECTS.chant.stats.dmgPlayers) < 1e-9);
  assert.equal(m.professions.has(enemy, 'chant'), false);
  if (far) assert.equal(m.professions.has(far, 'chant'), false);
  assert.equal(use(m, p, 'prof.herald.fleet'), null);
  assert.ok(Math.abs(m.statsOf(friend).speed - b.speed * EFFECTS.fleet.stats.speed) < 1e-9);
  secs(m, EFFECTS.chant.duration);
  assert.ok(Math.abs(m.statsOf(friend).dmgPlayers - b.dmgPlayers) < 1e-9);
  assert.equal(m.statsOf(friend).speed, b.speed);
});

test('expose weakness: the enemy takes more damage and has less defence until it ends; only enemy soldiers', () => {
  const { m, p, friend, enemy } = setup({ profession: 'herald' });
  place(m, enemy, 20, 0);
  const b = { ...m.statsOf(enemy) };
  assert.equal(use(m, p, 'prof.herald.expose', `p${friend.id}`), 'bad_target', 'a friend');
  assert.equal(use(m, p, 'prof.herald.expose', `p${enemy.id}`), null);
  assert.ok(Math.abs(m.statsOf(enemy).dmgTaken - b.dmgTaken * EFFECTS.exposed.stats.dmgTaken) < 1e-9);
  assert.equal(m.statsOf(enemy).def, b.def + EFFECTS.exposed.stats.def);
  enemy.hp = enemy.maxHp = 1000; enemy.spawnedAt = -99;
  m.damagePlayer(enemy, 100, p, 'pistol');
  assert.ok(Math.abs(1000 - enemy.hp - 100 * m.statsOf(enemy).dmgTaken) < 1e-6);
  secs(m, EFFECTS.exposed.duration);
  assert.ok(Math.abs(m.statsOf(enemy).dmgTaken - b.dmgTaken) < 1e-9);
  place(m, enemy, 90, 0);
  assert.equal(use(m, p, 'prof.herald.expose', `p${enemy.id}`), 'range');
});

test('frenzy and steady aim: self buffs with a duration and a cooldown', () => {
  const r = setup({ profession: 'ravager' });
  const b = { ...r.m.statsOf(r.p) };
  assert.equal(use(r.m, r.p, 'prof.ravager.frenzy'), null);
  assert.ok(Math.abs(r.m.statsOf(r.p).fireRate - b.fireRate * EFFECTS.frenzy.stats.fireRate) < 1e-9);
  secs(r.m, ACTION_CONFIG.gcd + 0.2);
  assert.equal(r.m.actions.use(r.p, 'prof.ravager.frenzy'), 'cooldown');
  secs(r.m, EFFECTS.frenzy.duration);
  assert.equal(r.m.statsOf(r.p).fireRate, b.fireRate);
  const d = setup({ profession: 'deadeye' });
  const c = { ...d.m.statsOf(d.p) };
  assert.equal(use(d.m, d.p, 'prof.deadeye.steady'), null);
  assert.ok(Math.abs(d.m.statsOf(d.p).ar - c.ar * EFFECTS.steady.stats.ar) < 1e-9);
  secs(d.m, EFFECTS.steady.duration);
  assert.ok(Math.abs(d.m.statsOf(d.p).ar - c.ar) < 1e-9);
});

test('rend: burst damage to an enemy in range, more under low health; needs a target in reach', () => {
  const { m, p, enemy, friend } = setup({ profession: 'ravager' });
  place(m, enemy, 15, 0);
  const eid = `p${enemy.id}`;
  p.arsenal.cur = 'carbine';
  const opts = [];
  const orig = m.combat.resolveAttack;
  m.combat.resolveAttack = (a, id, o) => { opts.push(o); return orig(a, id, o); };
  enemy.hp = enemy.maxHp = 1000; enemy.spawnedAt = -99;
  assert.equal(use(m, p, 'prof.ravager.execute', eid), null);
  assert.equal(opts.at(-1).source, 'prof.ravager.execute');
  assert.equal(opts.at(-1).dmgMul, PROF_FX.execute.dmgMul);
  enemy.hp = 200;
  assert.equal(use(m, p, 'prof.ravager.execute', eid), null);
  assert.ok(Math.abs(opts.at(-1).dmgMul - PROF_FX.execute.dmgMul * PROF_FX.execute.lowMul) < 1e-9);
  assert.equal(use(m, p, 'prof.ravager.execute', `p${friend.id}`), 'bad_target');
  m.combat.setTarget(p, null);
  assert.equal(use(m, p, 'prof.ravager.execute'), 'no_target');
  place(m, enemy, 70, 0);
  assert.equal(use(m, p, 'prof.ravager.execute', eid), 'range');
});

test('pinpoint: a cast, then a shot that cannot miss; moving breaks it', () => {
  const { m, p, enemy } = setup({ profession: 'deadeye' });
  place(m, enemy, 40, 0);
  p.arsenal.cur = 'carbine';
  enemy.hp = enemy.maxHp = 1000; enemy.spawnedAt = -99;
  const opts = [];
  const orig = m.combat.resolveAttack;
  m.combat.resolveAttack = (a, id, o) => { opts.push(o); return orig(a, id, o); };
  assert.equal(use(m, p, 'prof.deadeye.pinpoint', `p${enemy.id}`), null);
  assert.ok(m.actions.casting(p));
  secs(m, 0.5);
  place(m, p, 5, 5); // moves: broken
  secs(m, 1.5);
  assert.equal(opts.length, 0);
  place(m, enemy, 45, 5);
  assert.equal(use(m, p, 'prof.deadeye.pinpoint', `p${enemy.id}`), null);
  secs(m, 1.4);
  assert.equal(opts.length, 1);
  assert.equal(opts[0].noMiss, true);
  assert.ok(enemy.hp < 1000);
});

test('pet professions without the pets system: every action is available but fails with the stub text; nothing is spent', () => {
  for (const id of ['beastcaller', 'dronewright']) {
    const { m, p } = setup({ profession: id });
    for (const a of PROFESSIONS[id].actions) {
      assert.equal(m.actions.available(p).includes(a), true, a);
      m.actions.reset(p);
      const r = m.actions.use(p, a);
      // The summon actions cast first (N.1b), so their failure shows when the cast ends.
      assert.equal(r === null ? 'cast' : r, r === null ? 'cast' : PET_STUB_ERROR, a);
      secs(m, 3);
      assert.equal(m.actions.casting(p), null, 'no cast was started');
      assert.equal(m.actions.readyAt(p, a) <= m.time, true, 'no cooldown for a stub');
      assert.equal(m.professions.used[a], undefined);
    }
    assert.equal(m.professions.used[PROFESSIONS[id].actions[0]], undefined);
  }
});

test('pet stub error reaches the client as an err message', () => {
  const { m, p, c, got } = setup({ profession: 'beastcaller' });
  m.actions.reset(p);
  got.length = 0;
  m.message(c, { t: 'action', id: 'prof.beastcaller.command' });
  assert.ok(got.some((x) => x.t === 'err' && x.m === PET_STUB_ERROR), JSON.stringify(got.slice(0, 3)));
});

test('bots use their profession actions in a real AI-only match', () => {
  const m = new Match({ seed: 11, soldiers: 8, systems: SYSTEMS });
  const kindsOf = (u) => new Set(Object.keys(u).map((k) => k.split('.')[1]));
  const total = (u) => Object.values(u).reduce((a, b) => a + b, 0);
  runUntil(m, 150, (x) => total(x.professions.used) > 10 && kindsOf(x.professions.used).size >= 3); // T.2: until the two facts below hold
  const used = m.professions.used;
  const kinds = kindsOf(used);
  assert.ok(Object.values(used).reduce((a, b) => a + b, 0) > 10, JSON.stringify(used));
  assert.ok(kinds.size >= 3, [...kinds].join());
  for (const t of [0, 1]) {
    const bots = [...m.players.values()].filter((q) => q.bot && q.team === t);
    assert.ok(bots.every((q) => PROFESSIONS[q.prof]));
    assert.ok(bots.filter((q) => PROFESSIONS[q.prof].pet).length <= BOT_COMPOSITION.pets, 'a few pet bots at most (N.1d)');
  }
});
