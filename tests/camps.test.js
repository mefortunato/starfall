// Brood camps (N.5): seeded sites, mobs and boss, aggro and leash, the boss's damage reflect (owner rule), loot and respawn.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import inventory from '../shared/game/systems/inventory.js';
import aliens from '../shared/game/systems/aliens.js';
import camps, { campSites } from '../shared/game/systems/camps.js';
import { bandFor } from '../shared/game/systems/loot.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { ALIENS, ALIEN_TYPES } from '../shared/game/aliens-data.js';
import { CAMPS, campPairs, mobCount, mixAt, reflectFraction } from '../shared/game/camps-data.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };
const SYS = [inventory, aliens, camps];

/** A match with just the inventory, aliens and camps systems, no bots, and one human soldier far from every camp. */
function setup({ seed = 9, threat, settings, systems = SYS } = {}) {
  const m = new Match({ seed, soldiers: 0, settings, systems });
  if (threat !== undefined) m.threat = threat;
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'T', race: 'terran', team: 0, role: 'soldier' });
  run(m, MATCH.firstSpawnTime + 0.5);
  const p = c.player;
  p.spawnedAt = -99;
  got.length = 0;
  return { m, p, got, c, cm: m.camps };
}
function place(m, q, x, z) { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z); }
const far = (m, camp) => { // a safe spot: beside the stronghold of the team farther from the camp (camps keep 150 m+ from bases)
  const b = m.map.bases.reduce((a, c) => (d2(c, camp) > d2(a, camp) ? c : a));
  return [b.x + 14, b.z];
};
const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const rawCamp = (m, id) => m.camps.sites.find((c) => c.id === id);
/** Kills the camp's mobs with a far-off soldier's damage (the boss ones too if `boss`). */
function killMobs(m, p, camp, n = Infinity) {
  let k = 0;
  for (const mob of [...camp.mobs]) { if (!mob.alive) continue; if (k++ >= n) break; m.damageEntity(mob, 1e6, p, 'carbine'); }
}

// ---------------------------------------------------------------- sites

test('camp sites are deterministic from the seed and mirrored through the centre', () => {
  const a = new Match({ settings: { lanes: false }, seed: 7, soldiers: 0, systems: SYS }), b = new Match({ settings: { lanes: false }, seed: 7, soldiers: 0, systems: SYS });
  const sa = a.camps.sites.map(({ id, x, z, side, pair, kind }) => ({ id, x, z, side, pair, kind }));
  const sb = b.camps.sites.map(({ id, x, z, side, pair, kind }) => ({ id, x, z, side, pair, kind }));
  assert.deepEqual(sa, sb);
  assert.deepEqual(campSites(a.map, a.terrain).map(({ id, x, z, side, pair, kind }) => ({ id, x, z, side, pair, kind })), sa);
  const n = sa.length / 2;
  assert.ok(sa.length >= 6 && sa.length <= 10 && sa.length % 2 === 0, `${sa.length} camps`);
  assert.equal(sa.length, campPairs(a.map.radius) * 2);
  for (let i = 0; i < n; i++) {
    const p = sa[i], q = sa[n + i];
    assert.equal(p.side, 0); assert.equal(q.side, 1);
    assert.ok(Math.abs(p.x + q.x) < 1e-9 && Math.abs(p.z + q.z) < 1e-9, 'point reflection');
    assert.equal(p.kind, q.kind); assert.equal(p.pair, q.pair);
  }
  const c = new Match({ settings: { lanes: false }, seed: 8, soldiers: 0, systems: SYS });
  assert.notDeepEqual(c.camps.sites.map((s) => [s.x, s.z]), sa.map((s) => [s.x, s.z]), 'another seed, another map');
});

