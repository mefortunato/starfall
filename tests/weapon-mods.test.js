// Weapon mods and the remaining item effects: each effect's main rule, and that a mod does
// nothing while its weapon is not in hand. Attacks go through the auto-attack (tab-target combat, C.1);
// a test system makes every roll hit and crits are off, so damage is the weapon's range times the mods.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, WEAPONS, PROJECTILES } from '../shared/game/data.js';
import { COMBAT, WEAPON_COMBAT } from '../shared/game/combat-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { makeItem, EFFECTS, IMPLANT_TRIM } from '../shared/game/items.js';
import { makeArsenal, consume, canFire } from '../shared/game/arsenal.js';
import { attackPlan, weaponFx, prepareShot } from '../shared/game/systems/weapon-mods.js';
COMBAT.pvpDamage = 1; // these tests assert raw damage numbers

COMBAT.critBase = 0; // damage tests: no random crits (this file runs in its own process)

const sureHit = () => ({ id: 'sureHit', modifyAttack: (info) => ({ ...info, noMiss: true }) });
const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };

/**
 * One human soldier (team 0, standing still on flat ground) holding all weapons, wearing `gear`
 * (base ids or [base, tier, traits]), with `foes` enemy soldiers in a row along +x from `gap` m
 * (every 6 m) and `friends` wounded allies beside them. Bots are frozen in place.
 */
function scene({ gear = [], foes = 1, friends = 0, gap = 10, weapon = 'carbine' } = {}) {
  const attacks = [];
  const probe = () => ({ id: 'probe', onAttack: (a, id, result, info) => attacks.push({ id, ...result, w: info.weapon }) });
  const m = new Match({ seed: 9, soldiers: 4, systems: [...SYSTEMS, sureHit, probe], settings: { outposts: false } });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race: 'terran', team: 0, role: 'soldier' });
  const p = c.player;
  tick(m, MATCH.firstSpawnTime * 20 + 10);
  const flat = (x0, z0) => [0, 6, 12, 18, 24, 30, 36].every((d) => Math.abs(m.terrain.heightAt(x0 + d, z0) - m.terrain.heightAt(x0, z0)) < 0.15);
  let x0 = 0, z0 = 0;
  search: for (let z = -150; z <= 150; z += 10) for (let x = -150; x <= 150; x += 10) if (flat(x, z)) { x0 = x; z0 = z; break search; }
  const y = m.terrain.heightAt(x0, z0) + 0.2;
  const stand = (q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = y; q.vel.x = q.vel.z = 0; q.spawnedAt = -99; q.bot = null; };
  const others = [...m.players.values()].filter((q) => q !== p && q.role === 'soldier');
  const enemies = others.filter((q) => q.team === 1).slice(0, foes);
  const allies = others.filter((q) => q.team === 0).slice(0, friends);
  for (const q of [...enemies, ...allies]) { m.spawn(q); q.hp = q.maxHp = 1000; }
  stand(p, x0, z0);
  p.arsenal = makeArsenal({ primary: weapon === 'grenade' || weapon === 'mender' ? 'carbine' : weapon, mender: true, grenades: true }, m.statsOf(p));
  p.arsenal.items.push(...['carbine', 'scatter', 'rail', 'launcher'].filter((w) => !p.arsenal.items.includes(w)));
  for (const w of p.arsenal.items) p.arsenal.ammo[w] = WEAPONS[w].count ?? WEAPONS[w].mag ?? Infinity;
  p.client = c;
  p.arsenal.cur = weapon;
  enemies.forEach((q, i) => stand(q, x0 + gap + i * 6, z0));
  allies.forEach((q, i) => { stand(q, x0 + 3 + i * 4, z0 + 2); q.hp = q.maxHp - 60; });
  for (const g of gear) {
    const [base, tier = 1, traits = []] = Array.isArray(g) ? g : [g];
    assert.ok(m.inventory.give(p, m.inventory.newItem(makeItem(base, tier, traits)), { equip: true }), `equip ${base}`);
  }
  m.refreshStats(p);
  const o = [x0, y + 1.2, z0];
  const hold = (w) => { p.arsenal.cur = w; m.refreshStats(p); };
  /** Runs one auto-attack pass at time t on `who` (default the first enemy); returns the attack made, or null. */
  const fireAt = (t, who = enemies[0]) => {
    const n = attacks.length;
    m.time = t;
    p.arsenal.reloading = null;
    m.combat.setTarget(p, m.combat.idOf(who));
    m.combat.setAttack(p, true);
    m.combat.tick(0.05);
    return attacks.length > n ? attacks[attacks.length - 1] : null;
  };
  const ready = () => { m.time = Math.max(m.time, p.arsenal.nextFire) + 0.001; };
  /** Attacks `who` as soon as the weapon is ready. */
  const fire = (who = enemies[0]) => { ready(); return fireAt(m.time, who); };
  return { m, p, c, got, enemies, allies, o, y, x0, z0, fire, fireAt, hold, ready, attacks, sys: m.systems.find((s) => s.id === 'weapon-mods') };
}
const lost = (q) => q.maxHp - q.hp;
/** Damage range of a weapon's attack times a multiplier: [lo, hi]. */
const span = (w, mul = 1) => WEAPON_COMBAT[w].dmg.map((v) => v * mul);
const within = (v, [lo, hi]) => v >= lo - 1e-6 && v <= hi + 1e-6;

