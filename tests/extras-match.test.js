// The profession extras in a normal match (DESIGN §17.20): what opens the ranks, who may carry what, spare rounds, the Deadeye's
// moves, Provoke and creatures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { yardOptions } from '../shared/game/systems/duel.js';
import { mayCarry, outfit, AMMO } from '../shared/game/arms-data.js';
import { chooseDefaultLoadout } from '../shared/game/default-loadout.js';
import { makeArsenal, consume, startReload, update, spareSize } from '../shared/game/arsenal.js';
import { EXTRAS, EXTRA_FX as FX, CHARGE, PROVOKED, RANKS } from '../shared/game/extras-data.js';
import { WEAPONS } from '../shared/game/data.js';
import { CARDS_BY_ID } from '../shared/game/personal-perks-data.js';
import { readFileSync, readdirSync } from 'node:fs';

const TECH = new Set(['armory', 'nanolab', 'siege', 'hold2', 'hold3']);
function battle(profession, credits = 1000) {
  const m = new Match({ seed: 9, soldiers: 1, settings: { combat: 'aim' } }), got = [], c = m.addClient((x) => got.push(x));
  m.message(c, { t: 'join', name: 'A', team: 0, race: 'terran', role: 'soldier', profession });
  const p = c.player, run = (s) => { for (let i = 0; i < Math.round(s * 20); i++) m.tick(0.05); };
  p.credits = credits; p.deployReady = true;
  let lv = 1; const level = m.pperks.level; m.pperks.level = (q) => (q === p ? lv : level(q));
  run(3);
  assert.ok(p.alive);
  return { m, c, p, got, run, level: (n) => { lv = n; }, foe: [...m.players.values()].find((q) => q.team === 1 && q.role === 'soldier') };
}

test('only a Deadeye carries guns, by rank; the launcher belongs to a drone; ram and grenades to everybody', () => {
  for (const prof of Object.keys(EXTRAS)) for (let rank = 0; rank <= 3; rank++) {
    const can = Object.keys(WEAPONS).filter((id) => mayCarry(id, { prof, rank }));
    assert.equal(can.includes('pistol') && can.includes('carbine') && can.includes('scatter'), prof === 'deadeye' && rank >= 1);
    assert.equal(can.includes('rail'), prof === 'deadeye' && rank >= 2);
    assert.equal(can.includes('mender'), prof === 'lifewright' || prof === 'dronewright');
    assert.ok(!can.includes('launcher') && can.includes('ram') && can.includes('grenade') && can.includes('blade'));
  }
  assert.ok(mayCarry('rail', null), 'without the extras the old rule holds');
  assert.deepEqual(outfit({ unit: 2, primary: 'rail', mender: true, grenades: true }, { prof: 'aegis', rank: 3 }), { unit: 2, primary: null, mender: false, grenades: true, guns: false, limited: true });
  const pick = (profession, rank) => chooseDefaultLoadout({ profession, tech: TECH, credits: 400, who: { prof: profession, rank } });
  assert.equal(pick('ravager', 3).primary, null);
  assert.ok(pick('ravager', 3).unit > 1, 'the credits go into the unit');
  assert.equal(pick('deadeye', 2).primary, 'rail');
  assert.equal(pick('deadeye', 1).primary, 'carbine');
});

test('ranks open with level and building, stay open, and a Deadeye gets the pistol on the spot', () => {
  const { m, p, got, run, level } = battle('deadeye');
  assert.deepEqual(p.arsenal.items.filter((w) => WEAPONS[w].mag), []);
  const tech = m.teams[0].tech, has = tech.has.bind(tech); let built = false;
  tech.has = (x) => (['armory', 'nanolab'].includes(x) ? built : has(x));
  level(RANKS[0].level); run(1);
  assert.equal(m.extras.rank(p), 0, 'no Armory yet');
  built = true; run(1);
  assert.equal(m.extras.rank(p), 1);
  assert.ok(p.arsenal.items.includes('pistol') && got.some((x) => x.t === 'arsenal' && x.items.includes('pistol')) && got.some((x) => x.t === 'extra' && x.k === 'rank' && x.n === 1));
  built = false;
  m.kill(p, null, 'carbine'); p.deployReady = true; run(12);
  assert.ok(p.alive && m.extras.rank(p) === 1, 'through death and the loss of the building');
});

