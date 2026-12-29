// Melee and ranged mix (N.2a, DESIGN §17.2): the units' weapons, the Lunge and Stagger actions, stun, aliens that shoot,
// profession bonuses and which of it bots buy.

import test from 'node:test';
import assert from 'node:assert/strict';
import { AIM } from '../shared/game/aim-data.js';
import { shootAt } from './helpers/shoot.mjs';
import { Match } from '../shared/game/match.js';
import { MATCH, WEAPONS, PRIMARIES, weaponUnlocked } from '../shared/game/data.js';
import { COMBAT, WEAPON_COMBAT } from '../shared/game/combat-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { MELEE, isMelee, isRanged } from '../shared/game/melee-data.js';
import { DEFAULT_LOADOUT } from '../shared/game/default-loadout-data.js';
import { UNIT_TIERS } from '../shared/game/units-data.js';
import { BOT_MELEE } from '../shared/game/bots-data.js';
import { ALIENS } from '../shared/game/aliens-data.js';
import { PROFESSIONS } from '../shared/game/professions-data.js';
import { ACTION_CONFIG } from '../shared/game/actions-data.js';
assert.ok(isRanged('rail') && isRanged('pistol') && !isRanged('mender') && !isRanged('arcblade'));
COMBAT.pvpDamage = 1; // raw damage numbers below

const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };

/** A person `p` (team 0) and a frozen enemy `e` (team 1) on flat ground `gap` m apart; only m.time and combat.tick move things; `run` holds the attack button. */
function arena({ gap = 10, weapon = 'carbine', seed = 9 } = {}) {
  const attacks = [];
  const probe = () => ({ id: 'probe', onAttack: (a, id, result, info) => attacks.push({ a, id, ...result, w: info.weapon, source: info.source }) });
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ settings: { extras: false, opening: false }, seed, soldiers: 3, systems: [...SYSTEMS, probe] });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race: 'terran', team: 0, role: 'soldier' });
  const p = c.player;
  tick(m, MATCH.firstSpawnTime * 20 + 10);
  const flat = (x0, z0) => [0, 10, 20, 30, 40, 50, 60, 70].every((d) => Math.abs(m.terrain.heightAt(x0 + d, z0) - m.terrain.heightAt(x0, z0)) < 0.15);
  let x0 = 0, z0 = 0;
  search: for (let z = -150; z <= 150; z += 10) for (let x = -150; x <= 150; x += 10) if (flat(x, z)) { x0 = x; z0 = z; break search; }
  const stand = (q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; q.spawnedAt = -99; q.bot = null; };
  const others = [...m.players.values()].filter((q) => q !== p && q.role === 'soldier');
  const e = others.find((q) => q.team === 1);
  m.spawn(e); e.hp = e.maxHp = 1e9;
  for (const q of others) if (q !== e) { q.alive = false; q.respawnAt = 1e9; q.bot = null; }
  p.bot = null;
  p.hp = p.maxHp = 1e9;
  stand(p, x0, z0); stand(e, x0 + gap, z0);
  // The weapon in hand (a primary the soldier was not spawned with is simply added).
  if (!p.arsenal.items.includes(weapon)) p.arsenal.items.unshift(weapon);
  p.arsenal.cur = weapon;
  p.arsenal.ammo[weapon] = WEAPONS[weapon].mag ?? Infinity;
  got.length = 0;
  const id = (q) => m.combat.idOf(q);
  p.yaw = -Math.PI / 2;      // facing e
  /** Advances the clock n steps of 0.05 s; `moving`: p reports a position every step (a person moving at 6 m/s). */
  const run = (n, moving = false, fire = true) => {
    const k = attacks.length;
    for (let i = 0; i < n; i++) {
      m.time += 0.05;
      p.lastUpdate = m.time;
      p.vel.x = moving ? 6 : 0;
      m.combat.tick(0.05);
      if (fire) shootAt(m, p, id(e));
      m.hook('afterMove', 0.05);
    }
    return attacks.filter((a, i) => i >= k && a.a === p).length;
  };
  return { m, p, c, e, got, attacks, x0, z0, stand, id, run };
}

// ---------------------------------------------------------------- melee weapons