test('the system is registered and does nothing without gear', () => {
  const { m, p, enemies, fire } = scene({ weapon: 'scatter' });
  assert.ok(m.systems.some((s) => s.id === 'weapon-mods'));
  assert.ok(fire());
  assert.ok(within(lost(enemies[0]), span('scatter')), `scatter hit for ${lost(enemies[0])}`);
  assert.equal(p.arsenal.fireMode ?? null, null);
});

test('burst: bursts of 3 with a pause, better AR and more damage, only with the carbine in hand', () => {
  const { m, p, fire, hold, enemies } = scene({ gear: ['mod.burst'], weapon: 'carbine' });
  assert.equal(m.statsOf(p).spread, 0.6);
  assert.equal(m.statsOf(p).dmgPlayers, 1.15);
  const a = p.arsenal;
  assert.ok(fire());
  assert.equal(a.fireMode.burst, EFFECTS.burst.params.rounds);
  const times = [m.time];
  // Rounds 2 and 3 follow at the normal (slowed) rate; the pause comes after round 3.
  assert.ok(fire()); times.push(m.time);
  const beforeThird = a.nextFire;
  assert.ok(fire()); times.push(m.time);
  const interval = WEAPON_COMBAT.carbine.interval / 0.75;
  assert.ok(Math.abs(beforeThird - times[1] - interval) < 2e-3, 'inside a burst: plain cadence');
  assert.ok(a.nextFire - times[2] > interval + 0.2, 'after the third round: an extra pause');
  assert.ok(a.nextFire - times[2] < interval + 0.3);
  assert.ok(lost(enemies[0]) > 0);
  // Holding another weapon: no burst, stock stats.
  hold('scatter');
  assert.equal(m.statsOf(p).spread, 1);
  assert.ok(fire());
  assert.equal(a.fireMode, null);
});

test('burst cadence is shared arsenal code (every consumer of the arsenal agrees)', () => {
  const fx = weaponFx([makeItem('mod.burst', 1)], 'carbine');
  const a = makeArsenal({ primary: 'carbine', mender: false, grenades: false });
  let now = 0;
  const times = [];
  for (let i = 0; i < 7; i++) {
    now = Math.max(now, a.nextFire);
    assert.ok(canFire(a, now));
    prepareShot(a, fx, now);
    consume(a, now);
    times.push(now);
  }
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const plain = WEAPON_COMBAT.carbine.interval;
  assert.ok(gaps[2] > plain + 0.2 && gaps[5] > plain + 0.2, 'a pause after rounds 3 and 6');
  assert.ok(Math.abs(gaps[0] - plain) < 1e-9 && Math.abs(gaps[3] - plain) < 1e-9);
  // Without the mod nothing changes.
  const b = makeArsenal({ primary: 'carbine', mender: false, grenades: false });
  prepareShot(b, weaponFx([makeItem('mod.burst', 1)], 'scatter'), 0);
  assert.equal(b.fireMode ?? null, null);
});