test('camps keep away from bases, wells, nests and each other and stand on dry, even ground; some are outpost surrounds', () => {
  const P = CAMPS.place;
  for (const seed of [3, 7, 11, 42]) {
    const m = new Match({ settings: { lanes: false }, seed, soldiers: 0, systems: SYS });
    const sites = m.camps.sites;
    assert.ok(sites.length >= 6, `seed ${seed}: ${sites.length} camps`);
    sites.forEach((s, i) => {
      for (const b of m.map.bases) assert.ok(d2(s, b) >= P.baseMin, 'bases');
      for (const w of m.map.wells) assert.ok(d2(s, w) >= P.wellMin, 'wells');
      for (const nn of m.map.nests) assert.ok(d2(s, nn) >= P.nestMin, 'nests');
      for (const o of m.map.outposts) assert.ok(d2(s, o) >= P.outpostMin, 'outposts');
      assert.ok(Math.hypot(s.x, s.z) <= m.map.radius - P.edgeMargin, 'inside the arena');
      assert.ok(m.terrain.heightAt(s.x, s.z) > -4 + P.minAboveSea, 'above the sea');
      sites.slice(i + 1).forEach((q) => assert.ok(d2(s, q) >= P.campMin, 'camps apart'));
    });
    assert.ok(sites.some((s) => s.kind === 'outpost'), 'an outpost surround');
    assert.ok(sites.some((s) => s.kind === 'open'), 'open ground');
    for (const s of sites.filter((q) => q.kind === 'outpost')) {
      const d = Math.min(...m.map.outposts.map((o) => d2(s, o)));
      assert.ok(d <= P.outpostRing[1] + 0.01, `outpost surround is ${d.toFixed(1)} m from its outpost`);
    }
  }
});

test('the camp count follows the arena size and no outposts still gives open camps', () => {
  assert.equal(campPairs(520) * 2, 8);
  assert.equal(campPairs(300) * 2, 6);
  assert.equal(campPairs(900) * 2, 10);
  const m = new Match({ seed: 7, soldiers: 0, systems: SYS, settings: { outposts: false } });
  assert.ok(m.camps.list().length >= 6 && m.camps.list().every((c) => c.kind === 'open'));
});

test('settings.camps = false gives a map without camps', () => {
  const m = new Match({ seed: 7, soldiers: 0, systems: SYS, settings: { camps: false } });
  assert.equal(m.camps.list().length, 0);
  assert.ok(m.aliens.list().every((a) => !a.camp), 'no camp aliens');
  assert.equal(m.systems.find((s) => s.id === 'camps').welcome(), undefined);
});

// ---------------------------------------------------------------- mobs and boss

test('every camp has its boss (Hoarfur) and a ring of 4 to 8 small camp creatures around it', () => {
  const { m, cm } = setup({ seed: 7 });
  assert.ok(ALIEN_TYPES.includes(CAMPS.boss) && ALIENS[CAMPS.boss].hp > ALIENS.carapace.hp && ALIENS[CAMPS.boss].hp < ALIENS.tyrant.hp / 2);
  for (const c of cm.list()) {
    assert.ok(c.boss && c.boss.type === CAMPS.boss && c.boss.alive, 'boss');
    assert.ok(c.mobs.length >= 4 && c.mobs.length <= 8 && c.mobs.length === c.start, `${c.mobs.length} mobs`);
    for (const mob of c.mobs) {
      assert.ok(['sporecap', 'gloomtoad', 'gravelmaw'].includes(mob.type));
      const r = d2({ x: mob.ai.hx, z: mob.ai.hz }, c); // its slot (it roams a little around it)
      assert.ok(Math.abs(r - CAMPS.ring.radius) <= CAMPS.ring.jitter + 0.2, `ring radius ${r.toFixed(1)}`);
      assert.equal(mob.camp, c.id); assert.equal(mob.nest, null);
    }
    assert.equal(c.state, 'alive');
  }
  assert.equal(m.aliens.list().filter((a) => a.camp).length, cm.list().reduce((n, c) => n + 1 + c.mobs.length, 0));
});

test('both halves of a pair get the same mix, the ring turned half a circle', () => {
  const { cm } = setup({ seed: 7 });
  const l = cm.list(), n = l.length / 2;
  for (let i = 0; i < n; i++) {
    const a = l[i], b = l[n + i];
    assert.deepEqual(a.mobs.map((x) => x.type), b.mobs.map((x) => x.type));
    a.mobs.forEach((x, k) => {
      const y = b.mobs[k];
      assert.ok(Math.abs((x.ai.hx - a.x) + (y.ai.hx - b.x)) < 1e-6 && Math.abs((x.ai.hz - a.z) + (y.ai.hz - b.z)) < 1e-6);
    });
  }
});

