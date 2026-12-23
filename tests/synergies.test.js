// Race x profession synergies (shared/game/synergies-data.js, synergies.js, DESIGN §17.8): the table, the pure rules and
// how the professions and pets systems apply them.

import test from 'node:test';
import { GATHER_ID } from '../shared/game/economy-data.js';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { COMBAT } from '../shared/game/combat-data.js';
import actions from '../shared/game/systems/actions.js';
import professions from '../shared/game/systems/professions.js';
import pets from '../shared/game/systems/pets.js';
import { RACE_IDS } from '../shared/races.js';
import { PROFESSION_IDS, PROFESSIONS, PROF_FX, EFFECTS, ACTION_BY_ID } from '../shared/game/professions-data.js';
import { PETS } from '../shared/game/pets-data.js';
import { SYNERGIES, SYNERGY_TIERS } from '../shared/game/synergies-data.js';
import * as syn from '../shared/game/synergies.js';
import { RECALL } from '../shared/game/recall-data.js';
import { baseStats } from '../shared/game/stats.js';

const pairs = RACE_IDS.flatMap((r) => PROFESSION_IDS.map((p) => [r, p]));
const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };
const sysTick = (m, n) => { for (let i = 0; i < n; i++) { m.time += 0.05; m.hook('tick', 0.05); } };
const secs = (m, s) => sysTick(m, Math.ceil(s * 20) + 1);
const place = (m, q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; };

function setup(race, profession, seed = 9) {
  const m = new Match({ seed, soldiers: 3, systems: [actions, professions, pets] });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race, team: 0, role: 'soldier', profession });
  const p = c.player;
  tick(m, MATCH.firstSpawnTime * 20 + 60);
  const others = [...m.players.values()].filter((q) => q !== p && q.role === 'soldier');
  for (const q of others) q.bot = null;
  place(m, p, 0, 0);
  const friend = others.find((q) => q.team === 0);
  p.spawnedAt = -99;
  return { m, p, friend };
}

// ------------------------------------------------------------------ the table

test('table: all 28 race x profession pairs exist with the documented shape', () => {
  assert.equal(pairs.length, 28);
  assert.equal(Object.keys(SYNERGIES).length, 28);
  for (const [r, pr] of pairs) {
    const e = syn.synergyFor(r, pr);
    assert.ok(e, `${r}.${pr}`);
    assert.ok(SYNERGY_TIERS.includes(e.tier), `${r}.${pr} tier`);
    assert.ok(e.name && e.text && e.stats && (e.tweaks || e.tricks), `${r}.${pr} fields`);
    assert.equal(syn.describeSynergy(r, pr).key, `${r}.${pr}`);
  }
  assert.equal(syn.synergyFor('terran', 'nope'), null);
  assert.equal(Object.keys(syn.listSynergies()).length, 28);
});

test('Terran: exactly 7 neutral entries, equal within 5%, no trick and no cost', () => {
  const terran = pairs.filter(([r]) => r === 'terran').map(([r, p]) => SYNERGIES[`${r}.${p}`]);
  assert.equal(terran.length, 7);
  assert.equal(Object.values(SYNERGIES).filter((e) => e.tier === 'neutral').length, 7);
  const bonus = terran.map((e) => e.bonus);
  assert.ok(Math.max(...bonus) - Math.min(...bonus) <= 0.05);
  for (const e of terran) {
    assert.equal(e.tier, 'neutral');
    assert.ok(Math.abs(e.bonus - 0.03) < 1e-9);
    assert.equal(e.trick, undefined); assert.equal(e.cost, undefined); assert.ok(!e.mismatch);
    assert.equal(e.tweaks.cooldownMul, 0.95);
  }
});

test('core pairs are the six owner-chosen fits, about +10%', () => {
  const core = Object.entries(SYNERGIES).filter(([, e]) => e.tier === 'core').map(([k]) => k).sort();
  assert.deepEqual(core, ['graven.aegis', 'kestrel.deadeye', 'kestrel.ravager', 'lumen.beastcaller', 'lumen.dronewright', 'lumen.lifewright']);
  for (const k of core) { assert.ok(Math.abs(SYNERGIES[k].bonus - 0.1) <= 0.02, k); assert.equal(SYNERGIES[k].trick, undefined, k); }
});