test('slug: one hard-hitting slug with better AR; nothing with the carbine in hand', () => {
  const { enemies, fire, hold, p, sys, m } = scene({ gear: ['mod.slug'], weapon: 'scatter' });
  const fx = weaponFx(m.inventory.equipped(p), 'scatter');
  const plan = attackPlan(fx, 'scatter');
  const [lo, hi] = WEAPON_COMBAT.scatter.dmg;
  assert.ok(Math.abs(plan.dmgMul * (lo + hi) / 2 - EFFECTS.slug.params.range * 0 - fx.slug) < 1e-6, 'average attack = the slug damage');
  assert.ok(plan.arMul > 1, 'slugs are accurate');
  assert.ok(fire());
  assert.ok(within(lost(enemies[0]), span('scatter', plan.dmgMul)), `slug hit for ${lost(enemies[0])}`);
  const info = { weapon: 'scatter', source: 'auto', dmg: [lo, hi], dmgMul: 1, arMul: 1, critAdd: 0, noMiss: false };
  assert.ok(sys.modifyAttack(info, p).arMul > 1);
  hold('carbine');
  const plain = sys.modifyAttack({ ...info, weapon: 'carbine' }, p);
  assert.equal(plain.dmgMul, 1);
  assert.equal(plain.arMul, 1);
});

test('pelletDelta: Choke Flare takes a pellet away: less damage per attack, tighter AR bonus', () => {
  const { enemies, fire, m, p } = scene({ gear: ['mod.choke'], weapon: 'scatter' });
  const plan = attackPlan(weaponFx(m.inventory.equipped(p), 'scatter'), 'scatter');
  assert.ok(Math.abs(plan.dmgMul - 8 / 9) < 1e-9);
  assert.equal(m.statsOf(p).spread, 0.7);
  assert.ok(fire());
  assert.ok(within(lost(enemies[0]), span('scatter', 8 / 9)));
});

test('pierce: accepted but deferred to C.2 (no body to pass through under rolls): the rail hits only its target', () => {
  const withMod = scene({ gear: ['mod.pierce'], weapon: 'rail', foes: 2 });
  assert.equal(weaponFx(withMod.m.inventory.equipped(withMod.p), 'rail').pierce, 1);
  assert.ok(withMod.fire());
  assert.ok(within(lost(withMod.enemies[0]), span('rail')));
  assert.equal(lost(withMod.enemies[1]), 0);
});

test('overcharge: damage grows with how long the rail has been ready; a full charge overheats', () => {
  const { m, p, enemies, fireAt } = scene({ gear: ['mod.overcharge'], weapon: 'rail' });
  const { chargeTime, overheat } = EFFECTS.overcharge.params;
  const interval = WEAPON_COMBAT.rail.interval / m.statsOf(p).fireRate;
  // Exactly on cooldown: no charge, no bonus.
  p.arsenal.nextFire = m.time + 1;
  assert.ok(fireAt(p.arsenal.nextFire));
  assert.equal(p.arsenal.charge, 0);
  assert.ok(within(lost(enemies[0]), span('rail')), 'no charge, no bonus');
  // Half charged.
  enemies[0].hp = enemies[0].maxHp;
  assert.ok(fireAt(p.arsenal.nextFire + chargeTime / 2));
  assert.ok(Math.abs(p.arsenal.charge - 0.5) < 1e-9);
  assert.ok(within(lost(enemies[0]), span('rail', 1.3)), `+30% at half charge, got ${lost(enemies[0])}`);
  // Fully charged: +60%, then the weapon is held for the overheat time on top of its cooldown.
  enemies[0].hp = enemies[0].maxHp;
  const t = p.arsenal.nextFire + chargeTime * 2;
  assert.ok(fireAt(t));
  assert.ok(within(lost(enemies[0]), span('rail', 1.6)));
  assert.ok(lost(enemies[0]) > 70 * 1.3, 'more than a half-charged minimum');
  assert.ok(Math.abs(p.arsenal.nextFire - (t - 0.05 + interval + overheat)) < 1e-6, 'cooldown plus overheat');
});

test('overcharge does nothing with another weapon in hand', () => {
  const { p, enemies, fire } = scene({ gear: ['mod.overcharge'], weapon: 'carbine' });
  p.arsenal.nextFire = -100; // long ready
  assert.ok(fire());
  assert.equal(p.arsenal.charge, 0);
  assert.ok(within(lost(enemies[0]), span('carbine')));
});

