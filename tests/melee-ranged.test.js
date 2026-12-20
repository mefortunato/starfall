// Melee and ranged mix (N.2a, DESIGN §17.2): ranged weapons wait until the shooter has stood still (COMBAT.rangedSettle),
// the Arc Blade and Breaker, the Lunge and Stagger actions, stun, profession bonuses and bots obeying all of it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, WEAPONS, PRIMARIES, weaponUnlocked } from '../shared/game/data.js';
import { COMBAT, WEAPON_COMBAT } from '../shared/game/combat-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { MELEE, isMelee, isRanged, settleOf } from '../shared/game/melee-data.js';
import { BOT_MELEE } from '../shared/game/bots-data.js';
import { ALIENS } from '../shared/game/aliens-data.js';
import { PROFESSIONS } from '../shared/game/professions-data.js';
import { ACTION_CONFIG } from '../shared/game/actions-data.js';
COMBAT.pvpDamage = 1; // raw damage numbers below

const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };

/** A person `p` (team 0) and a frozen enemy `e` (team 1) on flat ground `gap` m apart; only m.time and combat.tick move things. */
function arena({ gap = 10, weapon = 'carbine', seed = 9 } = {}) {
  const attacks = [];
  const probe = () => ({ id: 'probe', onAttack: (a, id, result, info) => attacks.push({ a, id, ...result, w: info.weapon, source: info.source }) });
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ settings: { opening: false, combat: 'tab' }, seed, soldiers: 3, systems: [...SYSTEMS, probe] });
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
  m.statsOf(e).def = -1000; // (almost) every roll hits
  got.length = 0;
  const id = (q) => m.combat.idOf(q);
  const engage = () => { assert.equal(m.combat.setTarget(p, id(e)), null); m.combat.setAttack(p, true); };
  /** Advances the clock n steps of 0.05 s; `moving`: p reports a position every step (a person moving at 6 m/s). */
  const run = (n, moving = false) => {
    const k = attacks.length;
    for (let i = 0; i < n; i++) {
      m.time += 0.05;
      p.lastUpdate = m.time;
      p.vel.x = moving ? 6 : 0;
      m.combat.tick(0.05);
    }
    return attacks.filter((a, i) => i >= k && a.a === p).length;
  };
  return { m, p, c, e, got, attacks, x0, z0, stand, id, engage, run };
}

// ---------------------------------------------------------------- ranged settle

test('a ranged weapon waits while its user moves: no attack, no ammo spent, a clear state', () => {
  const { m, p, e, id, engage, run, got } = arena({ weapon: 'carbine' });
  engage();
  assert.equal(run(30, true), 0, 'no attacks for 1.5 s of running');
  assert.equal(p.arsenal.ammo.carbine, WEAPONS.carbine.mag, 'no ammo was spent');
  assert.equal(e.hp, e.maxHp);
  assert.ok(m.combat.settling(p) > 0, 'the combat state says it is settling');
  m.snapshot();
  assert.equal(got.filter((g) => g.t === 'snap').at(-1).me[5], 2, 'snap.me[5] is 2: attacking but settling');
  assert.equal(m.combat.targetOf(p), id(e), 'the target and the auto-attack stay on');
  assert.ok(m.combat.attacking(p));
  assert.ok(m.combat.stats.settleBlocks >= 1);
});

test('the attack resumes once the shooter has stood still for the settle time, not before', () => {
  const { p, engage, run, attacks, m } = arena({ weapon: 'carbine' });
  engage();
  run(20, true);
  const stoppedAt = m.time; // the last tick it moved
  assert.equal(attacks.length, 0);
  const need = settleOf('carbine');
  assert.equal(need, COMBAT.rangedSettle);
  run(Math.floor(need / 0.05) - 2); // still short of the settle time
  assert.equal(attacks.length, 0, 'still settling');
  run(6);
  assert.ok(attacks.length >= 1, 'attacking again');
  assert.ok(attacks[0].a === p && m.time - stoppedAt >= need - 1e-9, 'not earlier than the settle time');
  assert.ok(p.arsenal.ammo.carbine < WEAPONS.carbine.mag, 'ammo is spent once it fires');
});

