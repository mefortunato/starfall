// Profession role AI for bots (N.1d, shared/game/bot-roles.js, numbers in bots-roles-data.js): each role's decision
// function in isolation (plain view objects), team composition, movement advice, the services trip, a pet summoned by
// a bot, the recall home, and determinism of a whole AI match with the role AI in it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, WEAPONS } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { makeArsenal } from '../shared/game/arsenal.js';
import { PROFESSIONS, ROLES } from '../shared/game/professions-data.js';
import {
  roleOf, pickRoleProfession, decideTank, decideHealer, decideSupport, decideDamage, decidePet, petMode, DECIDE,
  bestLoadout, thinkTrip, thinkRole, roleKeep, recalled, raiseSpot,
} from '../shared/game/bot-roles.js';
import { ROLE_AI as R, BOT_SERVICES as SV, BOT_COMPOSITION as BC, BOT_RECALL } from '../shared/game/bots-roles-data.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };

// ---------------------------------------------------------------- plain views

const SELF = { id: 1, name: 'self' };
/** A view as roleView builds it, everything calm and every action ready unless overridden. */
function view(o = {}) {
  const effects = o.effects ?? new Map();
  return {
    now: 100, prof: 'ravager', role: 'damage', hp: 1, threats: 0, self: SELF, foe: null, struct: null,
    allies: [{ q: SELF, id: 'p1', self: true, role: 'damage', h: 1, d: 0, attackers: 0 }],
    enemies: [], dead: [], focus: null, pet: null, petReady: true, retreating: false, defending: false, hold: null,
    trip: false, still: true,
    ready: (id) => !(o.notReady ?? []).includes(id),
    has: (q, id) => !!effects.get(q)?.includes(id),
    ...o,
  };
}
const ally = (id, role, h, d, attackers = 0) => ({ q: { id }, id: `p${id}`, self: false, role, h, d, attackers });
const enemy = (id, d, onMe = false, soldier = true) => ({ id: `p${id}`, obj: { id, role: soldier ? 'soldier' : undefined }, pos: { x: d, z: 0 }, d, onMe });
const foe = (d, h = 1, kind = 'player') => ({ id: 'p9', kind, obj: { id: 9 }, pos: { x: d, z: 0 }, d, h });

test('data: every role has a decision function and the composition / services numbers make sense', () => {
  for (const r of ROLES) assert.equal(typeof DECIDE[r], 'function', r);
  for (const id of Object.keys(PROFESSIONS)) assert.ok(DECIDE[PROFESSIONS[id].role], id);
  assert.ok(SV.hp > SV.minHp && SV.leaveHp > SV.hp && SV.stay > 0 && SV.cooldown > 0);
  assert.ok(BC.healerEvery >= 2 && BC.pets >= 0);
  for (const p of Object.values(BC.petStyles)) assert.ok(PROFESSIONS[p].pet, p);
});

test('tank: Provoke on 2+ foes or a threatened ally healer, Iron Stance when focused, Second Wind when low', () => {
  const tank = (o) => decideTank(view({ prof: 'aegis', role: 'tank', ...o }));
  assert.equal(tank({}), null, 'calm: nothing');
  assert.equal(tank({ enemies: [enemy(5, 10)] }), null, 'one foe: no taunt');
  const withAlly = [...view().allies, ally(2, 'damage', 1, 10)];
  assert.equal(tank({ allies: withAlly, enemies: [enemy(5, 10), enemy(6, 15)] }).id, 'prof.aegis.provoke');
  assert.equal(tank({ enemies: [enemy(5, 10), enemy(6, 15)] }), null, 'alone: nobody to shield');
  assert.equal(tank({ allies: withAlly, enemies: [enemy(5, 10), enemy(6, R.tank.provoke.range + 5)] }), null, 'the second foe too far');
  const healerHit = [...view().allies, ally(3, 'healer', 0.7, 12, 1)];
  assert.equal(tank({ allies: healerHit, enemies: [enemy(5, 30)] }).id, 'prof.aegis.provoke', 'protects the healer');
  assert.equal(tank({ allies: healerHit, enemies: [enemy(5, 10), enemy(6, 12)], hp: 0.2, foe: foe(10) }).id, 'prof.aegis.secondwind');
  assert.equal(tank({ threats: 2 }).id, 'prof.aegis.stance', 'focused');
  assert.equal(tank({ threats: 1, hp: 0.4 }).id, 'prof.aegis.stance', 'hurt with one on it');
  assert.equal(tank({ threats: 2, effects: new Map([[SELF, ['stance']]]) }), null, 'stance already up');
  assert.equal(tank({ allies: withAlly, enemies: [enemy(5, 10), enemy(6, 15)], notReady: ['prof.aegis.provoke'] }), null);
});