test('niche pairs: exactly one named trick, at most one cost', () => {
  const niche = Object.entries(SYNERGIES).filter(([, e]) => e.tier === 'niche');
  assert.equal(niche.length, 15);
  for (const [k, e] of niche) {
    assert.equal(typeof e.trick, 'string', k);
    assert.ok(e.trick.length > 0, k);
    assert.ok(e.cost === undefined || (typeof e.cost === 'string' && e.cost.length > 0), k);
    assert.ok(Object.keys(e.tweaks).length + Object.keys(e.stats).length > 0, k);
  }
});

test('tricks.recallInCombat: exactly one pair (Lumen Herald) carries it, and the Recall Beacon reads it from the table', () => {
  const carriers = Object.entries(SYNERGIES).filter(([, e]) => e.tricks?.recallInCombat).map(([k]) => k);
  assert.deepEqual(carriers, ['lumen.herald']);
  const t = SYNERGIES['lumen.herald'].tricks.recallInCombat;
  assert.ok(t.channel > RECALL.channel && t.damageBelow > 0);
  assert.deepEqual(RECALL.combatPairs, carriers);
  assert.deepEqual(RECALL.pairTricks['lumen.herald'], t);
  assert.match(SYNERGIES['lumen.herald'].text, new RegExp(`${t.channel} s`), 'the picker text names the channel');
  const known = new Set(['recallInCombat', 'followFocus']); // N.10d: followFocus (tests/focus-mark.test.js)
  for (const [k, e] of Object.entries(SYNERGIES)) for (const id of Object.keys(e.tricks ?? {})) assert.ok(known.has(id), `${k}: unknown trick ${id}`);
});

test('mismatches: the flagged pairs carry a warning in numbers, others do not', () => {
  const flagged = Object.entries(SYNERGIES).filter(([, e]) => e.mismatch).map(([k]) => k).sort();
  assert.deepEqual(flagged, ['kestrel.aegis']); // N.8c: Graven Deadeye and Dronewright unflagged (they measure above Terran, tools/pair-balance.mjs)
  for (const [k, e] of Object.entries(SYNERGIES)) {
    if (e.mismatch) assert.ok(/\d/.test(e.warn ?? ''), `${k} warn has numbers`);
    else assert.equal(e.warn, undefined, k);
  }
});

test('action overrides name real profession actions', () => {
  // item.gather (the N.6d Terran gathering perk) is the gathering system's action record (economy-data.js), not in actions-data.js.
  for (const [k, e] of Object.entries(SYNERGIES)) for (const id of Object.keys(e.tweaks?.action ?? {})) assert.ok(ACTION_BY_ID[id] || id === GATHER_ID, `${k} ${id}`);
});

// ------------------------------------------------------------------ pure rules