test('cluster: a rocket explosion is followed by bomblets', () => {
  const run = (gear) => {
    const s = scene({ gear, weapon: 'launcher', gap: 14 });
    const pr = s.m.launch('rocket', [s.x0 + 14, s.y + 1, s.z0], [0, 0, 0], 0, s.p.id, null);
    s.m.explode(pr, [s.x0 + 14, s.y + 0.5, s.z0]);
    return { ...s, booms: s.got.filter((g) => g.t === 'boom' && g.id === 0) };
  };
  const plain = run([]), cluster = run(['mod.cluster']);
  assert.equal(plain.booms.length, 0);
  assert.equal(cluster.booms.length, 4);
  assert.ok(lost(cluster.enemies[0]) > lost(plain.enemies[0]), 'bomblets add damage');
  // Bomblet damage is the share of the rocket's, per bomblet.
  const share = EFFECTS.cluster.params.bombletDmgShare;
  assert.ok(lost(cluster.enemies[0]) <= lost(plain.enemies[0]) + 4 * PROJECTILES.rocket.dmg * share + 1e-6);
  // Carrying the mod without a launcher shot does nothing.
  const none = scene({ gear: ['mod.cluster'], weapon: 'carbine' });
  none.fire();
  assert.equal(none.got.filter((g) => g.t === 'boom' && g.id === 0).length, 0);
});

test('cluster also works for a launcher attack made by the auto-attack', () => {
  const s = scene({ gear: ['mod.cluster'], weapon: 'launcher', gap: 14 });
  assert.ok(s.fire());
  s.m.combat.setAttack(s.p, false); // one rocket
  tick(s.m, 40);
  assert.equal(s.got.filter((g) => g.t === 'boom' && g.id === 0).length, 4, 'four bomblets after the rocket');
});

test('sticky: grenades stick to a soldier and blow on the fuse; plain ones explode on contact', () => {
  const throwAt = (gear) => {
    const s = scene({ gear, weapon: 'grenade', gap: 8 });
    const e = s.enemies[0];
    s.m.launch('grenade', [s.x0 + 1, s.y + 1.6, s.z0], [24, 3, 0], 0, s.p.id, null);
    tick(s.m, 8);
    return { ...s, e };
  };
  const plain = throwAt([]);
  assert.equal(plain.m.projectiles.size, 0, 'exploded on impact');
  assert.ok(lost(plain.e) > 0);
  const sticky = throwAt(['mod.sticky']);
  const pr = [...sticky.m.projectiles.values()][0];
  assert.ok(pr?.stuck, 'stuck to the soldier');
  assert.equal(lost(sticky.e), 0);
  // It rides along with the soldier.
  sticky.e.pos.x += 5;
  tick(sticky.m, 1);
  assert.ok(Math.abs(pr.pos[0] - sticky.e.pos.x) < 1.5);
  tick(sticky.m, 40);
  assert.equal(sticky.m.projectiles.size, 0);
  assert.ok(lost(sticky.e) > 0, 'fuse blast hurts the carrier');
});

test('sticky sticks to the ground instead of bouncing', () => {
  const s = scene({ gear: ['mod.sticky'], weapon: 'grenade', foes: 0 });
  s.m.launch('grenade', [s.x0, s.y + 1.6, s.z0], [10, 6, 0], 0, s.p.id, null);
  tick(s.m, 30);
  const pr = [...s.m.projectiles.values()][0];
  assert.ok(pr.stuck);
  const at = [...pr.pos];
  tick(s.m, 5);
  assert.deepEqual(pr.pos, at);
});

test('chainHeal: the mender beam also heals a second nearby ally at the effect share', () => {
  const s = scene({ gear: ['mod.chain'], weapon: 'mender', friends: 2, foes: 0 });
  const [a, b] = s.allies;
  // Healer mends ally a (4 m away); b stands within 6 m of a.
  a.pos.x = s.x0 + 4; a.pos.z = s.z0; b.pos.x = s.x0 + 4; b.pos.z = s.z0 + 4;
  s.hold('mender');
  const before = [a.hp, b.hp];
  assert.ok(s.fire(a));
  const healed = a.hp - before[0];
  assert.ok(healed > 0);
  assert.ok(Math.abs((b.hp - before[1]) - healed * 0.5) < 1e-6, 'half strength on the second target');
  // Out of range of the target: no chain.
  b.pos.z = s.z0 + 40; b.hp = before[1];
  s.fire(a);
  assert.equal(b.hp, before[1]);
  // The mod fits the mender only.
  assert.equal(weaponFx(s.m.inventory.equipped(s.p), 'carbine').chainHeal, undefined);
  assert.equal(weaponFx(s.m.inventory.equipped(s.p), 'mender').chainHeal, 0.5);
});