test('the number and mix of small mobs scale a little with the threat when a camp refills', () => {
  assert.equal(mobCount(1), CAMPS.mobs.base);
  assert.ok(mobCount(8) > mobCount(1) && mobCount(8) <= CAMPS.mobs.max);
  assert.ok(!mixAt(1).some((e) => e.type === 'gravelmaw') && mixAt(5).some((e) => e.type === 'gravelmaw'));
  const { m, p, cm } = setup({ seed: 7 });
  const id = cm.list()[0].id, raw = rawCamp(m, id);
  const [fx, fz] = far(m, raw);
  place(m, p, fx, fz);
  const bonus = CAMPS.tiers.threatBonus[raw.tier] ?? 0;
  assert.equal(cm.byId(id).mobs.length, mobCount(1 + bonus));
  m.threat = 8;
  killMobs(m, p, raw);
  m.damageEntity(raw.boss, 1e6, p, 'carbine');
  assert.equal(cm.byId(id).state, 'cleared');
  run(m, CAMPS.respawnSeconds + 5);
  const v = cm.byId(id);
  assert.equal(v.state, 'alive');
  assert.equal(v.mobs.length, mobCount(8 + bonus));
  assert.ok(v.mobs.every((x) => x.threat === 8 + bonus), 'alien hp scales with the threat it spawns at');
  assert.ok(v.mobs.filter((x) => x.type === 'gravelmaw').length <= 2);
});

// ---------------------------------------------------------------- aggro and leash

test('small mobs aggro one by one: a soldier at the edge pulls the near side, not the boss or the far side', () => {
  const { m, p, cm } = setup({ seed: 7 });
  const raw = rawCamp(m, cm.list()[0].id);
  const mob = [...raw.mobs][0];
  // 20 m straight outwards of one mob (inside every mob's aggro, but the opposite side of the ring is 35 m away).
  const ox = mob.pos.x - raw.x, oz = mob.pos.z - raw.z, ol = Math.hypot(ox, oz);
  place(m, p, mob.pos.x + ox / ol * 20, mob.pos.z + oz / ol * 20);
  p.hp = p.maxHp = 1e6; // survive the fight
  run(m, 1.5);
  const hunting = [...raw.mobs].filter((x) => x.ai.tp === p);
  assert.ok(hunting.length >= 1, 'the near mob came for the soldier');
  assert.ok(hunting.length < raw.mobs.size, 'not the whole ring');
  assert.ok([...raw.mobs].some((x) => d2(x.pos, p.pos) > 30 && !x.ai.tp), 'the far side stays put');
  assert.equal(raw.boss.ai.tp, null, 'the boss keeps still');
  assert.equal(raw.boss.aggro, CAMPS.aggro.bossZone);
});

test('the boss wakes when hurt (even from far away), when half the ring is dead, or when someone walks into its zone', () => {
  // Hurt from far away.
  let { m, p, cm } = setup({ seed: 7 });
  let raw = rawCamp(m, cm.list()[0].id);
  p.hp = p.maxHp = 1e6;
  place(m, p, raw.x + 60, raw.z);
  assert.equal(raw.boss.ai.tp, null);
  m.damageEntity(raw.boss, 5, p, 'carbine');
  run(m, 1);
  assert.equal(raw.boss.aggro, CAMPS.aggro.bossProvoked);
  assert.equal(raw.boss.ai.tp, p, 'it came for the shooter');
  // Half the ring dead (nobody hit the boss).
  ({ m, p, cm } = setup({ seed: 7 }));
  raw = rawCamp(m, cm.list()[0].id);
  p.hp = p.maxHp = 1e6;
  place(m, p, raw.x + 45, raw.z);
  const half = Math.ceil(raw.start * CAMPS.halfRing);
  killMobs(m, p, raw, half - 1);
  run(m, 0.5);
  assert.equal(raw.boss.aggro, CAMPS.aggro.bossZone, 'one short of half: still asleep');
  killMobs(m, p, raw, 1);
  run(m, 1);
  assert.equal(raw.boss.aggro, CAMPS.aggro.bossProvoked);
  assert.equal(raw.boss.ai.tp, p);
  // Inside its zone, nothing else done.
  ({ m, p, cm } = setup({ seed: 7 }));
  raw = rawCamp(m, cm.list()[0].id);
  p.hp = p.maxHp = 1e6;
  for (const mob of raw.mobs) m.aliens.despawn(mob); // no ring to get in the way
  place(m, p, raw.x + CAMPS.aggro.bossZone * 0.6, raw.z);
  run(m, 1.5);
  assert.equal(raw.boss.ai.tp, p, 'walked into its zone');
});