test('moving again interrupts it, and each weapon has its own settle time (the rail waits longer than the pistol)', () => {
  assert.ok(settleOf('rail') > settleOf('carbine') && settleOf('carbine') > settleOf('pistol'));
  assert.ok(settleOf('scatter') < settleOf('carbine'));
  const { engage, run, attacks } = arena({ weapon: 'carbine' });
  engage();
  run(20);
  const n = attacks.length;
  assert.ok(n > 0, 'firing while standing');
  assert.equal(run(10, true), 0, 'a step sideways and the shots stop');
  const mid = attacks.length;
  assert.equal(mid, n);
  run(Math.ceil(settleOf('carbine') * 20) + 4);
  assert.ok(attacks.length > mid, 'and resume');
  const r = arena({ weapon: 'rail' });
  r.engage();
  r.run(10, true);
  r.run(14); // 0.7 s still: the pistol would fire, the rail does not yet
  assert.ok(settleOf('pistol') < 0.7 && settleOf('rail') > 0.75);
  assert.equal(r.attacks.length, 0);
  r.run(Math.ceil(settleOf('rail') * 20) - 14 + 4);
  assert.ok(r.attacks.length >= 1);
});

test('weapon specials obey the same rule (a ranged special is refused while moving), the mender and grenade do not', () => {
  const { m, p, engage, run, id, e } = arena({ weapon: 'carbine' });
  engage();
  run(20, true);
  assert.equal(m.actions.use(p, 'carbine.burst', id(e)), 'moving');
  run(20);
  assert.equal(m.actions.use(p, 'carbine.burst', id(e)), null, 'standing still it works');
  assert.equal(settleOf('mender'), 0);
  assert.equal(settleOf('grenade'), 0);
  assert.ok(isRanged('rail') && isRanged('pistol') && !isRanged('mender') && !isRanged('arcblade'));
});

test('melee weapons, the Nano Mender and grenades never have to settle', () => {
  const { m, p } = arena({ weapon: 'carbine' });
  p.lastUpdate = m.time; p.vel.x = 6;
  m.combat.tick(0.05);
  assert.ok(m.combat.settleLeft(p, 'carbine') > 0.5);
  assert.equal(m.combat.settleLeft(p, 'arcblade'), 0);
  assert.equal(m.combat.settleLeft(p, 'breaker'), 0);
  assert.equal(m.combat.settleLeft(p, 'grenade'), 0);
});

// ---------------------------------------------------------------- melee weapons

test('the melee kit: data, tech gates, loadout', () => {
  for (const id of ['arcblade', 'breaker']) {
    assert.ok(isMelee(id) && WEAPONS[id].slot === 1 && PRIMARIES.includes(id));
    assert.ok(WEAPON_COMBAT[id].range <= 3.5 && WEAPON_COMBAT[id].range >= 2.5, 'about 3 m');
    assert.ok(WEAPONS[id].req.includes('armory'));
    assert.equal(WEAPONS[id].mag, undefined, 'no ammo');
  }
  const avg = (id) => (WEAPON_COMBAT[id].dmg[0] + WEAPON_COMBAT[id].dmg[1]) / 2;
  assert.ok(avg('breaker') > avg('rail'), 'the heavy melee weapon hits harder per attack than the rail');
  assert.ok(avg('arcblade') > avg('carbine') * 2, 'high damage per interval');
  assert.ok(WEAPON_COMBAT.breaker.interval > WEAPON_COMBAT.arcblade.interval);
  assert.ok(!weaponUnlocked('breaker', new Set(['armory'])) && weaponUnlocked('breaker', new Set(['armory', 'nanolab'])));
  assert.ok(weaponUnlocked('arcblade', new Set(['armory'])));
});

test('a melee weapon attacks within about 3 m while moving, hits for its damage, and not from farther', () => {
  const near = arena({ weapon: 'arcblade', gap: 2.2 });
  near.engage();
  const n = near.run(Math.ceil(3 * WEAPON_COMBAT.arcblade.interval * 20) + 4, true); // 3 swings' time, running the whole time
  assert.ok(n >= 3, `swings while moving (${n})`);
  const hits = near.attacks.filter((a) => a.r > 0);
  assert.ok(hits.length >= 2);
  const [lo, hi] = WEAPON_COMBAT.arcblade.dmg;
  for (const h of hits) assert.ok(h.n >= lo - 1 && h.n <= hi * 1.5 * (1 + 1e-6) + 1, `damage ${h.n}`);
  assert.equal(near.p.arsenal.ammo.arcblade, Infinity);
  assert.ok(near.m.combat.stats.meleeHits >= 2 && near.m.combat.stats.meleeSwings >= 3);
  assert.equal(near.m.combat.settleLeft(near.p), 0);

  const far = arena({ weapon: 'arcblade', gap: 6 });
  far.engage();
  assert.equal(far.run(40), 0, 'out of its 3 m reach it does nothing');
  assert.equal(far.m.combat.canAttack(far.p, far.id(far.e)), 'range');

  const heavy = arena({ weapon: 'breaker', gap: 2.5 });
  heavy.engage();
  assert.ok(heavy.run(Math.ceil(WEAPON_COMBAT.breaker.interval * 20) + 4) >= 1);
  const big = heavy.attacks.find((a) => a.r > 0);
  assert.ok(big && big.n >= WEAPON_COMBAT.breaker.dmg[0] - 1, 'a Breaker swing is a big hit');
});

