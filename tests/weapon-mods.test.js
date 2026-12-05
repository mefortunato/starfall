// Weapon mods and the remaining item effects: each effect's main rule, and that a mod does
// nothing while its weapon is not in hand.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, WEAPONS, PROJECTILES } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { makeItem, EFFECTS } from '../shared/game/items.js';
import { makeArsenal, consume, canFire, shotDirections } from '../shared/game/arsenal.js';
import { shotPlan, weaponFx, prepareShot } from '../shared/game/systems/weapon-mods.js';

const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };

/**
 * One human soldier (team 0, standing still on flat ground) holding all weapons, wearing `gear`
 * (base ids or [base, tier, traits]), with `foes` enemy soldiers in a row along +x from `gap` m
 * (every 6 m) and `friends` wounded allies beside them. Bots are frozen in place.
 */
function scene({ gear = [], foes = 1, friends = 0, gap = 10, weapon = 'carbine' } = {}) {
  const m = new Match({ seed: 9, soldiers: 4, systems: SYSTEMS });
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
  const ready = () => { m.time = Math.max(m.time, p.arsenal.nextFire) + 0.001; p.arsenal.reloading = null; };
  /** Fires along +x at the time the weapon is ready. Returns hp lost by enemy `i` (or the shot result). */
  const fire = (dirs = [[1, 0, 0]], at = o) => { ready(); return m.fire(p, at, dirs); };
  return { m, p, c, got, enemies, allies, o, y, x0, z0, fire, hold, ready, sys: m.systems.find((s) => s.id === 'weapon-mods') };
}
const lost = (q) => q.maxHp - q.hp;
const spread9 = (n = 9) => Array.from({ length: n }, () => [1, 0, 0]);

test('the system is registered and does nothing without gear', () => {
  const { m, p, enemies, fire } = scene({ weapon: 'scatter' });
  assert.ok(m.systems.some((s) => s.id === 'weapon-mods'));
  assert.ok(fire(spread9()));
  assert.equal(lost(enemies[0]), 9 * WEAPONS.scatter.dmg);
  assert.equal(p.arsenal.fireMode ?? null, null);
});

test('burst: bursts of 3 with a pause, tighter spread and more damage, only with the carbine in hand', () => {
  const { m, p, fire, hold, enemies } = scene({ gear: ['mod.burst'], weapon: 'carbine' });
  assert.equal(m.statsOf(p).spread, 0.6);
  assert.equal(m.statsOf(p).dmgPlayers, 1.15);
  const a = p.arsenal;
  const gap = () => { const t = a.nextFire; return t; };
  fire();
  assert.equal(a.fireMode.burst, EFFECTS.burst.params.rounds);
  const times = [m.time];
  // Rounds 2 and 3 follow at the normal (slowed) rate; the pause comes after round 3.
  fire(); times.push(m.time);
  const beforeThird = a.nextFire;
  fire(); times.push(m.time);
  const rate = 1 / (WEAPONS.carbine.rate * 0.75);
  assert.ok(Math.abs(beforeThird - times[1] - rate) < 1e-6, 'inside a burst: plain cadence');
  assert.ok(a.nextFire - times[2] > rate + 0.2, 'after the third round: an extra pause');
  assert.ok(a.nextFire - times[2] < rate + 0.3);
  assert.ok(lost(enemies[0]) > 0 && gap() > 0);
  // Holding another weapon: no burst, stock spread.
  hold('scatter');
  assert.equal(m.statsOf(p).spread, 1);
  fire(spread9());
  assert.equal(a.fireMode, null);
});

test('burst cadence is shared arsenal code (client prediction and server agree)', () => {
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
  const plain = 1 / WEAPONS.carbine.rate;
  assert.ok(gaps[2] > plain + 0.2 && gaps[5] > plain + 0.2, 'a pause after rounds 3 and 6');
  assert.ok(Math.abs(gaps[0] - plain) < 1e-9 && Math.abs(gaps[3] - plain) < 1e-9);
  // Without the mod nothing changes.
  const b = makeArsenal({ primary: 'carbine', mender: false, grenades: false });
  prepareShot(b, weaponFx([makeItem('mod.burst', 1)], 'scatter'), 0);
  assert.equal(b.fireMode ?? null, null);
});

test('slug: one accurate 55-damage slug instead of pellets; nothing with the carbine in hand', () => {
  const { enemies, fire, hold, p, sys, m } = scene({ gear: ['mod.slug'], weapon: 'scatter' });
  assert.ok(fire(spread9()));
  assert.equal(lost(enemies[0]), 55, 'the slug alone (nine pellets were sent, one counts)');
  const shot = sys.modifyShot({ dirs: spread9(), dmg: 9, range: 45, headshot: 1, pierce: 0 }, p, 'scatter');
  assert.equal(shot.dirs.length, 1);
  assert.equal(shot.range, EFFECTS.slug.params.range, 'accurate to 80 m');
  const plan = shotPlan(weaponFx(m.inventory.equipped(p), 'scatter'), 'scatter');
  assert.deepEqual([plan.pellets, plan.range], [1, 80]);
  assert.ok(plan.spreadMul < 0.5);
  hold('carbine');
  const plain = sys.modifyShot({ dirs: [[1, 0, 0]], dmg: 11, range: 160, headshot: 1, pierce: 0 }, p, 'carbine');
  assert.equal(plain.dmg, 11);
  assert.equal(plain.range, 160);
});