test('a mob dragged past the leash walks back to its slot and the ring re-forms', () => {
  const { m, p, cm } = setup({ seed: 7 });
  const raw = rawCamp(m, cm.list()[0].id);
  const mob = [...raw.mobs][0];
  const hx = mob.ai.hx, hz = mob.ai.hz;
  place(m, p, ...far(m, raw));
  mob.pos.x = raw.x + CAMPS.leash.mob + 25; mob.pos.z = raw.z; mob.pos.y = m.terrain.heightAt(mob.pos.x, mob.pos.z);
  mob.hp = mob.maxHp * 0.3;
  run(m, 1);
  assert.equal(mob.ai.state, 'return');
  run(m, 20);
  assert.ok(d2(mob.pos, { x: hx, z: hz }) < 12, `back at its slot (${d2(mob.pos, { x: hx, z: hz }).toFixed(1)} m)`);
  assert.ok(mob.hp > mob.maxHp * 0.3, 'it healed on the way');
  assert.equal(cm.byId(raw.id).mobs.length, raw.start, 'nobody was lost');
});

// ---------------------------------------------------------------- reflect (the owner rule)

test('reflect = base x alive mobs / starting mobs: equal steps down, exactly 0 with the ring dead', () => {
  const { m, p, cm } = setup({ seed: 7 });
  const raw = rawCamp(m, cm.list()[0].id), boss = raw.boss, n = raw.start;
  place(m, p, ...far(m, raw));
  const base = CAMPS.reflect.base;
  const seen = [];
  for (let alive = n; alive >= 0; alive--) {
    const r = cm.reflectOf(boss);
    seen.push(r);
    assert.ok(Math.abs(r - base * alive / n) < 1e-12, `${alive}/${n}: ${r}`);
    assert.equal(cm.byId(raw.id).reflect, r);
    if (alive > 0) killMobs(m, p, raw, 1);
  }
  assert.equal(seen[0], base);
  assert.strictEqual(seen[n], 0, 'exactly zero');
  for (let i = 1; i <= n; i++) assert.ok(Math.abs((seen[i - 1] - seen[i]) - base / n) < 1e-12, 'equal steps');
  assert.equal(cm.reflectOf(null), 0);
  assert.equal(cm.reflectOf([...cm.byId(cm.list()[1].id).mobs][0]), 0, 'a small mob has none');
  assert.equal(reflectFraction(0, 0), 0);
});

test('a camp message follows every change and welcome carries the camps', () => {
  const { m, p, got, c, cm } = setup({ seed: 7 });
  const raw = rawCamp(m, cm.list()[0].id);
  place(m, p, ...far(m, raw));
  got.length = 0;
  killMobs(m, p, raw, 1);
  const msg = got.find((g) => g.t === 'camp' && g.id === raw.id);
  assert.ok(msg, 'camp message');
  assert.deepEqual(Object.keys(msg).sort(), ['a', 'b', 'id', 'n', 'r', 'sk', 'st', 't']);
  assert.equal(msg.n, raw.start); assert.equal(msg.a, raw.start - 1); assert.equal(msg.b, raw.boss.num); assert.equal(msg.r, null);
  // A joining client's welcome.
  const w = [];
  const c2 = m.addClient((x) => w.push(x));
  m.message(c2, { t: 'join', deploy: true, name: 'U', race: 'terran', team: 1, role: 'soldier' });
  const welcome = w.find((x) => x.t === 'welcome');
  const sys = welcome.sys.camps;
  assert.equal(sys.camps.length, cm.list().length);
  const row = sys.camps.find((x) => x.id === raw.id);
  assert.deepEqual(Object.keys(row).sort(), ['a', 'b', 'id', 'kind', 'n', 'r', 'side', 'sig', 'sk', 'st', 'tier', 'x', 'z']);
  assert.equal(row.a, raw.start - 1);
  assert.ok(JSON.stringify(sys).length < 2500, 'small');
  // Nothing rides the snapshot: reflect changes travel as events.
  assert.equal(m.systems.find((s) => s.id === 'camps').snapshot, undefined);
});