test('healer: resurrects when safe, mends the lowest (the tank first), HoTs allies in a fight before the burst', () => {
  const heal = (o) => decideHealer(view({ prof: 'lifewright', role: 'healer', ...o }));
  assert.equal(heal({}), null, 'everyone healthy');
  const dead = [{ q: { id: 4 }, d: 8, wait: 7 }];
  assert.equal(heal({ dead }).id, 'prof.lifewright.resurrect');
  assert.equal(heal({ dead, enemies: [enemy(5, R.healer.resurrect.safe - 2)] }), null, 'not with a foe near');
  assert.equal(heal({ dead, threats: 1 }), null, 'not while attacked');
  assert.equal(heal({ dead: [{ q: { id: 4 }, d: 8, wait: 2 }] }), null, 'it respawns before the cast ends');
  assert.equal(heal({ dead: [{ q: { id: 4 }, d: 30, wait: 7 }] }), null, 'too far');
  // Mend: lowest hp, tanks counted lower.
  const allies = [...view().allies, ally(2, 'damage', 0.5, 10), ally(3, 'tank', 0.55, 12)];
  assert.deepEqual(heal({ allies }), { id: 'prof.lifewright.mend', target: 'p3' }, 'the tank first (0.55 - bonus < 0.5)');
  assert.deepEqual(heal({ allies: [...view().allies, ally(2, 'damage', 0.3, 10), ally(3, 'tank', 0.55, 12)] }).target, 'p2');
  assert.equal(heal({ allies: [{ ...view().allies[0], h: 0.3 }] }).target, null, 'itself: no target');
  assert.equal(heal({ allies: [...view().allies, ally(2, 'damage', 0.3, R.healer.mend.range + 5)] }), null, 'out of range');
  // Renewal on an ally in a fight, even nearly full; not twice.
  const fight = [...view().allies, ally(2, 'damage', 0.97, 10, 1), ally(3, 'tank', 0.98, 10, 2)];
  assert.deepEqual(heal({ allies: fight }), { id: 'prof.lifewright.renewal', target: 'p3' }, 'the tank in a fight');
  const q3 = fight[2].q;
  assert.equal(heal({ allies: fight, effects: new Map([[q3, ['renewal']]]) }).target, 'p2');
  assert.equal(heal({ allies: [...view().allies, ally(2, 'damage', 0.97, 10, 0)] }), null, 'no fight, nearly full: nothing');
});