test('pure rules: stats, cooldowns, action values, Rage and Entrenched', () => {
  const as = (race, prof) => ({ race, prof });
  // stats
  assert.equal(syn.applyStats(baseStats(), as('graven', 'aegis')).def, 2.5);
  assert.equal(syn.applyStats(baseStats(), as('kestrel', 'aegis')).maxHp, -20);
  assert.ok(Math.abs(syn.applyStats(baseStats(), as('kestrel', 'deadeye')).crit - SYNERGIES['kestrel.deadeye'].stats.crit) < 1e-9);
  const s = baseStats(); assert.equal(syn.applyStats(s, as('terran', 'aegis')), s, 'no stats: untouched');
  // cooldowns: Terran -5% on profession actions only
  assert.ok(Math.abs(syn.cooldownFor(40, as('terran', 'aegis'), 'prof.aegis.stance') - 38) < 1e-9);
  assert.equal(syn.cooldownFor(10, as('terran', 'aegis'), 'surge'), 10);
  // Overclock: only at 90% hp or more
  assert.equal(syn.cooldownFor(10, as('lumen', 'ravager'), 'prof.ravager.frenzy', 1), 8);
  assert.equal(syn.cooldownFor(10, as('lumen', 'ravager'), 'prof.ravager.frenzy', 0.5), 10);
  // Quickhands as written
  const kl = as('kestrel', 'lifewright');
  assert.equal(syn.actionValue(kl, 'prof.lifewright.mend', 'cast', 1.2), 0.7);
  assert.equal(syn.cooldownFor(20, kl, 'prof.lifewright.mend'), 14);
  assert.equal(syn.actionValue(kl, 'prof.lifewright.mend', 'castBreak', 'move'), null);
  assert.equal(syn.fx(kl, 'renewalEvery', 1.5), 1.1);
  assert.equal(syn.fx(kl, 'mendHeal'), 0.8);
  assert.equal(syn.fx(kl, 'renewalHeal'), 0.8);
  assert.equal(syn.actionValue(as('terran', 'lifewright'), 'prof.lifewright.mend', 'cast', 1.2), 1.2);
  // Rage and Entrenched
  assert.equal(syn.rageMul(as('graven', 'ravager'), 1), 1);
  assert.ok(Math.abs(syn.rageMul(as('graven', 'ravager'), 0) - (1 + SYNERGIES['graven.ravager'].tweaks.rage.max)) < 1e-9);
  assert.equal(syn.rageMul(as('terran', 'ravager'), 0), 1);
  assert.equal(syn.entrenchMul(as('graven', 'deadeye'), 0, false), 1);
  const E = SYNERGIES['graven.deadeye'].tweaks.entrench;
  assert.ok(Math.abs(syn.entrenchMul(as('graven', 'deadeye'), 1, false) - (1 + E.perSec)) < 1e-9);
  assert.ok(Math.abs(syn.entrenchMul(as('graven', 'deadeye'), 99, false) - (1 + E.max)) < 1e-9);
  assert.equal(syn.entrenchMul(as('graven', 'deadeye'), 99, true), E.moving);
  // pets
  assert.equal(syn.petMods(as('lumen', 'dronewright')).repairMul, 1.5);
  assert.equal(syn.petMods(as('terran', 'beastcaller')).hpMul, 1);
});

test('every pair loops through the pure rules without error', () => {
  for (const [r, pr] of pairs) {
    const p = { race: r, prof: pr };
    const st = syn.applyStats(baseStats(), p);
    for (const k of Object.keys(st)) assert.ok(Number.isFinite(st[k]), `${r}.${pr} ${k}`);
    for (const rec of Object.values(ACTION_BY_ID)) assert.ok(syn.cooldownFor(rec.cooldown, p, rec.id, 1) > 0);
  }
});

// ------------------------------------------------------------------ the systems

test('playerStats: a pairing changes the soldier stats as written', () => {
  const g = setup('graven', 'aegis').p, t = setup('terran', 'aegis').p;
  assert.equal(g.stats.def, t.stats.def + 2.5);
  assert.equal(g.stats.def + COMBAT.raceDef.graven, t.stats.def, 'the size penalty is waived');
  const k = setup('kestrel', 'aegis').p;
  assert.equal(k.stats.maxHp, PROFESSIONS.aegis.stats.maxHp - 20);
  assert.ok(Math.abs(setup('kestrel', 'deadeye').p.stats.crit - (PROFESSIONS.deadeye.stats.crit + SYNERGIES['kestrel.deadeye'].stats.crit)) < 1e-9);
});

test('Iron Stance: Kestrel Aegis keeps its speed, Lumen Aegis doubles regen, Terran and Graven are slowed', () => {
  const run = (race) => { const { m, p } = setup(race, 'aegis'); const before = { ...p.stats }; m.professions.apply(p, 'stance', p); return { before, after: p.stats }; };
  const t = run('terran'), g = run('graven'), k = run('kestrel'), l = run('lumen');
  assert.ok(Math.abs(t.after.speed / t.before.speed - 0.85) < 1e-6);
  assert.ok(Math.abs(g.after.speed / g.before.speed - 0.85) < 1e-6);
  assert.ok(Math.abs(k.after.speed / k.before.speed - 1) < 1e-3);
  assert.ok(Math.abs(l.after.regen / l.before.regen - 2) < 1e-6);
  assert.ok(Math.abs(t.after.dmgTaken / t.before.dmgTaken - 0.65) < 1e-6, 'the damage cut stays');
});