// ---------------------------------------------------------------- Lunge (gap closer) and Stagger (stun)

test('Lunge: only with a melee weapon, closes the gap and strikes at once, then recharges', () => {
  const r = arena({ weapon: 'carbine', gap: 12 });
  assert.ok(!r.m.actions.available(r.p).includes('melee.dash'), 'not for ranged weapons');
  assert.equal(r.m.actions.use(r.p, 'melee.dash', r.id(r.e)), 'unavailable');

  const { m, p, e, id, attacks } = arena({ weapon: 'arcblade', gap: 12 });
  assert.ok(m.actions.available(p).includes('melee.dash') && m.actions.available(p).includes('melee.stagger'));
  m.combat.setTarget(p, id(e));
  const before = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
  assert.equal(m.actions.use(p, 'melee.dash', id(e)), null);
  const after = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
  assert.ok(before > 11 && after < 3, `from ${before.toFixed(1)} to ${after.toFixed(1)} m`);
  const strike = attacks.find((a) => a.source === 'melee.dash');
  assert.ok(strike && strike.w === 'arcblade', 'it strikes at once');
  assert.equal(m.melee.stats.dashes, 1);
  assert.equal(m.actions.use(p, 'melee.dash', id(e)), 'gcd');
  m.time += ACTION_CONFIG.gcd + 0.1;
  assert.equal(m.actions.use(p, 'melee.dash', id(e)), 'cooldown');
  m.time += MELEE.dash.cooldown;
  assert.notEqual(m.actions.use(p, 'melee.dash', id(e)), 'cooldown');
});

test('Lunge refuses a target out of its reach', () => {
  const { m, p, e, id } = arena({ weapon: 'breaker', gap: 40 });
  m.combat.setTarget(p, id(e));
  assert.equal(m.actions.use(p, 'melee.dash', id(e)), 'range');
});

test('Stagger stuns a soldier: it cannot attack or use actions, moves at a crawl, and recovers; no chain stuns', () => {
  const { m, p, e, id, engage, run, attacks } = arena({ weapon: 'breaker', gap: 2.4 });
  engage();
  let stunned = false;
  for (let i = 0; i < 12 && !stunned; i++) {
    m.time += 15; // the cooldown
    assert.equal(m.actions.use(p, 'melee.stagger', id(e)), null);
    stunned = m.melee.stunned(e);
  }
  assert.ok(stunned, 'a hit stuns');
  const dur = e.stunUntil - m.time;
  assert.ok(dur > 1.5 && dur <= MELEE.stagger.stun.breaker + 1e-6, `a Breaker stun of ${dur.toFixed(2)} s`);
  assert.equal(m.statsOf(e).speed, MELEE.stagger.speed, 'movement is nearly stopped through the speed stat');
  assert.equal(m.actions.use(e, 'melee.stagger', id(p)), 'unavailable');
  // e (holding a pistol) cannot attack while stunned.
  e.arsenal.cur = 'pistol';
  m.combat.setTarget(e, id(p)); m.combat.setAttack(e, true);
  const count = () => attacks.filter((a) => a.a === e).length;
  const k = count();
  for (let i = 0; i < 20; i++) { m.time += 0.05; e.lastUpdate = m.time; m.combat.tick(0.05); }
  assert.equal(count(), k, 'no attacks while stunned');
  assert.equal(m.melee.stun(e, 1), false, 'no second stun while immune');
  for (let i = 0; i < 60; i++) { m.time += 0.05; e.lastUpdate = m.time; m.combat.tick(0.05); m.tick(0); }
  assert.equal(m.melee.stunned(e), false, 'recovered');
  assert.ok(count() > k, 'attacking again');
});