test('the melee kit: one weapon per unit, none for sale, slower and heavier as the unit rises', () => {
  const ids = UNIT_TIERS.map((u) => u.weapon);
  for (const id of ids) {
    assert.ok(isMelee(id) && WEAPONS[id].slot === 1 && !PRIMARIES.includes(id) && WEAPONS[id].cost === 0);
    assert.ok(WEAPON_COMBAT[id].range <= 3.6 && WEAPON_COMBAT[id].range >= 2.5, 'about 3 m');
    assert.equal(WEAPONS[id].mag, undefined, 'no ammo');
  }
  const avg = (id) => (WEAPON_COMBAT[id].dmg[0] + WEAPON_COMBAT[id].dmg[1]) / 2;
  for (const f of [avg, (id) => WEAPON_COMBAT[id].interval]) assert.ok(f(ids[0]) < f(ids[1]) && f(ids[1]) < f(ids[2]));
});

test('a melee weapon attacks within about 3 m while moving, always hits what it reaches, and not from farther', () => {
  const near = arena({ weapon: 'arcblade', gap: 2.2 });
  near.run(Math.ceil(3 * WEAPON_COMBAT.arcblade.interval * 20) + 4, true); // 3 swings' time, running the whole time
  const hits = near.attacks.filter((a) => a.a === near.p);
  assert.ok(hits.length >= 3, `swings while moving (${hits.length})`);
  for (const h of hits) assert.ok(h.r > 0 && h.n > 0 && h.source === 'guard');
  assert.equal(near.p.arsenal.ammo.arcblade, Infinity);

  const far = arena({ weapon: 'arcblade', gap: 6 });
  assert.equal(far.run(40), 0, 'out of its 3 m reach it cuts air');
  assert.equal(far.m.combat.canAttack(far.p, far.id(far.e)), 'range');

  const dealt = (weapon) => { const h = arena({ weapon, gap: 2.5 }); h.run(40); return h.attacks.find((a) => a.a === h.p).n; };
  assert.ok(dealt('breaker') > dealt('arcblade') && dealt('arcblade') > dealt('blade'), 'each unit hits harder than the one below');
});

// ---------------------------------------------------------------- Lunge (gap closer) and Stagger (stun)

test('Lunge: only with a melee weapon, closes the gap and swings, then recharges', () => {
  const r = arena({ weapon: 'carbine', gap: 12 });
  assert.ok(!r.m.actions.available(r.p).includes('melee.dash'), 'not for ranged weapons');
  assert.equal(r.m.actions.use(r.p, 'melee.dash', r.id(r.e)), 'unavailable');

  const { m, p, e, id, attacks, run } = arena({ weapon: 'arcblade', gap: 12 });
  assert.ok(m.actions.available(p).includes('melee.dash') && m.actions.available(p).includes('melee.stagger'));
  m.combat.setTarget(p, id(e));
  p.yaw = -Math.PI / 2;      // facing e
  const before = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
  assert.equal(m.actions.use(p, 'melee.dash', id(e)), null);
  const after = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
  assert.ok(before > 11 && after < 3, `from ${before.toFixed(1)} to ${after.toFixed(1)} m`);
  assert.equal(m.guard.of(p).swing?.kind, 'lunge');
  run(Math.ceil(UNIT_TIERS[1].swings.lunge.windup * 20) + 1, false, false);
  assert.ok(attacks.some((a) => a.a === p && a.w === 'arcblade' && a.r > 0), 'the blow lands after its windup');
  assert.equal(m.melee.stats.dashes, 1);
  m.guard.clear(p);
  m.time += ACTION_CONFIG.gcd + 0.1;
  assert.equal(m.actions.use(p, 'melee.dash', id(e)), 'cooldown');
  m.time += UNIT_TIERS[1].cooldowns['melee.dash'];
  assert.notEqual(m.actions.use(p, 'melee.dash', id(e)), 'cooldown');
});

test('Lunge refuses a target out of its reach', () => {
  const { m, p, e, id } = arena({ weapon: 'breaker', gap: 40 });
  m.combat.setTarget(p, id(e));
  assert.equal(m.actions.use(p, 'melee.dash', id(e)), 'range');
});