test('spare rounds run out, come back with blows and at the stronghold', () => {
  const a = makeArsenal({ unit: 1, primary: 'carbine', limited: true });
  a.cur = 'carbine';
  let t = 0, shots = 0;
  while (t < 200) { t += 0.05; update(a, t); if (!a.reloading && a.ammo.carbine > 0 && t >= a.nextFire) { consume(a, t); shots++; } else if (!a.ammo.carbine) startReload(a, t); }
  assert.equal(shots, WEAPONS.carbine.mag * (1 + AMMO.mags));
  const b = makeArsenal({ unit: 1, primary: 'carbine' }); b.cur = 'carbine';
  assert.equal(b.reserve, undefined, 'endless without the extras');

  const { m, p, run, level } = battle('deadeye');
  m.teams[0].tech.add('armory'); m.extras.set(p, 'deadeye', 1); level(1);
  p.arsenal = makeArsenal(outfit({ unit: 1, primary: 'carbine' }, m.extras.who(p)), m.statsOf(p));
  p.arsenal.reserve.carbine = 0;
  const home = m.teams[0].stronghold;
  const { x, z } = p.pos;
  p.pos.x = 0; p.pos.z = 0; run(2);
  assert.equal(p.arsenal.reserve.carbine, 0);
  m.hook('onBlow', p, 'p99', 'hit', {});
  assert.equal(p.arsenal.reserve.carbine, WEAPONS.carbine.mag * AMMO.blow);
  assert.ok(Math.hypot(x - home.x, z - home.z) < 30);
  for (let i = 0; i < 200; i++) { p.pos.x = home.x + 9; p.pos.z = home.z; m.tick(0.05); }
  assert.equal(p.arsenal.reserve.carbine, spareSize(p.arsenal, 'carbine'));
});

test('a gun takes a moment to put away, and Dead Rest makes one shot sure', () => {
  const m = new Match(yardOptions({ seed: 5, levels: [1, 1], extras: [{ prof: 'deadeye', rank: 3 }, null], gap: 20 }));
  while (m.duel.state !== 'fight') m.tick(0.05);
  const [a, b] = [0, 1].map((t) => [...m.players.values()].find((p) => p.team === t));
  for (const p of [a, b]) { p.bot.update = function idle() { this.wish.x = this.wish.z = 0; }; m.guard.clear(p); }
  assert.ok(Math.abs(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) - 20) < 1);
  const run = (s) => { for (let i = 0; i < Math.round(s * 20); i++) m.tick(0.05); }, crits = [];
  m.systems.push({ id: 'probe', onAttack(p, id, r) { if (p === a) crits.push(r.r === 2); } });
  a.arsenal.cur = 'rail'; run(FX.rest.after + 0.2);
  assert.ok(m.extras.steady(a));
  const shoot = () => { const o = m.combat.eyeOf(a), at = m.combat.aimPoint(m.combat.resolve(`p${b.id}`)), d = at.map((v, i) => v - o[i]), l = Math.hypot(...d); return m.aim.fire(a, o, d.map((v) => v / l), m.time); };
  const s1 = shoot();
  assert.deepEqual([s1.err, s1.hits, crits[0], m.extras.steady(a)], [undefined, 1, true, false]);
  a.arsenal.cur = m.guard.unit(a).weapon; m.tick(0.05);
  assert.equal(m.guard.swing(a), 'busy');
  assert.equal(m.guard.raise(a), 'again');
  run(FX.deadeye.stow[2] + 0.05);
  assert.equal(m.guard.swing(a), null);
});

test('raising the guard straight from a gun waits too', () => {
  const m = new Match(yardOptions({ seed: 5, levels: [1, 1], extras: [{ prof: 'deadeye', rank: 1 }, null] }));
  while (m.duel.state !== 'fight') m.tick(0.05);
  const a = [...m.players.values()].find((p) => p.team === 0);
  a.bot.update = () => {}; m.guard.clear(a); a.arsenal.cur = 'pistol'; m.tick(0.05);
  assert.equal(m.guard.raise(a), 'again');
  m.tick(0.05);
  assert.equal(m.guard.raise(a), 'again');
  for (let i = 0; i < 14; i++) m.tick(0.05);
  assert.equal(m.guard.raise(a), null);
});