test('Frenzy: Kestrel Ravager +20% speed, Graven Ravager takes 21% more and gains Rage', () => {
  const run = (race) => { const { m, p } = setup(race, 'ravager'); const b = { ...p.stats }; m.professions.apply(p, 'frenzy', p); return { m, p, b, a: p.stats }; };
  const t = run('terran'), k = run('kestrel'), g = run('graven');
  assert.ok(Math.abs(t.a.speed / t.b.speed - 1.1) < 1e-6);
  assert.ok(Math.abs(k.a.speed / k.b.speed - 1.2) < 1e-3);
  assert.ok(Math.abs(g.a.dmgTaken / g.b.dmgTaken - 1.21) < 1e-6);
  const info = { weapon: 'carbine', dmgMul: 1, arMul: 1 };
  g.p.hp = g.p.maxHp / 2;
  assert.ok(Math.abs(g.m.reduce('modifyAttack', info, g.p, 'p1').dmgMul - (1 + SYNERGIES['graven.ravager'].tweaks.rage.max / 2)) < 1e-6, 'half hp: half the Rage');
  g.p.hp = g.p.maxHp;
  assert.equal(g.m.reduce('modifyAttack', info, g.p, 'p1').dmgMul, 1);
  t.p.hp = 1;
  assert.equal(t.m.reduce('modifyAttack', info, t.p, 'p1').dmgMul, 1, 'no rage for others');
});

test('Lumen Lifewright: Mending Touch heals exactly the old 1.5x', () => {
  const heal = (race) => {
    const { m, p, friend } = setup(race, 'lifewright');
    place(m, friend, 6, 0); friend.hp = 5;
    assert.equal(m.actions.use(p, 'prof.lifewright.mend', `p${friend.id}`), null);
    secs(m, ACTION_BY_ID['prof.lifewright.mend'].cast);
    return { got: friend.hp - 5, h: m.statsOf(p).heal };
  };
  const l = heal('lumen'), [lo, hi] = PROF_FX.mend.heal;
  assert.ok(l.got >= lo * 1.5 * l.h - 1e-6 && l.got <= hi * 1.5 * l.h + 1e-6, String(l.got));
  const t = heal('terran');
  assert.ok(t.got >= lo * t.h - 1e-6 && t.got <= hi * t.h + 1e-6, String(t.got));
  assert.equal(PROF_FX.mend.boost, undefined, 'the old special case is gone');
});

test('Kestrel Lifewright (Quickhands): 0.7 s cast, 14 s cooldown, heals 20% less, casts while moving', () => {
  const { m, p, friend } = setup('kestrel', 'lifewright');
  place(m, friend, 6, 0); friend.hp = 5;
  assert.equal(m.actions.use(p, 'prof.lifewright.mend', `p${friend.id}`), null);
  const until = m.actions.casting(p).until;
  assert.ok(Math.abs(until - m.time - 0.7) < 0.06, `cast ${until - m.time}`);
  p.pos.x += 3; // walking does not break it
  secs(m, 0.7);
  assert.equal(m.actions.casting(p), null);
  const got = friend.hp - 5, [lo, hi] = PROF_FX.mend.heal, h = m.statsOf(p).heal;
  assert.ok(got >= lo * 0.8 * h - 1e-6 && got <= hi * 0.8 * h + 1e-6, String(got));
  const left = m.actions.readyAt(p, 'prof.lifewright.mend') - m.time;
  assert.ok(Math.abs(left - 14) < 0.1, `cooldown ${left}`);
  // Renewal: ticks every 1.1 s for 80% of 4 hp
  friend.hp = 5;
  const f0 = friend.hp;
  m.professions.apply(friend, 'renewal', p);
  secs(m, 1.2);
  assert.ok(Math.abs(friend.hp - f0 - 4 * 0.8 * m.statsOf(p).heal) < 1e-6, `${friend.hp - f0}`);
});

