// The Breach Ram (DESIGN §8.7): a two-handed melee siege weapon from the Siege Foundry that breaks structures faster than the
// Siege Launcher but is weak against soldiers, its Breaching Blow (structures only), and bots that carry and use it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, WEAPONS, PRIMARIES } from '../shared/game/data.js';
import { COMBAT, WEAPON_COMBAT } from '../shared/game/combat-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { MELEE, ACTION_LIST, isMelee } from '../shared/game/melee-data.js';
import { BOT_MELEE } from '../shared/game/bots-data.js';
import { makeArsenal } from '../shared/game/arsenal.js';

const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };

/**
 * A person `p` (team 0) beside a fresh enemy wall on flat open ground (lanes: false: the test places by coordinates), holding
 * `weapon`; the commanders are frozen. Returns { m, p, wall, e (a frozen enemy soldier), hit(seconds) → damage }.
 */
function arena(weapon, { gap = 2 } = {}) {
  const m = new Match({ settings: { opening: false, combat: 'tab', lanes: false }, seed: 9, soldiers: 3, systems: [...SYSTEMS] });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race: 'terran', team: 0, role: 'soldier' });
  const p = c.player;
  tick(m, MATCH.firstSpawnTime * 20 + 10);
  for (const t of m.teams) t.ai.update = () => {};
  // A flat, quiet spot (no nest or base near) with a clear line to the wall.
  const flat = (x0, z0) => [0, 10, 20, 30, 40].every((d) => Math.abs(m.terrain.heightAt(x0 + d, z0) - m.terrain.heightAt(x0, z0)) < 0.3);
  const quiet = (x0, z0) => m.map.nests.every((n) => Math.hypot(n.x - x0, n.z - z0) > 120) && m.map.bases.every((b) => Math.hypot(b.x - x0, b.z - z0) > 120);
  const eye = (x, z) => [x, m.terrain.heightAt(x, z) + 1.6, z];
  let x0 = null, z0 = null;
  search: for (let z = -300; z <= 300; z += 10) for (let x = -300; x <= 300; x += 10) if (flat(x, z) && quiet(x, z) && m.los(eye(x, z), eye(x + gap + 1, z))) { x0 = x; z0 = z; break search; }
  assert.ok(x0 !== null, 'a flat quiet spot');
  const stand = (q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; q.spawnedAt = -99; q.bot = null; };
  const others = [...m.players.values()].filter((q) => q !== p && q.role === 'soldier');
  const e = others.find((q) => q.team === 1);
  if (!e.alive) m.spawn(e);
  for (const q of others) if (q !== e) { q.alive = false; q.respawnAt = 1e9; q.bot = null; }
  p.hp = p.maxHp = 1e9;
  stand(p, x0, z0); stand(e, x0 + 8, z0 + 8); e.hp = e.maxHp = 1e9;
  p.arsenal = makeArsenal({ primary: weapon }, m.statsOf(p));
  for (const w of p.arsenal.items) p.arsenal.ammo[w] = WEAPONS[w].mag ?? Infinity;
  p.arsenal.cur = weapon;
  const wall = m.addStructure(1, 'wall', x0 + gap + 1, z0, 0, 1);
  wall.hp = wall.maxHp = 1e6;
  m.time += 3; // stood still long enough for any ranged settle
  let mine = 0; // the tester's own damage to the wall (aliens wandering by do not count)
  const damage = m.damageStructure.bind(m);
  m.damageStructure = (st, d, by, ...rest) => { if (st === wall && by === p) mine += d; return damage(st, d, by, ...rest); };
  const hit = (seconds) => {
    const hp0 = mine;
    assert.equal(m.combat.setTarget(p, `s${wall.id}`), null);
    m.combat.setAttack(p, true);
    for (let i = 0; i < seconds * 20; i++) { p.lastUpdate = m.time; m.tick(0.05); } // the whole tick: rockets fly and land
    return mine - hp0;
  };
  return { m, p, e, wall, hit, x0, z0, stand };
}

test('data: the Breach Ram is a two-handed melee siege primary from the Siege Foundry, with its own Breaching Blow', () => {
  const w = WEAPONS.ram;
  assert.ok(w && w.melee && w.siege && w.slot === 1 && w.hands === 2);
  assert.deepEqual(w.req, ['siege']);
  assert.ok(PRIMARIES.includes('ram'));
  assert.ok(isMelee('ram'));
  assert.ok(WEAPON_COMBAT.ram.range < 5, 'a melee reach');
  const blow = ACTION_LIST.find((r) => r.id === 'melee.breach');
  assert.ok(blow, 'the Breaching Blow is an action');
  assert.equal(blow.requires.weapon, 'ram');
  assert.deepEqual(blow.kinds, ['structure']);
  assert.ok(MELEE.breach.dmgMul > 1 && MELEE.breach.cooldown > 0);
});