test('provoked soldiers do less to everybody but the Aegis; a creature killed with the blade gives charge', () => {
  const { m, p, foe, run } = battle('aegis');
  while (!foe.alive) run(0.5);
  m.extras.set(p, 'aegis', 1);
  const ally = { ...p, id: 77 }, near = () => { foe.pos.x = p.pos.x + 5; foe.pos.z = p.pos.z; };
  near();
  const dealt = (v) => m.reduce('modifyPlayerDamage', 100, v, foe, 'blade', false), before = [dealt(p), dealt(ally)];
  assert.equal(m.actions.use(p, 'prof.aegis.provoke'), null);
  near();
  assert.equal(dealt(p), before[0]);
  assert.ok(Math.abs(dealt(ally) / before[1] - PROVOKED) < 1e-9);
  const c = m.extras.charge(p), a = m.aliens.spawn('skitter', p.pos.x + 3, p.pos.z);
  m.aliens.kill(a, p);
  assert.equal(m.extras.charge(p), c + CHARGE.creature);
});

test('bots: a blade for six professions of seven, and few Deadeyes', () => {
  const m = new Match({ seed: 3, soldiers: 8 });
  for (let i = 0; i < 100; i++) m.tick(0.05);
  for (const t of [0, 1]) assert.ok([...m.players.values()].filter((p) => p.team === t && p.prof === 'deadeye').length <= 2);
  for (const p of m.players.values()) if (p.alive && p.bot) assert.deepEqual(p.arsenal.items.filter((w) => WEAPONS[w].mag), []);
});

test('perk cards: gun cards only for a Deadeye, extra cards once their move is opened, and they work', () => {
  const at = (prof, rank) => {
    const { m, p } = battle(prof), seen = new Set(), pp = m.pperks;
    m.extras.set(p, prof, rank); p.prof = prof;
    const level = pp.level(p);
    pp.addXp(p, 1e6);
    for (let i = 0; i < 40; i++) { for (const id of pp.offer(p)) seen.add(id); if (pp.reroll(p) !== null && pp.pick(p, i % 3) !== null) break; }
    assert.ok(level >= 1 && seen.size > 10);
    return seen;
  };
  const gunCards = ['long_sight', 'quick_reload', 'dead_center'];
  for (const prof of ['aegis', 'dronewright']) for (const rank of [0, 3]) assert.ok(gunCards.every((id) => !at(prof, rank).has(id)), prof);
  const own = Object.values(CARDS_BY_ID).filter((c) => c.requires?.rank && c.id !== 'hot_blood');
  assert.ok(own.every((c) => !at('ravager', 0).has(c.id)), 'none before the first rank');
  for (const prof of Object.keys(EXTRAS)) if (prof !== 'deadeye') assert.ok(own.filter((c) => c.requires.prof.includes(prof)).length >= 2, prof);
  // each named number is read by the match
  const { m, p } = battle('herald');
  m.extras.set(p, 'herald', 1); m.extras.charge(p, 100);
  for (const id of ['iron_pole', 'broad_banner']) assert.equal(m.pperks.grant(p, id), null);
  assert.equal(m.extras.use(p, 'extra.herald.standard'), null);
  assert.equal(m.extras.banner(p).maxHp, FX.standard.hp * 1.3);
  assert.equal(m.extras.banner(p).reach, 13);
});

test('every fx key of an extra card is read somewhere in the simulation', () => {
  const src = [...readdirSync('shared/game/extras').map((f) => `shared/game/extras/${f}`), 'shared/game/systems/extras.js', 'shared/game/systems/pets.js'].map((f) => readFileSync(f, 'utf8')).join('\n');
  for (const c of Object.values(CARDS_BY_ID)) if (c.requires?.rank) for (const k of Object.keys(c.fx)) assert.ok(src.includes(`'${k}')`), `${c.id}: ${k}`);
});