test('Terran: profession cooldowns 5% shorter; Graven Lifewright and Herald costs apply', () => {
  const cd = (race, prof, id) => { const { m, p } = setup(race, prof); p.hp = p.maxHp; m.actions.use(p, id); return m.actions.readyAt(p, id) - m.time; };
  assert.ok(Math.abs(cd('terran', 'aegis', 'prof.aegis.stance') - 38) < 0.1);
  assert.ok(Math.abs(cd('graven', 'herald', 'prof.herald.chant') - 50) < 0.1);
  assert.ok(Math.abs(cd('lumen', 'ravager', 'prof.ravager.frenzy') - 35 * 0.8) < 0.1, 'Overclock at full hp');
  assert.ok(Math.abs(cd('lumen', 'aegis', 'prof.aegis.stance') - 40) < 0.1, 'Lumen Aegis has no cooldown change');
});

test('Herald effects: Great Banner radius, Long Chant duration, Pathfinder radius and duration', () => {
  const chantAt = (race, d) => { const { m, p, friend } = setup(race, 'herald'); place(m, friend, d, 0); m.actions.use(p, 'prof.herald.chant'); return { m, friend }; };
  assert.equal(chantAt('terran', 25).m.professions.has(chantAt('terran', 25).friend, 'chant'), false);
  const g = chantAt('graven', 25); assert.ok(g.m.professions.has(g.friend, 'chant'), '30 m reach');
  const l = chantAt('lumen', 10);
  const e = l.m.professions.has(l.friend, 'chant');
  assert.ok(e);
  secs(l.m, EFFECTS.chant.duration + 1);
  assert.ok(l.m.professions.has(l.friend, 'chant'), '21 s: still on after 16 s');
  secs(l.m, 6);
  assert.ok(!l.m.professions.has(l.friend, 'chant'));
  const fleet = (race, d) => { const { m, p, friend } = setup(race, 'herald'); place(m, friend, d, 0); m.actions.use(p, 'prof.herald.fleet'); return { m, friend }; };
  assert.ok(!(() => { const f = fleet('terran', 18); return f.m.professions.has(f.friend, 'fleet'); })());
  const k = fleet('kestrel', 18); assert.ok(k.m.professions.has(k.friend, 'fleet'), '21 m reach');
  secs(k.m, 7);
  assert.ok(k.m.professions.has(k.friend, 'fleet'), 'lasts 8 s');
});

test('Second Wind: Graven Aegis heals 30%', () => {
  const { m, p } = setup('graven', 'aegis');
  p.hp = 10;
  assert.equal(m.actions.use(p, 'prof.aegis.secondwind'), null);
  assert.ok(Math.abs(p.hp - (10 + p.maxHp * 0.3)) < 1e-6);
});

test('Resurrection: Graven Lifewright is not broken by damage, Terran is', () => {
  const run = (race) => {
    const { m, p, friend } = setup(race, 'lifewright');
    friend.hp = 0; m.damagePlayer(friend, 9999, null, 'carbine');
    place(m, friend, 5, 0);
    assert.equal(m.actions.use(p, 'prof.lifewright.resurrect'), null);
    m.hook('modifyPlayerDamage', 50, p, null, 'carbine', null);
    return !!m.actions.casting(p);
  };
  assert.equal(run('terran'), false);
  assert.equal(run('graven'), true);
});