test('support: chants before a fight with allies near, Exposes the focus target, Fleetfoots to disengage', () => {
  const sup = (o) => decideSupport(view({ prof: 'herald', role: 'support', ...o }));
  const group = [...view().allies, ally(2, 'tank', 1, 8)];
  assert.equal(sup({ allies: group }), null, 'no enemy: no chant');
  assert.equal(sup({ allies: group, enemies: [enemy(5, 50)] }).id, 'prof.herald.chant');
  assert.equal(sup({ enemies: [enemy(5, 50)] }), null, 'alone: no chant');
  assert.equal(sup({ allies: group, enemies: [enemy(5, 50)], effects: new Map([[SELF, ['chant']]]) }), null);
  const f = { id: 'p7', obj: { id: 7 }, n: 2, d: 30 };
  assert.deepEqual(sup({ focus: f, notReady: ['prof.herald.chant'] }), { id: 'prof.herald.expose', target: 'p7' });
  assert.deepEqual(sup({ focus: { ...f, n: 1 }, foe: foe(20), notReady: ['prof.herald.chant'] }), { id: 'prof.herald.expose', target: 'p9' }, 'else its own foe');
  assert.equal(sup({ foe: foe(20, 1, 'alien'), notReady: ['prof.herald.chant'] }), null, 'Expose is for soldiers');
  assert.equal(sup({ retreating: true, threats: 1, notReady: ['prof.herald.chant'] }).id, 'prof.herald.fleet');
  assert.equal(sup({ hp: 0.3, threats: 1, notReady: ['prof.herald.chant'] }).id, 'prof.herald.fleet');
});

test('damage: the Ravager opens with Frenzy and Rends low targets; the Deadeye steadies and Pinpoints when safe', () => {
  const rav = (o) => decideDamage(view({ prof: 'ravager', ...o }));
  assert.equal(rav({}), null);
  assert.equal(rav({ foe: foe(15, 0.9) }).id, 'prof.ravager.frenzy');
  assert.equal(rav({ foe: foe(15, 0.9), notReady: ['prof.ravager.frenzy'] }), null, 'Rend kept for the right moment');
  assert.deepEqual(rav({ foe: foe(15, 0.3), notReady: ['prof.ravager.frenzy'] }), { id: 'prof.ravager.execute', target: 'p9' }, 'finisher');
  assert.equal(rav({ foe: foe(15, 0.6), effects: new Map([[SELF, ['frenzy']]]) }).id, 'prof.ravager.execute', 'burst while frenzied');
  assert.equal(rav({ struct: { id: 's4', d: 10 } }).target, 's4', 'structures: on cooldown');
  const dead = (o) => decideDamage(view({ prof: 'deadeye', ...o }));
  assert.equal(dead({ foe: foe(50) }).id, 'prof.deadeye.steady');
  assert.deepEqual(dead({ foe: foe(50), effects: new Map([[SELF, ['steady']]]) }), { id: 'prof.deadeye.pinpoint', target: 'p9' });
  assert.equal(dead({ foe: foe(50), effects: new Map([[SELF, ['steady']]]), enemies: [enemy(5, 8, true)] }), null, 'not with a foe on it close');
});

test('pets: summon when there is none and the wait is over; assist, guard when holding, follow when retreating', () => {
  const pet = (o) => decidePet(view({ prof: 'beastcaller', role: 'pet', ...o }));
  assert.deepEqual(pet({}), { id: 'prof.beastcaller.summon' });
  assert.deepEqual(decidePet(view({ prof: 'dronewright' })), { id: 'prof.dronewright.deploy' });
  assert.equal(pet({ petReady: false }), null, 'its pet died recently');
  assert.equal(pet({ threats: 1 }), null, 'not under fire');
  assert.equal(pet({ pet: { mode: 'assist' } }), null, 'assist normally');
  assert.deepEqual(pet({ pet: { mode: 'assist' }, retreating: true }), { command: 'follow' });
  assert.deepEqual(pet({ pet: { mode: 'assist' }, trip: true }), { command: 'follow' });
  assert.deepEqual(pet({ pet: { mode: 'follow' }, defending: true, hold: { x: 0, z: 0, d: 5 } }), { command: 'guard' });
  assert.equal(petMode(view({ defending: true, hold: { x: 0, z: 0, d: 200 } })), 'assist', 'far from the point it holds');
  assert.equal(decidePet(view({ prof: 'aegis' })), null);
});