test('a stunned soldier cannot attack or use actions, moves at a crawl, and recovers; no chain stuns', () => {
  const { m, p, e, id, attacks } = arena({ weapon: 'breaker', gap: 2.4 });
  assert.equal(m.melee.stun(e, MELEE.stagger.stun.breaker, p), true);
  assert.equal(m.statsOf(e).speed, MELEE.stagger.speed, 'movement is nearly stopped through the speed stat');
  assert.equal(m.actions.use(e, 'melee.stagger', id(p)), 'stunned');
  // e (holding a pistol) cannot attack while stunned.
  e.arsenal.cur = 'pistol';
  const count = () => attacks.filter((a) => a.a === e).length;
  const k = count();
  assert.equal(shootAt(m, e, id(p)).err, 'stunned');
  for (let i = 0; i < 20; i++) { m.time += 0.05; e.lastUpdate = m.time; m.combat.tick(0.05); shootAt(m, e, id(p)); }
  assert.equal(count(), k, 'no attacks while stunned');
  assert.equal(m.melee.stun(e, 1), false, 'no second stun while immune');
  for (let i = 0; i < 60; i++) { m.time += 0.05; e.lastUpdate = m.time; m.combat.tick(0.05); m.tick(0); shootAt(m, e, id(p)); }
  assert.equal(m.melee.stunned(e), false, 'recovered');
  assert.ok(count() > k, 'attacking again');
});

test('the guard break stuns a creature; the Hive Tyrant is immune; walls and pets are not stunnable', () => {
  const { m, p, x0, z0, stand } = arena({ weapon: 'breaker' });
  const skit = m.aliens.spawn('skitter', x0 + 30, z0 + 30);
  skit.hp = skit.maxHp = 1e6;
  stand(p, x0 + 28, z0 + 30); p.yaw = -Math.PI / 2;
  assert.equal(m.guard.swing(p, 'heavy'), null);
  m.time += UNIT_TIERS[2].swings.heavy.windup; m.hook('afterMove', 0.05);
  assert.ok(skit.stunUntil > m.time);
  const tyr = m.aliens.spawn('tyrant', x0 + 40, z0 + 40);
  assert.ok(ALIENS.tyrant.stunImmune);
  assert.equal(m.melee.stun(tyr, 2), false);
  assert.equal(m.melee.stun({ id: 'w1', alive: true }, 2), false);
});

test('a stunned alien stops: it does not move or strike for the stun time', () => {
  const { m, p, x0, z0 } = arena({ weapon: 'pistol' });
  p.pos.x = x0; p.pos.z = z0;
  for (const q of m.aliens.list()) m.aliens.despawn(q); // only this one
  const a = m.aliens.spawn('skitter', x0 + 5, z0);
  a.ai.tp = p; a.ai.thinkAt = 0;
  assert.equal(m.melee.stun(a, 3), true);
  const hp0 = p.hp, x1 = a.pos.x;
  for (let i = 0; i < 40; i++) m.tick(0.05);
  assert.equal(p.hp, hp0, 'no damage from a stunned skitter');
  assert.ok(Math.abs(a.pos.x - x1) < 1.5, 'it barely moved');
});

// ---------------------------------------------------------------- aliens that shoot

test('spitters spit only after standing still', () => {
  const { m, p, x0, z0, stand } = arena({ weapon: 'pistol' });
  stand(p, x0, z0);
  p.hp = p.maxHp = 1e9;
  for (const q of m.aliens.list()) m.aliens.despawn(q); // only this one
  const a = m.aliens.spawn('spitter', x0 + 22, z0);
  a.ai.tp = p; a.ai.thinkAt = 0;
  const spits = [], real = m.broadcast.bind(m);
  m.broadcast = (msg, f) => { if (msg.t === 'alienatk' && msg.kind === 'spit' && msg.id === a.id) spits.push({ speed: Math.hypot(a.vel.x, a.vel.z), still: m.time - (a.moveAt ?? -9) }); return real(msg, f); };
  for (let i = 0; i < 600; i++) { m.tick(0.05); p.hp = p.maxHp; stand(p, x0, z0); }
  assert.ok(spits.length >= 3, `it spat ${spits.length} times`);
  for (const s of spits) assert.ok(s.speed <= COMBAT.movingSpeed + 1e-6 && s.still >= ALIENS.spitter.spit.settle - 1e-6, `spat at speed ${s.speed.toFixed(2)}, still for ${s.still.toFixed(2)} s`);
});

// ---------------------------------------------------------------- professions