test('pelletDelta: Choke Flare takes a pellet away and tightens the cone', () => {
  const { enemies, fire, m, p, sys } = scene({ gear: ['mod.choke'], weapon: 'scatter' });
  assert.equal(shotPlan(weaponFx(m.inventory.equipped(p), 'scatter'), 'scatter').pellets, WEAPONS.scatter.pellets - 1);
  assert.equal(m.statsOf(p).spread, 0.7);
  assert.ok(fire(spread9()));
  assert.equal(lost(enemies[0]), (WEAPONS.scatter.pellets - 1) * WEAPONS.scatter.dmg);
  assert.equal(shotDirections('scatter', [1, 0, 0], Math.random, 1, 5).length, 5, 'pellets override on the client');
  assert.ok(sys);
});

test('pierce: a rail shot goes through the first soldier hit', () => {
  const withMod = scene({ gear: ['mod.pierce'], weapon: 'rail', foes: 2 });
  assert.ok(withMod.fire());
  assert.equal(lost(withMod.enemies[0]), WEAPONS.rail.dmg);
  assert.equal(lost(withMod.enemies[1]), WEAPONS.rail.dmg, 'the soldier behind is hit too');
  const plain = scene({ weapon: 'rail', foes: 2 });
  plain.fire();
  assert.equal(lost(plain.enemies[0]), WEAPONS.rail.dmg);
  assert.equal(lost(plain.enemies[1]), 0);
  // Not held: the carbine does not pierce.
  const off = scene({ gear: ['mod.pierce'], weapon: 'carbine', foes: 2 });
  off.fire();
  assert.equal(lost(off.enemies[1]), 0);
});

test('overcharge: damage grows with how long the rail has been ready; a full charge overheats', () => {
  const { m, p, enemies, fire, ready } = scene({ gear: ['mod.overcharge'], weapon: 'rail' });
  const { chargeTime, overheat } = EFFECTS.overcharge.params;
  // Right on cooldown: no bonus. (First shot of a fresh arsenal has waited a while: use a second shot.)
  fire();
  const first = lost(enemies[0]);
  assert.equal(first, WEAPONS.rail.dmg * (1 + 0.6 * p.arsenal.charge));
  enemies[0].hp = enemies[0].maxHp;
  m.time = p.arsenal.nextFire; // exactly ready
  m.fire(p, [p.pos.x, p.pos.y + 1.2, p.pos.z], [[1, 0, 0]]);
  assert.equal(p.arsenal.charge, 0);
  assert.equal(lost(enemies[0]), WEAPONS.rail.dmg, 'no charge, no bonus');
  // Half charged.
  enemies[0].hp = enemies[0].maxHp;
  m.time = p.arsenal.nextFire + chargeTime / 2;
  m.fire(p, [p.pos.x, p.pos.y + 1.2, p.pos.z], [[1, 0, 0]]);
  assert.ok(Math.abs(lost(enemies[0]) - WEAPONS.rail.dmg * 1.3) < 1e-6, `+30% at half charge, got ${lost(enemies[0])}`);
  // Fully charged: +60%, then the weapon is held for the overheat time on top of its cooldown.
  enemies[0].hp = enemies[0].maxHp;
  m.time = p.arsenal.nextFire + chargeTime * 2;
  const t = m.time;
  m.fire(p, [p.pos.x, p.pos.y + 1.2, p.pos.z], [[1, 0, 0]]);
  assert.ok(Math.abs(lost(enemies[0]) - WEAPONS.rail.dmg * 1.6) < 1e-6);
  assert.ok(Math.abs(p.arsenal.nextFire - (t + 1 / (WEAPONS.rail.rate * m.statsOf(p).fireRate) + overheat)) < 1e-6);
  assert.ok(ready);
});