test('composition: a healer per squad, a tank, at most a pet bot when the pets system is there; deterministic', () => {
  assert.equal(pickRoleProfession('rifleman', {}, 1), pickRoleProfession('rifleman', {}, 1));
  const n = BC.healerEvery - 1;
  assert.equal(pickRoleProfession('breacher', { ravager: n }, 5), 'lifewright');
  assert.notEqual(pickRoleProfession('breacher', { ravager: n, lifewright: 1 }, 5), 'lifewright');
  assert.equal(pickRoleProfession('rifleman', { ravager: 2, lifewright: 1, herald: 1 }, 5), 'aegis', 'a tank per tankEvery');
  assert.equal(pickRoleProfession('rifleman', { ravager: 1 }, 5, { pets: true }), BC.petStyles.rifleman);
  assert.ok(!PROFESSIONS[pickRoleProfession('rifleman', { ravager: 1 }, 5)].pet, 'no pets without the system');
  assert.ok(!PROFESSIONS[pickRoleProfession('rifleman', { ravager: 1, beastcaller: BC.pets }, 5, { pets: true })].pet, 'cap');
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ settings: { opening: false }, seed: 5, soldiers: 5, systems: SYSTEMS });
  for (const t of [0, 1]) {
    const profs = [...m.players.values()].filter((q) => q.team === t).map((q) => q.prof);
    assert.ok(profs.includes('lifewright'), `team ${t} has a healer: ${profs}`);
    assert.ok(profs.filter((p) => PROFESSIONS[p].pet).length <= BC.pets);
  }
});

test('services loadout: the best affordable upgrade its tech allows, nothing when nothing is better', () => {
  const armory = new Set(['armory']), lab = new Set(['armory', 'nanolab', 'hold2', 'hold3']);
  assert.equal(bestLoadout('marksman', ['carbine', 'pistol', 'grenade'], armory, 10000), null, 'the rail is not unlocked');
  assert.equal(bestLoadout('marksman', ['carbine', 'pistol', 'grenade'], lab, 10000).primary, 'rail', 'tech allows: upgrade');
  assert.equal(bestLoadout('marksman', ['carbine', 'pistol', 'grenade'], lab, 50), null, 'cannot afford it');
  assert.equal(bestLoadout('rifleman', ['carbine', 'pistol', 'grenade'], lab, 10000), null, 'already its first choice');
  assert.deepEqual(bestLoadout('rifleman', ['pistol'], armory, 100), { unit: 1, primary: 'carbine', mender: false, grenades: false }, 'grenades only with credits to spare');
  assert.equal(bestLoadout('medic', ['carbine', 'pistol', 'grenade'], lab, 10000).mender, true, 'a medic adds its mender');
  const best = bestLoadout('breacher', ['arcblade', 'pistol', 'grenade'], lab, 10000, { melee: true });
  assert.deepEqual([best.unit, best.primary], [3, null], 'a melee bot buys the better unit, no gun');
});

test('movement advice: healers keep back, deadeyes stand still in range, tanks close in; melee keeps its reach', () => {
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ settings: { opening: false }, seed: 7, soldiers: 3, systems: SYSTEMS });
  run(m, MATCH.firstSpawnTime + 1);
  const bots = [...m.players.values()];
  const b = bots[0];
  b.arsenal.cur = 'pistol'; // a melee-profession bot now starts with the free blade; this test is about a ranged weapon
  b.prof = 'lifewright';
  const bot = b.bot;
  thinkRole(bot);
  assert.equal(bot.rm.keepMin, R.healer.keepMin);
  assert.equal(roleKeep(bot, 7, { kind: 'player', team: 1 - b.team }), R.healer.keepMin);
  assert.equal(roleKeep(bot, 7, { kind: 'structure', team: 1 - b.team }), 7, 'structures unchanged');
  b.prof = 'aegis';
  thinkRole(bot);
  assert.equal(roleKeep(bot, 38, { kind: 'player', team: 1 - b.team }), R.tank.keepMax);
  const melee = Object.keys(WEAPONS).find((w) => WEAPONS[w].melee);
  if (melee) {
    const cur = b.arsenal.cur;
    b.arsenal.cur = melee;
    b.prof = 'lifewright';
    thinkRole(bot);
    assert.equal(roleKeep(bot, 1.4, { kind: 'player', team: 1 - b.team }), 1.4, 'a melee weapon keeps its reach');
    b.arsenal.cur = cur;
  }
});