test('pets: Link, Heavy Handler, Hardened Frame, Packrunner and Swift Wisp change the pet as written', () => {
  const pet = (race, prof) => { const t = setup(race, prof); const r = t.m.pets.summon(t.p); assert.ok(r.pet); return { ...t, pet: r.pet }; };
  assert.equal(pet('terran', 'beastcaller').pet.maxHp, PETS.beast.hp);
  assert.equal(pet('kestrel', 'beastcaller').pet.maxHp, Math.round(PETS.beast.hp * (SYNERGIES['kestrel.beastcaller'].tweaks.pet.hpMul ?? 1)));
  assert.equal(pet('lumen', 'dronewright').pet.maxHp, Math.round(PETS.drone.hp * (SYNERGIES['lumen.dronewright'].tweaks.pet.hpMul ?? 1)));
  assert.equal(pet('graven', 'dronewright').pet.maxHp, Math.round(PETS.drone.hp * 1.5));
  assert.equal(pet('graven', 'beastcaller').pet.mods.dmgMul, 1.15);
  assert.equal(pet('kestrel', 'dronewright').pet.mods.speedMul, 1.12);
  // Link: the pet regenerates like its owner
  const l = pet('lumen', 'beastcaller');
  l.pet.hp = 100;
  sysTick(l.m, 20);
  assert.ok(l.pet.hp > 100 + 4, `regen ${l.pet.hp}`);
  const t = pet('terran', 'beastcaller');
  t.pet.hp = 100; sysTick(t.m, 20);
  assert.equal(t.pet.hp, 100);
  // Call Beast casts 1.2 s for Lumen
  const c = setup('lumen', 'beastcaller');
  assert.equal(c.m.actions.use(c.p, 'prof.beastcaller.summon'), null);
  assert.ok(Math.abs(c.m.actions.casting(c.p).until - c.m.time - 1.2) < 0.06);
});

test('Entrenched: a gun hits harder the longer its user stands still, and less while they move', () => {
  const g = setup('graven', 'deadeye'), t = setup('terran', 'deadeye'), E = SYNERGIES['graven.deadeye'].tweaks.entrench;
  for (const q of [g, t]) q.m.time += 10;
  const mul = (q, weapon = 'rail') => q.m.reduce('modifyAttack', { weapon, dmgMul: 1, arMul: 1 }, q.p, 'p1').dmgMul;
  const base = mul(t);
  assert.ok(Math.abs(mul(g) / base - (1 + E.max)) < 1e-6, 'standing still for long: the full bonus');
  assert.ok(Math.abs(mul(g, 'blade') / mul(t, 'blade') - 1) < 1e-9, 'guns only');
  g.p.vel.x = 6; g.p.lastUpdate = g.m.time; g.m.combat.tick(0.05);
  assert.ok(Math.abs(mul(g) / base - E.moving) < 1e-6);
});

test('Skirmisher: a Kestrel Deadeye reloads faster', () => {
  const k = setup('kestrel', 'deadeye').p, t = setup('terran', 'deadeye').p;
  assert.ok(Math.abs(k.stats.reload / t.stats.reload - SYNERGIES['kestrel.deadeye'].stats.reload) < 1e-9);
});

test('the welcome carries the soldier own pairing for the stat sheet', () => {
  const m = new Match({ seed: 9, soldiers: 2, systems: [actions, professions] });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', name: 'Tester', race: 'kestrel', team: 0, role: 'soldier', profession: 'lifewright' });
  const w = got.find((g) => g.t === 'welcome');
  assert.equal(w.sys.professions.syn.key, 'kestrel.lifewright');
  assert.equal(w.sys.professions.syn.trick, 'Quickhands');
  assert.match(w.sys.professions.syn.text, /0\.7 s/);
});

test('all 28 pairs: a short match with every pair as a soldier runs without errors and the pairs use their actions', () => {
  for (const [r, pr] of pairs) {
    const t = setup(r, pr, 11);
    const { m, p } = t;
    for (const id of PROFESSIONS[pr].actions) m.actions.use(p, id);
    if (t.m.pets && PROFESSIONS[pr].pet) assert.ok(m.pets.of(p) || m.actions.casting(p), `${r}.${pr} summon`);
    secs(m, 3);
    assert.ok(Number.isFinite(p.hp) && p.maxHp > 0, `${r}.${pr}`);
  }
});

test("a Lumen's pet regenerates like its owner: only after the delay unhurt", () => {
  const w = setup('lumen', 'beastcaller'), { m, p } = w;
  assert.equal(m.actions.use(p, 'prof.beastcaller.summon'), null);
  secs(m, 2);
  const pet = m.pets.of(p);
  pet.damage(30, null, 'blade');
  const hp = pet.hp;
  secs(m, 3); assert.equal(pet.hp, hp, 'nothing in the first 3 s');
  secs(m, 2.5); assert.ok(pet.hp > hp, 'then it heals');
});