test('overcharge does nothing with another weapon in hand', () => {
  const { p, enemies, fire } = scene({ gear: ['mod.overcharge'], weapon: 'carbine' });
  p.arsenal.nextFire = -100; // long ready
  fire();
  assert.equal(p.arsenal.charge, 0);
  assert.equal(lost(enemies[0]), WEAPONS.carbine.dmg);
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
  // Holding the launcher is not needed for a rocket already in the air, but carrying the mod without a launcher shot does nothing.
  const none = scene({ gear: ['mod.cluster'], weapon: 'carbine' });
  none.fire();
  assert.equal(none.got.filter((g) => g.t === 'boom' && g.id === 0).length, 0);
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
  s.hold('grenade');
  s.ready();
  s.m.fire(s.p, [s.x0, s.y + 1.6, s.z0], [[1, 0.3, 0]]);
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
  // Healer beams ally a (5 m away); b stands within 6 m of a.
  a.pos.x = s.x0 + 4; a.pos.z = s.z0; b.pos.x = s.x0 + 4; b.pos.z = s.z0 + 4;
  s.hold('mender');
  const before = [a.hp, b.hp];
  assert.ok(s.fire());
  const healed = a.hp - before[0];
  assert.ok(healed > 0);
  assert.ok(Math.abs((b.hp - before[1]) - healed * 0.5) < 1e-6, 'half strength on the second target');
  // Out of range of the target: no chain.
  b.pos.z = s.z0 + 40; b.hp = before[1];
  s.fire();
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
  assert.ok(s.fire());
  const healed = a.hp - theirs;
  assert.ok(healed > 0);
  assert.ok(Math.abs((s.p.hp - mine) - healed * 0.2) < 1e-6);
});

test('selfExplosiveDmg: less damage from your own grenade and rocket, none off other damage', () => {
  const selfHit = (gear, weapon = 'grenade') => {
    const s = scene({ gear, weapon, foes: 0 });
    s.p.hp = s.p.maxHp = 1000;
    s.p.spawnedAt = -99;
    s.m.blast([s.p.pos.x + 1, s.p.pos.y + 0.5, s.p.pos.z], PROJECTILES[weapon === 'grenade' ? 'grenade' : 'rocket'], { team: 0, owner: s.p, weapon });
    return s.p.maxHp - s.p.hp;
  };
  const plain = selfHit([]), coat = selfHit(['armor.sapper']);
  assert.ok(plain > 0);
  assert.ok(Math.abs(coat - plain * (1 - 0.4)) < 1e-6, `${coat} vs ${plain}`);
  assert.ok(Math.abs(selfHit(['armor.sapper'], 'launcher') - selfHit([], 'launcher') * 0.6) < 1e-6);
  // Enemy damage is untouched.
  const s = scene({ gear: ['armor.sapper'], foes: 1 });
  s.p.hp = s.p.maxHp = 1000;
  const hp = s.p.hp;
  s.m.damagePlayer(s.p, 100, s.enemies[0], 'rail');
  assert.equal(hp - s.p.hp, 100);
});

test('headshot: a bonus on the headshot multiplier', () => {
  const headHit = (gear, weapon = 'rail') => {
    const s = scene({ gear, weapon });
    const e = s.enemies[0];
    const head = [s.x0, e.pos.y + 1.7, s.z0]; // eye at head height
    s.ready();
    s.m.fire(s.p, head, [[1, 0, 0]]);
    return lost(e);
  };
  const base = headHit([]);
  assert.equal(base, WEAPONS.rail.dmg * WEAPONS.rail.headshot);
  const trait = [{ id: 'headshot', roll: 1 }];
  const marked = headHit([['implant.optic', 1, trait]]);
  assert.ok(marked > base, `${marked} > ${base}`);
  const fx = weaponFx([makeItem('implant.optic', 1, trait)], 'rail');
  assert.ok(Math.abs(marked - WEAPONS.rail.dmg * (WEAPONS.rail.headshot + fx.headshot)) < 1e-6);
  // Body shots are unchanged.
  const s = scene({ gear: [['implant.optic', 1, trait]], weapon: 'rail' });
  s.fire();
  assert.equal(lost(s.enemies[0]), WEAPONS.rail.dmg);
});

test('steadySpread: tighter carbine and rail spread while still, not other weapons or while moving', () => {
  const fx = weaponFx([makeItem('implant.optic', 1)], 'carbine');
  assert.ok(Math.abs(fx.steadySpread - 0.3) < 1e-9);
  assert.equal(shotPlan(fx, 'carbine', false).spreadMul, 1);
  assert.ok(Math.abs(shotPlan(fx, 'carbine', true).spreadMul - 0.7) < 1e-9);
  assert.ok(Math.abs(shotPlan(fx, 'rail', true).spreadMul - 0.7) < 1e-9);
  assert.equal(shotPlan(fx, 'scatter', true).spreadMul, 1, 'only the carbine and the rail');
  assert.equal(shotPlan({}, 'carbine', true).spreadMul, 1);
});

test('noSprint: gear that forbids sprinting stops bots from sprinting', () => {
  const s = scene({ gear: [['implant.optic', 1, [{ id: 'juggernaut', roll: 0.5 }]]], foes: 1 });
  assert.equal(s.sys.canSprint(true, s.p), false);
  assert.equal(scene({ foes: 0 }).sys.canSprint(true, scene({ foes: 0 }).p), true);
});

test('no gear, no change: shots and damage match the data', () => {
  const s = scene({ weapon: 'carbine' });
  s.fire();
  assert.equal(lost(s.enemies[0]), WEAPONS.carbine.dmg);
});