test('healerReturn: Mender Link returns a share of the heal to the healer', () => {
  const s = scene({ gear: ['implant.mender'], weapon: 'mender', friends: 1, foes: 0 });
  const [a] = s.allies;
  a.pos.x = s.x0 + 4; a.pos.z = s.z0;
  s.hold('mender');
  s.p.hp = s.p.maxHp - 50;
  const mine = s.p.hp, theirs = a.hp;
  assert.ok(s.fire(a));
  const healed = a.hp - theirs;
  assert.ok(healed > 0);
  assert.ok(Math.abs((s.p.hp - mine) - healed * 0.2 * IMPLANT_TRIM) < 1e-6);
});

test('selfExplosiveDmg: less damage from your own grenade and rocket, none off other damage', () => {
  const selfHit = (gear, weapon = 'grenade') => {
    const s = scene({ gear, weapon, foes: 0 });
    s.p.hp = s.p.maxHp = 1000;
    s.p.spawnedAt = -99;
    s.m.blast([s.p.pos.x + 1, s.p.pos.y + 0.5, s.p.pos.z], PROJECTILES[weapon === 'grenade' ? 'grenade' : 'rocket'], { team: 0, owner: s.p, weapon });
    return s.p.maxHp - s.p.hp;
  };
  const sapperSet = ['head', 'shoulders', 'chest', 'hands', 'legs', 'feet'].map((p) => `armor.sapper.${p}`);
  const plain = selfHit([]), coat = selfHit(sapperSet);
  assert.ok(plain > 0);
  assert.ok(Math.abs(coat - plain * (1 - 0.4)) < 1e-6, `${coat} vs ${plain}`);
  assert.ok(Math.abs(selfHit(sapperSet, 'launcher') - selfHit([], 'launcher') * 0.6) < 1e-6);
  // Enemy damage is untouched.
  const s = scene({ gear: sapperSet, foes: 1 });
  s.p.hp = s.p.maxHp = 1000;
  const hp = s.p.hp;
  s.m.damagePlayer(s.p, 100, s.enemies[0], 'rail');
  assert.equal(hp - s.p.hp, 100);
});

test('headshot: accepted but deferred to C.2 (no hit locations under rolls): damage is unchanged', () => {
  const trait = [{ id: 'headshot', roll: 1 }];
  const s = scene({ gear: [['implant.optic', 1, trait]], weapon: 'rail' });
  const fx = weaponFx(s.m.inventory.equipped(s.p), 'rail');
  assert.ok(fx.headshot > 0);
  assert.ok(s.fire());
  assert.ok(within(lost(s.enemies[0]), span('rail')), `rail hit for ${lost(s.enemies[0])}`);
});

test('steadySpread: more AR for the carbine and rail while still, not other weapons or while moving', () => {
  const s = scene({ gear: ['implant.optic'], weapon: 'carbine' });
  const fx = weaponFx(s.m.inventory.equipped(s.p), 'carbine');
  const want = 0.3 * IMPLANT_TRIM;
  assert.ok(Math.abs(fx.steadySpread - want) < 1e-9);
  assert.equal(attackPlan(fx, 'carbine', false).arMul, 1);
  assert.ok(Math.abs(attackPlan(fx, 'carbine', true).arMul - 1 / (1 - want)) < 1e-9);
  assert.ok(Math.abs(attackPlan(fx, 'rail', true).arMul - 1 / (1 - want)) < 1e-9);
  assert.equal(attackPlan(fx, 'scatter', true).arMul, 1, 'only the carbine and the rail');
  assert.equal(attackPlan({}, 'carbine', true).arMul, 1);
  // Through the hook: standing still versus running.
  const info = { weapon: 'carbine', source: 'auto', dmg: [9, 13], dmgMul: 1, arMul: 1, critAdd: 0, noMiss: false };
  assert.ok(s.sys.modifyAttack(info, s.p).arMul > 1);
  s.p.vel.x = 8;
  assert.equal(s.sys.modifyAttack(info, s.p).arMul, 1);
});

test('noSprint: gear that forbids sprinting stops bots from sprinting', () => {
  const s = scene({ gear: [['implant.optic', 1, [{ id: 'juggernaut', roll: 0.5 }]]], foes: 1 });
  assert.equal(s.sys.canSprint(true, s.p), false);
  assert.equal(scene({ foes: 0 }).sys.canSprint(true, scene({ foes: 0 }).p), true);
});

test('no gear, no change: attacks and damage match the data', () => {
  const s = scene({ weapon: 'carbine' });
  assert.ok(s.fire());
  assert.ok(within(lost(s.enemies[0]), span('carbine')));
});