test('reflect hurts a soldier who hit the boss, and a bigger ring hurts more than a smaller one', () => {
  const { m, p, cm } = setup({ seed: 7 });
  const raw = rawCamp(m, cm.list()[0].id), boss = raw.boss;
  place(m, p, raw.x + 40, raw.z);
  p.hp = p.maxHp = 100;
  const hurtBy = (dmg) => { p.hp = p.maxHp; const hp0 = boss.hp; m.damageEntity(boss, dmg, p, 'carbine'); return { took: p.maxHp - p.hp, dealt: hp0 - boss.hp }; };
  const full = hurtBy(20);
  assert.ok(Math.abs(full.took - 20 * CAMPS.reflect.base) < 1e-6, `full ring returns ${full.took}`);
  assert.equal(full.dealt, 20, 'the boss still takes the whole hit');
  killMobs(m, p, raw, raw.start - 1); // one mob left
  const one = hurtBy(20);
  assert.ok(Math.abs(one.took - 20 * CAMPS.reflect.base / raw.start) < 1e-6, `one mob left returns ${one.took}`);
  killMobs(m, p, raw);
  const none = hurtBy(20);
  assert.equal(none.took, 0, 'no ring, no reflect');
  assert.equal(none.dealt, 20);
});

test('reflect applies to every damage source: attacks, splash, pets, turrets and their splash', () => {
  const { m, p, cm } = setup({ seed: 7 });
  const raw = rawCamp(m, cm.list()[0].id), boss = raw.boss;
  place(m, p, raw.x + 40, raw.z);
  p.hp = p.maxHp = 100;
  const frac = CAMPS.reflect.base;
  // Soldier attack through the real combat path (hit roll and all) would vary; the damage call is what every path ends in.
  let hp = p.hp;
  m.damageEntity(boss, 10, p, 'rail');
  assert.ok(Math.abs(hp - p.hp - 10 * frac) < 1e-6, 'soldier attack');
  // Splash from a soldier's grenade or rocket (match.blast): damage falls off with distance, the owner is reflected on.
  hp = p.hp;
  const hp0 = boss.hp;
  m.blast([boss.pos.x + 3, boss.pos.y + 0.5, boss.pos.z], { dmg: 40, splash: 6, structMul: 1 }, { team: 0, owner: p, weapon: 'launcher' });
  const took = hp0 - boss.hp;
  assert.ok(took > 0 && Math.abs(hp - p.hp - took * frac) < 1e-6, `splash: boss took ${took}, soldier ${hp - p.hp}`);
  // A pet is hit, not its owner.
  const pet = m.addEntity({ id: 'k99', team: 0, pet: true, pos: { x: 0, y: 0, z: 0 }, hp: 200, maxHp: 200, damage(d) { this.hp -= d; } });
  hp = p.hp;
  m.damageEntity(boss, 30, p, pet);
  assert.ok(Math.abs(pet.hp - (200 - 30 * frac)) < 1e-6, 'pet reflects on the pet');
  assert.equal(p.hp, hp, 'not on its owner');
  // A turret (a structure) that shot it, directly or by splash.
  const turret = [...m.structures.values()].find((s) => s.team === 0);
  const thp = turret.hp;
  m.damageEntity(boss, 50, null, turret);
  assert.ok(Math.abs(thp - turret.hp - 50 * frac) < 1e-6 || turret.hp < thp, 'turret shot');
  const thp2 = turret.hp;
  m.blast([boss.pos.x + 2, boss.pos.y + 0.5, boss.pos.z], { dmg: 50, splash: 6, structMul: 1 }, { team: 0, owner: null, source: turret });
  assert.ok(turret.hp < thp2, 'turret shell splash');
  // A source with nobody to hit back (a commander power) is simply not reflected.
  assert.doesNotThrow(() => m.damageEntity(boss, 10, null, 'strike'));
  assert.doesNotThrow(() => m.damageEntity(boss, 10, null));
});

test('reflected damage is capped per hit and never kills', () => {
  const { m, p, cm } = setup({ seed: 7 });
  const raw = rawCamp(m, cm.list()[0].id), boss = raw.boss;
  place(m, p, raw.x + 40, raw.z);
  p.hp = p.maxHp = 100;
  m.damageEntity(boss, 100000, p, 'rail');
  assert.ok(p.alive && p.hp >= 1);
  assert.ok(100 - p.hp <= p.maxHp * CAMPS.reflect.maxHpFrac + 1e-6, `one huge hit took ${100 - p.hp}`);
  // A nearly dead soldier is left at 1 hp at worst.
  p.hp = 3;
  m.damageEntity(boss, 100000, p, 'rail');
  assert.ok(p.alive && p.hp >= 1 - 1e-9, `hp ${p.hp}`);
  p.hp = 1;
  m.damageEntity(boss, 100, p, 'rail');
  assert.ok(p.alive && p.hp === 1, 'at 1 hp nothing more is taken');
  assert.ok(m.camps.stats.reflectCapped > 0);
  // The absolute cap for a huge-hp soldier.
  p.hp = p.maxHp = 5000;
  m.damageEntity(boss, 100000, p, 'rail');
  assert.ok(5000 - p.hp <= CAMPS.reflect.maxPerHit + 1e-6);
});