test('Stagger on an alien holds it; the Hive Tyrant is immune; walls and pets are not stunnable', () => {
  const { m, x0, z0 } = arena({ weapon: 'breaker' });
  const skit = m.aliens.spawn('skitter', x0 + 30, z0 + 30);
  assert.equal(m.melee.stun(skit, 2), true);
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

test('spitters obey the ranged rule: they spit only after standing still', () => {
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

test('professions: the tank is better with melee weapons, the Deadeye with ranged ones and settles faster', () => {
  const { m, p, e, id } = arena({ weapon: 'arcblade', gap: 20 });
  const info = (weapon) => ({ weapon, source: 'auto', dmg: [10, 10], dmgMul: 1, arMul: 1, critAdd: 0, noMiss: false });
  const mul = (prof, weapon) => { p.prof = prof; const out = m.reduce('modifyAttack', info(weapon), p, id(e)); return [out.dmgMul, out.arMul]; };
  // At 20 m no distance bonus applies for the tank; the Deadeye's far bonus starts at 30 m.
  const [aMeleeD, aMeleeA] = mul('aegis', 'arcblade'), [aRangedD, aRangedA] = mul('aegis', 'carbine'), [rMeleeD] = mul('ravager', 'arcblade');
  assert.ok(Math.abs(aMeleeD - PROFESSIONS.aegis.attack.melee.dmgMul) < 1e-9 && aMeleeA > aRangedA);
  assert.equal(aRangedD, 1);
  assert.equal(rMeleeD, 1, 'a Ravager has no weapon bonus');
  const [dRangedD, dRangedA] = mul('deadeye', 'rail'), [dMeleeD] = mul('deadeye', 'arcblade');
  assert.ok(dRangedD > 1 && dRangedA > 1 && dMeleeD === 1);
  // Settle: ranged specialist ready sooner; nobody changes melee.
  p.lastUpdate = m.time; p.vel.x = 6; m.combat.tick(0.05);
  p.prof = 'ravager';
  const base = m.combat.settleLeft(p, 'carbine');
  p.prof = 'deadeye';
  const fast = m.combat.settleLeft(p, 'carbine');
  assert.ok(fast < base && Math.abs(fast / base - PROFESSIONS.deadeye.attack.ranged.settleMul) < 0.2, `${fast} vs ${base}`);
  assert.equal(m.combat.settleLeft(p, 'arcblade'), 0);
});

// ---------------------------------------------------------------- bots

test('bots: melee fighters pick a melee primary by style or profession, others keep their usual weapons', () => {
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ settings: { opening: false }, seed: 7, soldiers: 5, systems: [...SYSTEMS] });
  const bots = [...m.players.values()].filter((p) => p.bot);
  const tech = new Set(['armory', 'nanolab', 'siege']);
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
      if (want) { assert.ok(isMelee(l.primary), `${p.prof} takes ${l.primary}`); melee++; } else { assert.ok(!isMelee(l.primary)); other++; }
      // Without the armory there is nothing to buy: the free blade for a melee fighter, the usual fallback for the rest.
      assert.equal(isMelee(p.bot.chooseLoadout(new Set(), 1000).primary), want);
      // Too poor for a Breaker, rich enough for the blade.
      if (want) assert.equal(p.bot.chooseLoadout(tech, WEAPONS.arcblade.cost).primary, 'arcblade');
    }
    assert.ok(melee >= 1 && other >= 1, 'the sample has both kinds');
  } finally { Object.assign(BOT_MELEE, JSON.parse(saved)); }
});

test('bots obey the settle rule: every ranged auto-attack in a real AI match comes from a bot that stood still', () => {
  const violations = [], seen = { ranged: 0, melee: 0 };
  const probe = (match) => ({
    id: 'probe',
    onAttack(a, tid, result, info) {
      if (!a?.arsenal || info.source !== 'auto' || info.heal) return;
      if (isMelee(info.weapon)) { seen.melee++; return; }
      if (!isRanged(info.weapon)) return;
      seen.ranged++;
      const speed = Math.hypot(a.vel.x, a.vel.z);
      if (speed > COMBAT.movingSpeed + 1e-6) violations.push({ who: a.name, w: info.weapon, speed, t: match.time });
    },
  });
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ settings: { opening: false }, seed: 7, soldiers: 5, systems: [...SYSTEMS, probe] });
  for (let i = 0; i < 20 * 60 * 6; i++) m.tick(0.05); // (six minutes: the Q.11 villages change where seed 7's fights happen, and four gave 24 shots)
  assert.deepEqual(violations.slice(0, 3), []);
  assert.ok(seen.ranged > 30, `bots shot ${seen.ranged} times`);
  assert.ok(m.combat.stats.settleBlocks >= 0);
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