/** A match where one team-0 bot is the only thing that moves (others frozen), the AI commanders asleep. */
function quiet(seed = 7) {
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ settings: { opening: false }, seed, soldiers: 3, systems: SYSTEMS });
  run(m, MATCH.firstSpawnTime + 1);
  for (const t of m.teams) { t.ai.update = () => {}; t.order = null; }
  const all = [...m.players.values()];
  const p = all.find((q) => q.team === 0);
  for (const q of all) if (q !== p) { q.bot.update = () => {}; q.bot.wish = { x: 0, z: 0 }; q.alive = false; q.respawnAt = 1e9; }
  return { m, p };
}

test('services trip: a hurt bot with nothing near walks home, re-equips and heals, then goes back', () => {
  const { m, p } = quiet();
  const home = m.teams[0].stronghold;
  // Put it 60 m from home towards the middle, hurt, with credits and tech for an upgrade.
  const l = Math.hypot(home.x, home.z);
  p.pos.x = home.x - home.x / l * 60; p.pos.z = home.z - home.z / l * 60;
  p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z) + 0.3;
  p.hp = p.maxHp * 0.25;
  p.lastHurt = -99;
  p.credits = 2000;
  p.arsenal = makeArsenal({ primary: null, mender: false, grenades: false }, m.statsOf(p)); // just the pistol
  m.teams[0].tech = new Set(Object.values(WEAPONS).flatMap((w) => w.req ?? []));
  p.bot.tripAt = -1e9;
  thinkTrip(p.bot);
  assert.ok(p.bot.trip, 'trip started');
  assert.equal(p.bot.trip.why, 'hp');
  for (let i = 0; i < 20 * 40 && p.bot.trip?.phase === 'go'; i++) m.tick(0.05);
  assert.equal(p.bot.roleStats.visits, 1, 'arrived and used the services');
  assert.ok(m.services.inHealZone(p), 'waits in the heal zone');
  for (let i = 0; i < 20 * 10 && p.bot.trip && !p.bot.trip.refit; i++) m.tick(0.05);
  assert.ok(p.bot.roleStats.swaps >= 1, `bought a better loadout: ${p.arsenal.items}`);
  assert.ok(p.arsenal.items.some((w) => WEAPONS[w].slot === 1), 'now carries a primary');
  for (let i = 0; i < 20 * (SV.stay + 2) && p.bot.trip; i++) m.tick(0.05);
  assert.ok(p.hp > p.maxHp * 0.6, `healed: ${Math.round(p.hp)}/${p.maxHp}`);
  assert.equal(p.bot.trip, null, 'trip over');
  // No second trip right away, and none with an enemy near.
  p.hp = p.maxHp * 0.25;
  thinkTrip(p.bot);
  assert.equal(p.bot.trip, null, 'cooldown');
});

test('services trip: not with an enemy near, not for a hunting party member, not when nearly dead', () => {
  const { m, p } = quiet();
  const foe = [...m.players.values()].find((q) => q.team === 1);
  foe.alive = true; foe.hp = foe.maxHp;
  foe.pos.x = p.pos.x + 20; foe.pos.z = p.pos.z; foe.pos.y = p.pos.y;
  p.hp = p.maxHp * 0.3;
  thinkTrip(p.bot);
  assert.equal(p.bot.trip, null, 'an enemy near');
  foe.alive = false;
  p.bot.hunt = { party: true };
  thinkTrip(p.bot);
  assert.equal(p.bot.trip, null, 'in a party');
  p.bot.hunt = null;
  p.hp = p.maxHp * (SV.minHp / 2);
  thinkTrip(p.bot);
  assert.equal(p.bot.trip, null, 'too hurt to make it');
  p.hp = p.maxHp * 0.3;
  thinkTrip(p.bot);
  assert.ok(p.bot.trip);
});