// ---------------------------------------------------------------- loot

test('loot is deterministic per camp and kill index, and tiers and chances sit in their ranges', () => {
  const { cm } = setup({ seed: 7 });
  const id = cm.list()[0].id;
  assert.deepEqual(cm.dropFor(id, 'mob', 5), cm.dropFor(id, 'mob', 5));
  assert.deepEqual(cm.dropFor(id, 'boss', 1), cm.dropFor(id, 'boss', 1));
  assert.notDeepEqual(Array.from({ length: 60 }, (_, i) => cm.dropFor(id, 'mob', i)), Array.from({ length: 60 }, (_, i) => cm.dropFor(cm.list()[1].id, 'mob', i)));
  const other = setup({ seed: 7 }).cm;
  assert.deepEqual(other.dropFor(id, 'mob', 9), cm.dropFor(id, 'mob', 9), 'same seed, same drops in another match');

  const N = 6000, mob = { drops: 0, tiers: [0, 0, 0, 0, 0] };
  for (let i = 0; i < N; i++) for (const it of cm.dropFor(id, 'mob', i)) { mob.drops++; mob.tiers[it.tier - 1]++; }
  const L = CAMPS.loot;
  assert.ok(Math.abs(mob.drops / N - L.mob.chance) < 0.025, `mob drop rate ${(mob.drops / N).toFixed(3)}`);
  assert.ok(mob.tiers[3] + mob.tiers[4] === 0, 'mobs never drop Tier 4+');
  assert.ok(mob.tiers[0] + mob.tiers[1] > mob.tiers[2] * 3, `mostly Tier 1-2: ${mob.tiers}`);

  const B = 3000, boss = { common: [0, 0, 0, 0, 0], uncommon: [0, 0, 0, 0, 0], rare: [0, 0, 0, 0, 0], rolls: 0 };
  for (let i = 0; i < B; i++) {
    const items = cm.dropFor(id, 'boss', i);
    assert.ok(items.length >= 2 && items.length <= 3, `boss drops 2 or 3 items (got ${items.length})`);
    boss.common[items[0].tier - 1]++;
    boss.uncommon[items[1].tier - 1]++;
    if (items[2]) { boss.rolls++; boss.rare[items[2].tier - 1]++; }
  }
  assert.ok(Math.abs(boss.rolls / B - L.boss.chance) < 0.04, `boss rare chance ${(boss.rolls / B).toFixed(3)}`);
  assert.ok(boss.rolls / B < 1, 'a chance, not a guarantee');
  assert.ok(boss.rare[2] + boss.rare[3] + boss.rare[4] > 0 && boss.rare[0] + boss.rare[1] === 0, `rare is Tier 3+: ${boss.rare}`);
  assert.ok(boss.uncommon[1] + boss.uncommon[2] + boss.uncommon[3] > boss.uncommon[0], 'second boss item is Tier 2-3+');
});

test('kills spawn crates at the body: small mobs sometimes, the boss always (a Tier 1-2 item at least)', () => {
  const { m, p, got, cm } = setup({ seed: 5 }); // lane maps: a seed with 6+ camps whose first is a low tier
  const raw = rawCamp(m, cm.list()[0].id);
  place(m, p, ...far(m, raw));
  const inv = m.inventory;
  const before = inv.crates.size;
  let dropped = 0;
  for (const mob of [...raw.mobs]) {
    const idx = raw.kills, pos = { ...mob.pos };
    const want = cm.dropFor(raw.id, 'mob', idx).length;
    m.damageEntity(mob, 1e6, p, 'carbine');
    dropped += want;
    if (want) assert.ok([...inv.crates.values()].some((c) => Math.abs(c.x - pos.x) < 0.1 && Math.abs(c.z - pos.z) < 0.1 && c.items.length === 1 && c.items[0].tier <= 2));
  }
  assert.equal(inv.crates.size - before, dropped);
  const gen = raw.gen;
  const want = cm.dropFor(raw.id, 'boss', gen);
  const bx = raw.boss.pos.x, bz = raw.boss.pos.z, c0 = inv.crates.size;
  got.length = 0;
  m.damageEntity(raw.boss, 1e6, p, 'carbine');
  assert.equal(inv.crates.size - c0, want.length);
  assert.ok(want.length >= 1);
  assert.ok(got.some((g) => g.t === 'loot'), 'loot broadcast');
  assert.ok([...inv.crates.values()].some((c) => Math.hypot(c.x - bx, c.z - bz) < 3 && c.items[0].tier <= 4));
  assert.equal(m.camps.stats.bossKills, 1);
  assert.equal(m.camps.stats.mobKills, raw.start);
});