test('against a structure the ram out-damages the Siege Launcher; against a soldier it is weak', () => {
  const ram = arena('ram').hit(30);
  const launcher = arena('launcher', { gap: 30 }).hit(30);
  assert.ok(ram > 0 && launcher > 0, `ram ${ram}, launcher ${launcher}`);
  assert.ok(ram > launcher * 1.3, `30 s on a wall: ram ${ram.toFixed(0)} vs launcher ${launcher.toFixed(0)}`);
  // Per hit on a soldier the ram does no more than its plain roll (no structure multiplier).
  const C = WEAPON_COMBAT.ram, L = WEAPON_COMBAT.launcher;
  assert.ok(C.dmg[1] / C.interval < L.dmg[1] / L.interval * 1.2, 'no better than the launcher against soldiers');
});

test('Breaching Blow: only with the ram in hand, only on a structure, harder than a swing, then on cooldown', () => {
  const { m, p, e, wall } = arena('ram');
  assert.ok(m.actions.available(p).includes('melee.breach'));
  assert.notEqual(m.actions.use(p, 'melee.breach', `p${e.id}`), null, 'refused on a soldier');
  const hp0 = wall.hp;
  assert.equal(m.actions.use(p, 'melee.breach', `s${wall.id}`), null);
  const dealt = hp0 - wall.hp;
  assert.ok(dealt > 0, 'the blow lands');
  assert.equal(m.melee.stats.breaches, 1);
  const swing = WEAPON_COMBAT.ram.dmg[0] * WEAPONS.ram.structMul;
  assert.ok(dealt > swing * 1.5, `blow ${dealt.toFixed(0)} vs a swing of ${swing.toFixed(0)}+`);
  m.time += 2; // past the global cooldown
  assert.equal(m.actions.use(p, 'melee.breach', `s${wall.id}`), 'cooldown');
  // Another melee weapon has no Breaching Blow.
  p.arsenal = makeArsenal({ primary: 'breaker' }, m.statsOf(p));
  p.arsenal.cur = 'breaker';
  assert.ok(!m.actions.available(p).includes('melee.breach'));
  assert.equal(m.actions.use(p, 'melee.breach', `s${wall.id}`), 'unavailable');
});

test('bots: sappers and breachers carry the ram when the foundry is up; it is for structures, the pistol for soldiers', () => {
  const m = new Match({ settings: { opening: false, lanes: false }, seed: 7, soldiers: 5, systems: [...SYSTEMS] });
  const bots = [...m.players.values()].filter((p) => p.bot);
  const saved = JSON.stringify(BOT_MELEE);
  try {
    BOT_MELEE.ramShare = { sapper: 1, breacher: 1 };
    let carriers = 0;
    for (const p of bots) {
      const want = p.bot.style === 'sapper' || p.bot.style === 'breacher';
      assert.equal(p.bot.wantsRam(), want, p.bot.style);
      const l = p.bot.chooseLoadout(new Set(['armory', 'nanolab', 'siege']), 1000);
      if (want) { assert.equal(l.primary, 'ram', `${p.bot.style} takes ${l.primary}`); carriers++; } else assert.notEqual(l.primary, 'ram');
      // Without the Siege Foundry there is no ram to take.
      assert.notEqual(p.bot.chooseLoadout(new Set(['armory']), 1000).primary, 'ram');
    }
    BOT_MELEE.ramShare = {};
    for (const p of bots) assert.equal(p.bot.wantsRam(), false);
    assert.ok(carriers > 0, 'some bots carry it');
    // Weapon choice: the ram for a structure, the pistol for anything else.
    const p = bots[0];
    p.arsenal = makeArsenal({ primary: 'ram' }, m.statsOf(p));
    for (const w of p.arsenal.items) p.arsenal.ammo[w] = WEAPONS[w].mag ?? Infinity;
    assert.equal(p.bot.weaponFor(3, 'structure'), 'ram');
    assert.equal(p.bot.weaponFor(3, 'player'), 'pistol');
    assert.equal(p.bot.weaponFor(3, 'entity'), 'pistol');
  } finally { Object.assign(BOT_MELEE, JSON.parse(saved)); }
});