test('a pet-profession bot summons its pet by itself and sets its mode', () => {
  const { m, p } = quiet(9);
  p.prof = 'beastcaller';
  for (let i = 0; i < 100; i++) m.tick(0.05);
  assert.ok(!m.pets.of(p) && !p.bot.used['prof.beastcaller.summon'], 'no beast before the first rank');
  m.extras.set(p, 'beastcaller', 1);
  for (let i = 0; i < 20 * 20 && !m.pets.of(p); i++) m.tick(0.05);
  const pet = m.pets.of(p);
  assert.ok(pet, 'summoned');
  assert.equal(pet.owner, p.id);
  assert.ok(p.bot.used['prof.beastcaller.summon'] >= 1);
  // Retreating: the pet follows.
  p.bot.trip = { phase: 'go', since: m.time, x: p.pos.x, z: p.pos.z };
  const v = { prof: 'beastcaller', pet: { mode: pet.mode }, retreating: false, trip: true, defending: false, hold: null };
  assert.equal(petMode(v), 'follow');
});

test('recall: a team holding while its base is hit calls far bots home unless it is ahead in the base race', () => {
  const { m, p } = quiet();
  const team = m.teams[0], home = team.stronghold, enemy = m.teams[1].stronghold;
  p.pos.x = enemy.x; p.pos.z = enemy.z + 30;
  assert.equal(recalled(p.bot), false, 'no defend order');
  team.order = { kind: 'defend', x: home.x, z: home.z };
  assert.equal(recalled(p.bot), false, 'base not hit');
  home.lastHit = m.time;
  assert.equal(recalled(p.bot), true);
  enemy.hp = enemy.maxHp * 0.2;
  assert.equal(recalled(p.bot), false, 'the enemy stronghold is far lower: finish it');
  enemy.hp = enemy.maxHp;
  p.pos.x = home.x; p.pos.z = home.z + BOT_RECALL.range / 2;
  assert.equal(recalled(p.bot), false, 'already home');
});

test('roles are deterministic and every role acts in a short AI-only match', () => {
  const play = () => {
    // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
    const m = new Match({ settings: { opening: false }, seed: 11, soldiers: 5, systems: SYSTEMS });
    run(m, 360);   // a pet comes with the first rank, which opens after about five minutes here
    return m;
  };
  const a = play(), b = play();
  const sig = (m) => [...m.players.values()].map((q) => [q.prof, Math.round(q.pos.x * 10), Math.round(q.pos.z * 10), q.kills,
    JSON.stringify(q.bot.used), JSON.stringify(q.bot.roleStats)].join(','));
  assert.deepEqual(sig(a), sig(b));
  const used = a.professions.used;
  const roles = new Set(Object.keys(used).filter((k) => used[k] > 0).map((k) => PROFESSIONS[k.split('.')[1]].role));
  const present = new Set([...a.players.values()].map((q) => roleOf(q)));
  for (const r of present) assert.ok(roles.has(r), `role ${r} used its actions: ${JSON.stringify(used)}`);
});

// ---------------------------------------------------------------- race by profession (N.8c)

test('bot race table matches the synergy table: core lists are the core pairs, niche lists niche pairs without a mismatch flag', async () => {
  const { BOT_RACE } = await import('../shared/game/bots-roles-data.js');
  const { SYNERGIES } = await import('../shared/game/synergies-data.js');
  const { PROFESSION_IDS } = await import('../shared/game/professions-data.js');
  assert.deepEqual(Object.keys(BOT_RACE.byProf).sort(), [...PROFESSION_IDS].sort());
  assert.ok(BOT_RACE.core + BOT_RACE.niche + BOT_RACE.terran <= 1);
  for (const prof of PROFESSION_IDS) {
    const core = Object.keys(SYNERGIES).filter((k) => k.endsWith(`.${prof}`) && SYNERGIES[k].tier === 'core').map((k) => k.split('.')[0]);
    assert.deepEqual([...BOT_RACE.byProf[prof].core].sort(), core.sort(), prof);
    for (const r of BOT_RACE.byProf[prof].niche) {
      const e = SYNERGIES[`${r}.${prof}`];
      assert.equal(e.tier, 'niche', `${r}.${prof}`);
      assert.ok(!e.mismatch, `${r}.${prof} is a mismatch: bots do not pick it on purpose`);
    }
  }
});