// ---------------------------------------------------------------- clearing and respawn

test('a cleared camp respawns after the delay, with its reflect back at full, and waits while a soldier stands there', () => {
  const { m, p, got, cm } = setup({ seed: 7 });
  const raw = rawCamp(m, cm.list()[0].id);
  place(m, p, ...far(m, raw));
  killMobs(m, p, raw);
  assert.equal(cm.byId(raw.id).state, 'alive', 'boss still up');
  assert.equal(cm.nearest({ x: raw.x, z: raw.z }, 0).id, raw.id);
  m.damageEntity(raw.boss, 1e6, p, 'carbine');
  const v = cm.byId(raw.id);
  assert.equal(v.state, 'cleared'); assert.equal(v.boss, null); assert.equal(v.mobs.length, 0);
  assert.equal(m.camps.stats.cleared, 1);
  assert.ok(v.respawnAt > m.time + CAMPS.respawnSeconds - 1);
  assert.notEqual(cm.nearest({ x: raw.x, z: raw.z }, 0)?.id, raw.id, 'a cleared camp is not a target');
  assert.ok(got.some((g) => g.t === 'camp' && g.id === raw.id && g.b === 0 && g.a === 0 && g.r > 0));
  run(m, CAMPS.respawnSeconds / 2);
  assert.equal(cm.byId(raw.id).state, 'cleared');
  // Someone standing on the site holds the respawn back.
  place(m, p, raw.x + 10, raw.z);
  p.hp = p.maxHp = 1e6;
  run(m, CAMPS.respawnSeconds / 2 + 10);
  assert.equal(cm.byId(raw.id).state, 'cleared');
  place(m, p, ...far(m, raw));
  run(m, 2);
  const w = cm.byId(raw.id);
  assert.equal(w.state, 'alive');
  assert.ok(w.boss && w.boss.hp === w.boss.maxHp && w.mobs.length >= 4);
  assert.ok(Math.abs(w.reflect - CAMPS.reflect.base) < 1e-12, 'a re-formed ring reflects in full again');
  assert.equal(w.respawnAt, null);
  assert.equal(cm.reflectOf(w.boss), CAMPS.reflect.base);
});

test('nearest and list give the later bot package what it needs', () => {
  const { m, cm } = setup({ seed: 5 });
  const l = cm.list();
  assert.ok(l.length >= 6);
  for (const c of l) assert.ok('id' in c && 'x' in c && 'z' in c && 'boss' in c && 'mobs' in c && 'reflect' in c && 'state' in c && 'side' in c);
  const c0 = l[0];
  assert.equal(cm.nearest({ x: c0.x + 3, z: c0.z - 2 }, 0).id, c0.id);
  assert.equal(cm.nearest({ x: c0.x + 3, z: c0.z - 2 }, 1).id, c0.id);
  assert.equal(cm.byId('nope'), null);
  assert.equal(cm.reflectOf(c0.boss), CAMPS.reflect.base);
  assert.equal(m.entities.get(c0.boss.id), c0.boss, 'the boss is a normal match entity (targets, trace, blast)');
});

test('the full system set runs a match with camps and keeps the aliens, perks and bots going', () => {
  const m = new Match({ seed: 5, soldiers: 2, systems: SYSTEMS_COPY() });
  run(m, 90);
  assert.ok(m.camps.list().length >= 6);
  assert.ok(m.aliens.count >= m.camps.list().length * 5);
  assert.ok(!m.over);
});
function SYSTEMS_COPY() { return [...SYSTEMS]; }