test('professions: the tank is better with melee weapons, the Deadeye with ranged ones', () => {
  const { m, p, e, id } = arena({ weapon: 'arcblade', gap: 20 });
  const info = (weapon) => ({ weapon, source: 'aim', dmg: [10, 10], dmgMul: 1, arMul: 1, critAdd: 0 });
  const mul = (prof, weapon) => { p.prof = prof; const out = m.reduce('modifyAttack', info(weapon), p, id(e)); return out.dmgMul / AIM.damageBonus; };
  // At 20 m no distance bonus applies for the tank; the Deadeye's far bonus starts at 30 m.
  assert.ok(Math.abs(mul('aegis', 'arcblade') - PROFESSIONS.aegis.attack.melee.dmgMul) < 1e-9);
  assert.ok(Math.abs(mul('aegis', 'carbine') - 1) < 1e-9);
  assert.ok(Math.abs(mul('ravager', 'arcblade') - 1) < 1e-9, 'a Ravager has no weapon bonus');
  assert.ok(Math.abs(mul('deadeye', 'rail') - PROFESSIONS.deadeye.attack.ranged.dmgMul) < 1e-9);
  assert.ok(Math.abs(mul('deadeye', 'arcblade') - 1) < 1e-9);
});

// ---------------------------------------------------------------- bots

test('bots: melee fighters buy the best unit and no gun, by style or profession; others buy a gun first', () => {
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ settings: { extras: false, opening: false }, seed: 7, soldiers: 5, systems: [...SYSTEMS] });
  const bots = [...m.players.values()].filter((p) => p.bot);
  const tech = new Set(['armory', 'nanolab', 'siege', 'hold2', 'hold3']);
  const saved = JSON.stringify(BOT_MELEE);
  try {
    BOT_MELEE.profShare = { aegis: 1, ravager: 0, deadeye: 0, herald: 0, lifewright: 0 };
    BOT_MELEE.styleShare = {};
    BOT_MELEE.ramShare = {}; // the Breach Ram carriers have their own test (breach-ram.test.js)
    let melee = 0, other = 0;
    for (const p of bots) {
      const want = p.prof === 'aegis';
      assert.equal(p.bot.wantsMelee(), want, `${p.prof}`);
      const l = p.bot.chooseLoadout(tech, 1000);
      if (want) { assert.deepEqual([l.unit, l.primary], [3, null], p.prof); melee++; } else { assert.ok(l.primary && !isMelee(l.primary)); other++; }
      // Without the armory there is nothing to buy: the first unit for everyone.
      const bare = p.bot.chooseLoadout(new Set(), 1000);
      assert.deepEqual([bare.unit, bare.primary], [1, null]);
      // Too poor for the top unit, rich enough for the second.
      if (want) assert.equal(p.bot.chooseLoadout(tech, UNIT_TIERS[1].cost + DEFAULT_LOADOUT.unitReserve).unit, 2);
    }
    assert.ok(melee >= 1 && other >= 1, 'the sample has both kinds');
  } finally { Object.assign(BOT_MELEE, JSON.parse(saved)); }
});

test('bots with a melee weapon close in and swing; melee bots use Lunge and Stagger', () => {
  const saved = JSON.stringify(BOT_MELEE);
  try {
    BOT_MELEE.styleShare = { rifleman: 1, breacher: 1, marksman: 1, sapper: 1, medic: 1 };
    BOT_MELEE.profShare = {};
    // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
    const m = new Match({ settings: { opening: false }, seed: 7, soldiers: 5, systems: [...SYSTEMS] });
    for (let i = 0; i < 20 * 60 * 6; i++) m.tick(0.05);
    assert.ok(m.combat.stats.meleeSwings > 20, `swings ${m.combat.stats.meleeSwings}`);
    assert.ok(m.combat.stats.meleeHits > 5, `hits ${m.combat.stats.meleeHits}`);
    const used = {};
    for (const p of m.players.values()) for (const [k, n] of Object.entries(p.bot?.used ?? {})) used[k] = (used[k] ?? 0) + n;
    assert.ok((used['melee.stagger'] ?? 0) + (used['melee.dash'] ?? 0) > 0, JSON.stringify(used));
  } finally { Object.assign(BOT_MELEE, JSON.parse(saved)); }
});