test('pickBotRace: about 60% natural fit, 25% specialist, the rest Terran or any race; deterministic', async () => {
  const { pickBotRace } = await import('../shared/game/bot-roles.js');
  const { SYNERGIES } = await import('../shared/game/synergies-data.js');
  const { PROFESSION_IDS } = await import('../shared/game/professions-data.js');
  const N = 1000;
  for (const prof of PROFESSION_IDS) {
    const tiers = { core: 0, niche: 0, neutral: 0 };
    for (let i = 0; i < N; i++) tiers[SYNERGIES[`${pickBotRace(prof, (i + 0.5) / N)}.${prof}`].tier]++;
    if (prof === 'herald') assert.ok(tiers.core === 0 && tiers.niche / N > 0.8, `${prof} ${JSON.stringify(tiers)}`);
    else {
      assert.ok(Math.abs(tiers.core / N - 0.6) < 0.03, `${prof} core ${JSON.stringify(tiers)}`);
      assert.ok(tiers.niche / N > 0.2 && tiers.niche / N < 0.32, `${prof} niche ${JSON.stringify(tiers)}`);
      assert.ok(tiers.neutral / N > 0.08, `${prof} terran ${JSON.stringify(tiers)}`);
    }
    assert.equal(pickBotRace(prof, 0.42), pickBotRace(prof, 0.42));
  }
  assert.equal(pickBotRace('aegis', 0), 'graven');
  assert.equal(pickBotRace('aegis', 0.999999), 'kestrel', 'the last sliver is any race, mismatches included');
});

test('addBot: bots pick their race by profession, the same for the same seed', () => {
  const races = (seed) => {
    // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
    const m = new Match({ settings: { opening: false }, seed, soldiers: 6, systems: SYSTEMS });
    return [...m.players.values()].filter((p) => p.bot).map((p) => `${p.race}.${p.prof}`);
  };
  const a = races(21);
  assert.deepEqual(a, races(21));
  const all = [21, 22, 23, 24, 25].flatMap(races);
  const core = all.filter((k) => ['graven.aegis', 'lumen.lifewright', 'lumen.beastcaller', 'lumen.dronewright', 'kestrel.ravager', 'kestrel.deadeye'].includes(k)).length;
  assert.ok(core / all.length > 0.35, `natural fits ${core} of ${all.length}: ${all.join(' ')}`);
});

test('healer: walks to a fallen ally it can still reach, and joins a fight when nobody is near', () => {
  const m = new Match({ seed: 7, soldiers: 3, settings: { lanes: false } });
  run(m, MATCH.firstSpawnTime + 1);
  const [healer, mate, other] = [...m.players.values()].filter((q) => q.role === 'soldier' && q.team === 0);
  healer.prof = 'lifewright';
  const put = (q, x) => { if (!q.alive) m.spawn(q); q.pos.x = x; q.pos.z = 0; };
  put(healer, 0); put(mate, 25); put(other, 300);
  m.actions.available = () => ['prof.lifewright.resurrect'];
  healer.bot.enemiesNear = () => [];
  mate.alive = false; mate.respawnAt = m.time + 8;
  const spot = raiseSpot(healer.bot);
  assert.ok(spot && spot.x > 25 - R.healer.resurrect.range && spot.x < 25, 'steps just inside reach of the body');
  mate.respawnAt = m.time + 3;
  assert.equal(raiseSpot(healer.bot), null, 'it redeploys before the cast could end');
  mate.alive = true; mate.pos.x = 120; mate.bot.inFight = () => true; other.alive = false;
  assert.deepEqual(thinkRole(healer.bot).join, { x: 120, z: 0 });
});