test('G.6: camps have tiers by kind/distance and mirrored armor signatures that bias camp loot', () => {
  const { m, cm } = setup({ seed: 7 });
  const list = cm.list();
  const byPair = new Map();
  for (const c of list) {
    assert.ok(c.tier >= 1 && c.tier <= 3, `tier in 1..3 (got ${c.tier})`);
    if (c.kind === 'outpost') assert.equal(c.tier, CAMPS.tiers.outpost, 'outpost camp is tier 2');
    assert.ok(c.signature && c.signature.family && c.signature.pieces.length === 2, 'camp has signature');
    assert.notEqual(c.signature.pieces[0], c.signature.pieces[1], 'two distinct favoured pieces');
    if (byPair.has(c.pair)) {
      const other = byPair.get(c.pair);
      assert.equal(c.tier, other.tier, 'mirrored pair has same tier');
      assert.deepEqual(c.signature, other.signature, 'mirrored pair has same signature');
    } else byPair.set(c.pair, c);
  }
  const c0 = list[0];
  const fam = c0.signature.family, pcs = new Set(c0.signature.pieces);
  let armor = 0, total = 0, famHits = 0, pieceHits = 0;
  for (let i = 0; i < 600; i++) {
    for (const it of cm.dropFor(c0.id, 'boss', i)) {
      total++;
      if (it.base.startsWith('armor.')) {
        armor++;
        const [, f, p] = it.base.split('.');
        if (f === fam) famHits++;
        if (pcs.has(p)) pieceHits++;
      }
    }
  }
  assert.ok(armor / total > 0.35, `armor-weighted camp loot (${armor}/${total})`);
  assert.ok(famHits / armor > 0.4, `signature family bias (${famHits}/${armor})`);
  assert.ok(pieceHits / armor > 0.5, `signature piece bias (${pieceHits}/${armor})`);
  const w = m.camps && cm.list()[0];
  assert.ok(w);
});

test('G.6: clear streak rises on consecutive clears by the same team and resets when the other team clears it', () => {
  const { m, p, cm } = setup({ seed: 7 });
  const p1 = m.addPlayer({ id: 2, name: 'Enemy', team: 1, role: 'soldier' });
  p1.hp = p1.maxHp = 1e6;
  const raw = rawCamp(m, cm.list()[0].id);
  place(m, p, ...far(m, raw));

  // Clear 1 by team 0
  killMobs(m, p, raw);
  m.damageEntity(raw.boss, 1e6, p, 'carbine');
  assert.equal(raw.streakTeam, 0);
  assert.equal(raw.streak, 1);
  assert.deepEqual(cm.stats.clearsByTeam, [1, 0]);

  // Respawn and Clear 2 by team 0
  run(m, CAMPS.respawnSeconds + 2);
  killMobs(m, p, raw);
  m.damageEntity(raw.boss, 1e6, p, 'carbine');
  assert.equal(raw.streakTeam, 0);
  assert.equal(raw.streak, 2);
  assert.deepEqual(cm.stats.clearsByTeam, [2, 0]);

  // Respawn and Clear by team 1 resets streak
  run(m, CAMPS.respawnSeconds + 2);
  killMobs(m, p1, raw);
  m.damageEntity(raw.boss, 1e6, p1, 'carbine');
  assert.equal(raw.streakTeam, 1);
  assert.equal(raw.streak, 1);
  assert.deepEqual(cm.stats.clearsByTeam, [2, 1]);
});

test('G.6: separate camp item cap per budget band limits camp drops without touching kill/supply loot', () => {
  const fresh = bandFor(0), vet = bandFor(24), unl = bandFor(Infinity);
  assert.ok(fresh.campMaxItems > vet.campMaxItems && vet.campMaxItems > unl.campMaxItems, 'Fresh gets most camp loot, Unlimited least');
  const { m, p, cm } = setup({ seed: 7, settings: { gearBudget: Infinity } });
  const cap = bandFor(Infinity).campMaxItems;
  for (let round = 0; round < 4; round++) {
    for (const raw of cm.sites) {
      if (raw.state === 'cleared') continue;
      killMobs(m, p, raw);
      if (raw.boss?.alive) m.damageEntity(raw.boss, 1e6, p, 'carbine');
    }
    run(m, CAMPS.respawnSeconds + 2);
  }
  assert.ok(cm.stats.campItems <= cap, `campItems ${cm.stats.campItems} <= cap ${cap}`);
  assert.equal(cm.stats.campItems, cap, 'hit the band cap');
});

