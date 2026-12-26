// Core checks for the shared simulation. Run with `npm test` (node --test, no dependencies).
// Every mechanic added to the match should add a file like this one in tests/.

import test from 'node:test';
import assert from 'node:assert/strict';
import { AIM } from '../shared/game/aim-data.js';
import aim from '../shared/game/systems/aim.js';
import { shootAt } from './helpers/shoot.mjs';
import { Match } from '../shared/game/match.js';
import { generateMap } from '../shared/game/map.js';
import { canPlace } from '../shared/game/rules.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { COMBAT, WEAPON_COMBAT } from '../shared/game/combat-data.js';
COMBAT.pvpDamage = 1; // these tests assert raw damage numbers
import { SYSTEMS } from '../shared/game/systems/index.js';
import { JOG_SPEED } from '../shared/constants.js';
import { getRace } from '../shared/races.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };

test('maps are deterministic and mirrored', () => {
  const a = generateMap(42), b = generateMap(42);
  assert.deepEqual(a, b);
  assert.equal(a.bases.length, 2);
  assert.equal(a.wells.length % 2, 0);
  const [b0, b1] = a.bases;
  assert.ok(Math.abs(b0.x + b1.x) < 1e-6 && Math.abs(b0.z + b1.z) < 1e-6, 'bases mirror through the centre');
});

test('a new match has strongholds and a full bot roster', () => {
  const m = new Match({ seed: 3, soldiers: 4 });
  for (const t of m.teams) {
    assert.equal(t.stronghold.type, 'stronghold');
    assert.equal([...m.players.values()].filter((p) => p.team === t.id && p.bot).length, 4);
  }
});

test('placement rules: territory and flux', () => {
  const m = new Match({ seed: 5, soldiers: 1 });
  const base = m.map.bases[0];
  const far = canPlace(m.placementContext(0), 0, 'sentry', -base.x, -base.z, 0);
  assert.equal(far.ok, false);
  const ctx = { ...m.placementContext(0), flux: 0 };
  assert.equal(canPlace(ctx, 0, 'sentry', base.x + 30, base.z, 0).reason, 'Not enough flux');
});

test('AI-only match runs, builds and fights without throwing', () => {
  const m = new Match({ seed: 11, soldiers: 3 });
  run(m, 760); // (the AI commanders' workers (N.6b) shift the opening; U.4: the teams must find each other first: first blood on this seed came at 689 s, was 322 s with the map known)
  for (const t of m.teams) assert.ok(t.built > 0 || [...m.structures.values()].some((s) => s.team === t.id && s.type !== 'stronghold'), `team ${t.id} built something`);
  assert.ok([...m.players.values()].some((p) => p.kills > 0 || p.damage > 0), 'someone dealt damage');
});

test('a human can join, spawn and receive snapshots', () => {
  const m = new Match({ seed: 9, soldiers: 2 });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race: 'terran', team: 1, role: 'soldier' });
  run(m, MATCH.firstSpawnTime + 1);
  assert.ok(got.some((g) => g.t === 'welcome'));
  assert.ok(got.some((g) => g.t === 'spawn' && g.id === c.player.id));
  assert.ok(got.some((g) => g.t === 'snap'));
});

test('system hooks: tick, spawn, messages, data, damage, finish', () => {
  const seen = { tick: 0, spawn: 0, msg: null, finish: null };
  const probe = (match) => ({
    id: 'probe',
    tick() { seen.tick++; },
    onSpawn() { seen.spawn++; },
    messages: { probe(p, msg) { seen.msg = msg.v; } },
    welcome: () => ({ hello: 1 }),
    snapshot: () => ({ t: Math.round(match.time) }),
    modifyStructureDamage: (dmg) => dmg * 2,
    onFinish(over) { seen.finish = over.winner; },
  });
  let ended = null;
  const m = new Match({ seed: 4, soldiers: 1, systems: [...SYSTEMS, probe], settings: { bulwark: false }, onEnd: (o) => { ended = o; } }); // no Bulwark: exact damage (P3.4)
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'P', team: 0, role: 'soldier' });
  assert.deepEqual(got.find((g) => g.t === 'welcome').sys.probe, { hello: 1 });
  m.message(c, { t: 'probe', v: 7 });
  assert.equal(seen.msg, 7);
  run(m, 5);
  assert.ok(seen.tick >= 99 && seen.spawn > 0);
  assert.ok(got.filter((g) => g.t === 'snap').at(-1).sys.probe.t >= 4);

  const sh = m.teams[1].stronghold;
  const before = sh.hp;
  m.damageStructure(sh, 10, null);
  assert.ok(Math.abs(before - sh.hp - 20) < 1e-6, 'modifier doubled the damage');
  m.destroyStructure(sh, null); // (a single blow stops at a Last Stand, §17.29)
  assert.equal(seen.finish, 0);
  assert.equal(ended.winner, 0);
});

test('match settings default and merge', () => {
  assert.deepEqual(new Match({ seed: 1, soldiers: 0 }).settings, { sandbox: false, gearBudget: 0 });
  const m = new Match({ seed: 1, soldiers: 0, settings: { gearBudget: 500, extra: 1 } });
  assert.deepEqual(m.settings, { sandbox: false, gearBudget: 500, extra: 1 });
});

// ---- reduce hooks for economy, structures and powers (used by commander modules)

// A match whose team 0 is led by a person (so its AI commander spends nothing), with a probe system.
function hookMatch(probe, seed = 5, soldiers = 1) {
  const m = new Match({ seed, soldiers, systems: [() => ({ id: 'probe', ...probe }), aim] });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'Cmd', team: 0, role: 'commander' });
  return { m, c };
}
// First valid spot for `type` near team 0's base.
function spotFor(m, type) {
  const b = m.map.bases[0];
  for (let r = 20; r < 70; r += 4) for (let a = 0; a < 6.28; a += 0.4) {
    const res = canPlace({ ...m.placementContext(0), flux: 1e9 }, 0, type, b.x + Math.sin(a) * r, b.z + Math.cos(a) * r, 0);
    if (res.ok) return res;
  }
  throw new Error(`no spot for ${type}`);
}

test('no hook systems: costs, hp, build time and range are the data values', () => {
  const { m } = hookMatch({});
  assert.equal(m.structureCost(0, 'sentry'), 90);
  assert.equal(m.powerCost(0, 'strike'), 350);
  const at = spotFor(m, 'sentry');
  m.teams[0].flux = 1000;
  const s = m.build(0, 'sentry', at.x, at.z, 0);
  assert.equal(m.teams[0].flux, 910);
  assert.equal(s.maxHp, 650);
  assert.equal(s.buildTime, 12);
  assert.equal(m.turretRange(s), 40);
});

test('hooks structureCost, buildTime, structureMaxHp change building', () => {
  const calls = [];
  const { m } = hookMatch({
    structureCost(cost, team, type) { calls.push(['cost', team, type]); return cost * 2; },
    buildTime(t, team, type) { calls.push(['time', team, type]); return t / 4; },
    structureMaxHp(hp, team, type) { calls.push(['hp', team, type]); return hp + 100; },
  });
  assert.equal(m.structureCost(0, 'sentry'), 180);
  const at = spotFor(m, 'sentry');
  m.teams[0].flux = 150; // enough for the data cost, not the hooked one
  assert.equal(m.build(0, 'sentry', at.x, at.z, 0), 'Not enough flux');
  m.teams[0].flux = 200;
  const s = m.build(0, 'sentry', at.x, at.z, 0);
  assert.equal(typeof s, 'object');
  assert.equal(m.teams[0].flux, 20);
  assert.equal(s.maxHp, 750);
  assert.equal(s.buildTime, 3);
  assert.deepEqual(calls.filter((c) => c[0] !== 'cost').map((c) => c.join()), ['hp,0,sentry', 'time,0,sentry']);
  m.completeStructure(s); // (sites advance only with builders: construction.test.js)
  assert.equal(s.progress, 1);
  assert.ok(s.hp > 650, 'built up to the hooked max hp');
});

test('a cheaper structureCost lets a team build below the data cost', () => {
  const { m } = hookMatch({ structureCost: (cost) => cost / 2 });
  const at = spotFor(m, 'sentry');
  m.teams[0].flux = 50;
  assert.equal(typeof m.build(0, 'sentry', at.x, at.z, 0), 'object');
  assert.equal(m.teams[0].flux, 5);
});

test('hook demolishRefund changes the refund', () => {
  let seen = null;
  const { m, c } = hookMatch({ demolishRefund(refund, s) { seen = s; return refund + 1000; } });
  const at = spotFor(m, 'sentry');
  const s = m.addStructure(0, 'sentry', at.x, at.z, 0, 1);
  m.teams[0].flux = 0;
  m.message(c, { t: 'demolish', id: s.id });
  assert.equal(seen, s);
  assert.ok(Math.abs(m.teams[0].flux - (45 + 1000)) < 1e-6);
});

test('hook teamIncome changes per-structure income', () => {
  const seen = new Set();
  const { m } = hookMatch({ teamIncome(amount, team, s) { seen.add(`${team}:${s.type}`); return team === 0 ? amount * 3 : 0; } });
  m.teams[0].flux = 0; m.teams[1].flux = 0;
  m.tick(0.05);
  assert.ok(Math.abs(m.teams[0].flux - 3 * MATCH.strongholdIncome * 0.05) < 1e-9);
  assert.equal(m.teams[1].flux, 0);
  assert.ok(seen.has('0:stronghold') && seen.has('1:stronghold'));
});

test('hook turretRange limits turret targeting', () => {
  for (const [range, expect] of [[undefined, true], [1, false]]) {
    const { m } = hookMatch(range ? { turretRange: () => range } : {});
    const at = spotFor(m, 'sentry');
    const s = m.addStructure(0, 'sentry', at.x, at.z, 0, 1);
    const foe = [...m.players.values()].find((p) => p.team === 1);
    m.spawn(foe);
    foe.pos.x = s.x + 8; foe.pos.z = s.z; foe.pos.y = m.terrain.heightAt(foe.pos.x, foe.pos.z);
    s.think = 0;
    m.updateTurret(s, STRUCTURES.sentry.turret, 0.05);
    assert.equal(s.target === foe.id, expect, `range ${range}`);
  }
});

test('hooks powerCost, powerCast and onPower shape commander powers', () => {
  const powers = [];
  const { m } = hookMatch({
    powerCost: (cost, team, kind) => (kind === 'strike' ? cost * 2 : cost),
    powerCast(cast) {
      if (cast.kind === 'strike') {
        cast.strikes = [-6, 6].map((dx) => ({ x: cast.x + dx, z: cast.z, delay: 1, scale: 0.5, radius: 5 }));
        cast.cooldown = 1;
      }
      if (cast.kind === 'surge') cast.heal = 7;
      return cast;
    },
    onPower(team, kind, x, z) { powers.push([team, kind, x, z]); },
  });
  const e = m.map.bases[1];
  m.teams[0].flux = 600;
  assert.equal(m.usePower(0, 'strike', e.x, e.z), 'Not enough flux');
  m.teams[0].flux = 700;
  assert.equal(m.usePower(0, 'strike', e.x, e.z), true);
  assert.equal(m.teams[0].flux, 0);
  assert.deepEqual(m.strikes.map((k) => [k.x - e.x, k.scale, k.radius]), [[-6, 0.5, 5], [6, 0.5, 5]]);
  assert.ok(Math.abs(m.teams[0].cooldowns.strike - m.time - 1) < 1e-9);
  assert.deepEqual(powers[0], [0, 'strike', e.x, e.z]);
  const sh = m.teams[1].stronghold, before = sh.hp;
  run(m, 1.1);
  assert.equal(m.strikes.length, 0);
  assert.ok(before - sh.hp > 0, 'the split strikes hit');

  const me = [...m.players.values()].find((p) => p.team === 0 && p.role === 'soldier');
  m.spawn(me);
  me.hp = 10;
  m.teams[0].flux = 1000;
  assert.equal(m.usePower(0, 'surge', me.pos.x, me.pos.z), true);
  assert.equal(me.hp, 17, 'the cast heal amount is used');
  assert.equal(powers[1][1], 'surge');
});

/** One shot of p at q (nothing happens when the weapon is not ready). */
const attackOnce = (m, p, q) => shootAt(m, p, m.combat.idOf(q));

test('hook onAttack sees every attack by people and bots', () => {
  const seen = [];
  const { m } = hookMatch({ onAttack(a, id, result, info) { seen.push([a.id, id, result.r, info.weapon]); } });
  const foe = [...m.players.values()].find((p) => p.team === 1);
  const mine = [...m.players.values()].find((p) => p.team === 0 && p.role === 'soldier');
  m.spawn(foe); m.spawn(mine);
  mine.pos.x = foe.pos.x + 6; mine.pos.z = foe.pos.z; mine.pos.y = foe.pos.y;
  foe.bot = null; mine.bot = null;
  foe.arsenal.cur = 'pistol';
  attackOnce(m, foe, mine);
  assert.equal(seen.length, 1);
  assert.deepEqual([seen[0][0], seen[0][1], seen[0][3]], [foe.id, `p${mine.id}`, foe.arsenal.cur]);
  assert.ok([0, 1, 2].includes(seen[0][2]));
  attackOnce(m, foe, mine); // too soon: no attack, no hook
  assert.equal(seen.length, 1);
});

// A finished sentry of team 0 and a spawned team-1 soldier 8 m away from it.
function turretScene(probe) {
  const { m, c } = hookMatch(probe);
  const at = spotFor(m, 'sentry');
  const s = m.addStructure(0, 'sentry', at.x, at.z, 0, 1);
  const foe = [...m.players.values()].find((p) => p.team === 1);
  m.spawn(foe);
  foe.pos.x = s.x + 8; foe.pos.z = s.z; foe.pos.y = m.terrain.heightAt(foe.pos.x, foe.pos.z);
  foe.spawnedAt = -99;
  return { m, c, s, foe };
}
const aimTurret = (m, s) => { s.think = 0; s.cool = 0; m.updateTurret(s, STRUCTURES.sentry.turret, 0.05); };

test('hook turretActive stops a turret from targeting and firing', () => {
  let active = false;
  const { m, s, foe } = turretScene({ turretActive: (ok, st) => (st === s ? active : ok) });
  aimTurret(m, s);
  assert.equal(s.target, null);
  assert.equal(foe.hp, foe.maxHp);
  active = true;
  aimTurret(m, s);
  assert.equal(s.target, foe.id);
});

test('hook turretTargets filters and reorders turret candidates', () => {
  let mode = 'none';
  const { m, s, foe } = turretScene({
    turretTargets(list, st) {
      assert.equal(st, s);
      return mode === 'none' ? [] : list;
    },
  });
  aimTurret(m, s);
  assert.equal(s.target, null, 'filtered out');
  mode = 'all';
  aimTurret(m, s);
  assert.equal(s.target, foe.id);
});

test('entities: turrets target them, shots and blasts damage them, colliders block shots', () => {
  const { m, s, foe } = turretScene({ turretTargets: (list) => list.map((c) => ({ ...c, score: c.q.entity ? -1 : c.score })) });
  const hits = [];
  const x = s.x - 8, z = s.z;
  const decoy = m.addEntity({
    id: 'x1', entity: true, team: 1, pos: { x, y: m.terrain.heightAt(x, z), z }, vel: { x: 0, y: 0, z: 0 },
    radius: 0.5, height: 1.8, targetable: true, damage: (dmg, by, w) => hits.push([dmg, by?.id ?? null, w]),
  });
  assert.equal(m.entities.get('x1'), decoy);
  assert.equal(decoy.alive, true);
  aimTurret(m, s);
  assert.equal(s.target, 'x1', 'the turret prefers the entity');
  assert.equal(m.targetById('x1'), decoy);
  for (let i = 0; i < 20 && !hits.length; i++) aimTurret(m, s);
  assert.ok(hits.length > 0, 'the sentry shot the entity');

  // A soldier's shot hits it; same-team shots pass through.
  hits.length = 0;
  const me = [...m.players.values()].find((p) => p.team === 0 && p.role === 'soldier');
  m.spawn(me);
  me.pos.x = x - 10; me.pos.z = z; me.pos.y = m.terrain.heightAt(me.pos.x, me.pos.z);
  const o = [me.pos.x, decoy.pos.y + 1, z];
  assert.equal(m.trace(o, [1, 0, 0], 50, 0, me.id).entity, decoy);
  assert.equal(m.trace(o, [1, 0, 0], 50, 1, me.id).entity, null, 'its own team skips it');
  m.damageEntity(decoy, 10, foe);
  assert.equal(hits.length, 0, 'no damage from its own team');

  // Blasts damage it, crediting the owner.
  m.blast([x, decoy.pos.y + 0.5, z], { dmg: 50, splash: 4, structMul: 1 }, { team: 0, owner: me, weapon: 'mine' });
  assert.equal(hits.length, 1);
  assert.equal(hits[0][1], me.id);
  assert.equal(hits[0][2], 'mine');

  // An entity's colliders block shots and report the entity.
  const wall = m.addEntity({ id: 'x2', team: 1, pos: { x: x - 5, y: decoy.pos.y, z }, vel: { x: 0, y: 0, z: 0 }, structure: true });
  const col = m.colliders.add({ kind: 'box', x: x - 5, z, yaw: 0, hx: 0.3, hz: 2, y0: decoy.pos.y - 1, top: decoy.pos.y + 3, owner: 'x2' });
  const h2 = m.trace(o, [1, 0, 0], 50, 0, me.id);
  assert.equal(h2.entity, wall);
  assert.ok(h2.t < 5.5);
  m.colliders.remove(col);
  m.removeEntity(decoy);
  assert.equal(decoy.alive, false);
  assert.equal(m.targetById('x1'), null);
});

test('blast credits kills to its owner and weapon', () => {
  const { m, foe } = turretScene({});
  const me = [...m.players.values()].find((p) => p.team === 0 && p.role === 'soldier');
  m.spawn(me);
  foe.hp = 5;
  const dies = [];
  const c = m.addClient((msg) => { if (msg.t === 'die') dies.push(msg); });
  c.player = me;
  m.blast([foe.pos.x, foe.pos.y + 0.5, foe.pos.z], { dmg: 90, splash: 4, structMul: 1 }, { team: 0, owner: me, weapon: 'mine' });
  assert.equal(foe.alive, false);
  assert.equal(me.kills, 1);
  assert.equal(dies[0].by, me.id);
  assert.equal(dies[0].w, 'mine');
});

// ---- shot, heal and projectile hooks (weapon mods)

/** Two soldiers on opposite teams, `gap` m apart along +x, the shooter team 1 facing the target. */
function duel(probe, gap = 10, soldiers = 1) {
  const { m } = hookMatch(probe, 5, soldiers);
  const [shooter, target] = [1, 0].map((team) => [...m.players.values()].find((p) => p.team === team && p.role === 'soldier'));
  for (const q of [shooter, target]) { m.spawn(q); q.spawnedAt = -99; q.bot = null; } // stand still
  // A flat stretch of ground along +x (inside the map, away from structures).
  const flat = (x0, z0) => [0, 4, 8, 12, 16, 20].every((d) => Math.abs(m.terrain.heightAt(x0 + d, z0) - m.terrain.heightAt(x0, z0)) < 0.15);
  let x0 = 0, z0 = 0;
  search: for (let z = -150; z <= 150; z += 10) for (let x = -150; x <= 150; x += 10) if (flat(x, z)) { x0 = x; z0 = z; break search; }
  const y = m.terrain.heightAt(x0, z0) + 0.2;
  shooter.pos.x = x0; shooter.pos.z = z0; shooter.pos.y = y;
  target.pos.x = x0 + gap; target.pos.z = z0; target.pos.y = y;
  const o = [x0, y + 1.2, z0];
  return { m, shooter, target, o };
}

test('hook modifyAttack reshapes damage, AR and crits', () => {
  const seen = [];
  const { m, shooter, target } = duel({
    modifyAttack(info, p) { seen.push({ ...info }); return { ...info, dmgMul: info.dmgMul * 2 / AIM.damageBonus, critAdd: -1 }; },
  });
  shooter.arsenal.cur = 'pistol';
  target.hp = target.maxHp = 100;
  attackOnce(m, shooter, target);
  assert.equal(seen.length, 1);
  assert.deepEqual([seen[0].weapon, seen[0].source, seen[0].dmg, seen[0].dmgMul], ['pistol', 'aim', WEAPON_COMBAT.pistol.dmg, 1], 'sees the data values');
  const lost = 100 - target.hp, [lo, hi] = WEAPON_COMBAT.pistol.dmg;
  assert.ok(lost >= lo * 2 && lost <= hi * 2, `doubled damage, got ${lost}`);
});

test('hook onHeal reports the hp a Nano Mender tick restored', () => {
  const heals = [];
  const { m, shooter, target } = duel({ onHeal(healer, to, amount) { heals.push([healer.id, to.id, amount]); } }, 5);
  // The mender fires at a wounded team-1 soldier standing 5 m away.
  const [healer, hurt] = [shooter, target];
  hurt.team = healer.team;
  hurt.hp = hurt.maxHp - 2;
  healer.arsenal.items.push('mender'); healer.arsenal.ammo.mender = Infinity;
  healer.arsenal.cur = 'mender';
  attackOnce(m, healer, hurt);
  assert.equal(heals.length, 1);
  assert.deepEqual(heals[0].slice(0, 2), [healer.id, hurt.id]);
  assert.ok(Math.abs(heals[0][2] - 2) < 1e-9, 'the actual hp restored, not the nominal heal');
  assert.equal(hurt.hp, hurt.maxHp);
});

test('hooks projectileImpact and onExplode: a system can absorb an impact, freeze a projectile, and see it explode', () => {
  const calls = [];
  let absorb = true;
  const { m, shooter, target } = duel({
    projectileImpact(taken, pr, at, hit) { calls.push(['impact', pr.kind, !!hit?.player]); if (absorb) { pr.stuck = true; pr.vel = [0, 0, 0]; return true; } return taken; },
    onExplode(pr, at, owner) { calls.push(['explode', pr.kind, owner?.id]); },
  }, 8);
  target.hp = target.maxHp = 500;
  // A grenade thrown straight at the target hits it: absorbed, it stays, then blows on its fuse.
  const o = [shooter.pos.x + 1, target.pos.y + 1.6, shooter.pos.z];
  m.launch('grenade', [...o], [24, 3, 0], shooter.team, shooter.id, null);
  for (let i = 0; i < 8; i++) m.tick(0.05);
  assert.deepEqual(calls[0], ['impact', 'grenade', true]);
  const pr = [...m.projectiles.values()][0];
  assert.ok(pr?.stuck, 'frozen where it landed');
  const at = [...pr.pos];
  for (let i = 0; i < 10; i++) m.tick(0.05);
  assert.deepEqual(pr.pos, at, 'a stuck projectile does not move');
  assert.equal(target.hp, 500);
  for (let i = 0; i < 40; i++) m.tick(0.05);
  assert.equal(m.projectiles.size, 0);
  assert.ok(target.hp < 500, 'the fuse blast hurts');
  assert.deepEqual(calls.at(-1), ['explode', 'grenade', shooter.id]);
  // Not absorbed: normal behaviour (rocket explodes on impact, hook still sees the explosion).
  absorb = false; calls.length = 0;
  m.launch('rocket', [...o], [55, 0, 0], shooter.team, shooter.id, null);
  for (let i = 0; i < 6; i++) m.tick(0.05);
  assert.deepEqual(calls.map((c) => c[0]), ['impact', 'explode']);
});

test('hook canSprint stops bots from sprinting', () => {
  const fastest = (allow) => {
    const m = new Match({ seed: 5, soldiers: 2, systems: [() => ({ id: 'probe', canSprint: () => allow })] });
    let top = 0;
    for (let i = 0; i < 20 * 60; i++) {
      m.tick(0.05);
      for (const p of m.players.values()) if (p.bot && p.alive) top = Math.max(top, Math.hypot(p.vel.x, p.vel.z) / getRace(p.race).speed);
    }
    return top;
  };
  assert.ok(fastest(true) > JOG_SPEED * 1.2, 'bots sprint by default');
  assert.ok(fastest(false) <= JOG_SPEED * 1.02, 'and walk when a system says no');
});

test('a structure placed on a soldier pushes their whole body out, and the client is corrected', () => {
  const m = new Match({ seed: 7, soldiers: 0 });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'T', race: 'graven', team: 0, role: 'soldier' });
  for (let i = 0; i < 80; i++) m.tick(0.05);
  const p = [...m.players.values()].find((q) => !q.bot);
  assert.ok(p.alive);
  const base = m.teams[0].stronghold;
  // Put the soldier where a barracks-sized structure is about to go, centre just outside its edge.
  const x = base.x + 40, z = base.z;
  p.pos = { x: x + 3.2, y: m.terrain.heightAt(x + 3.2, z), z };
  got.length = 0;
  m.addStructure(0, 'armory', x, z, 0, 0);
  assert.equal(m.bodyBlocked(p, p.pos.x, p.pos.y, p.pos.z), false);
  assert.ok(got.some((g) => g.t === 'correct'));
});

test('safety net: a soldier left inside a solid is moved out within half a second', () => {
  const m = new Match({ seed: 7, soldiers: 1 });
  for (let i = 0; i < 80; i++) m.tick(0.05);
  const bot = [...m.players.values()].find((q) => q.bot && q.alive);
  const s = m.teams[bot.team].stronghold;
  bot.pos = { x: s.x, y: m.terrain.heightAt(s.x, s.z) + 0.5, z: s.z }; // inside the stronghold
  for (let i = 0; i < 12; i++) m.tick(0.05);
  assert.equal(m.bodyBlocked(bot, bot.pos.x, bot.pos.y, bot.pos.z), false);
});

test('hook respawnDelay changes how long a dead soldier waits (at least 1 s)', () => {
  const delayOf = (fn) => {
    const m = new Match({ seed: 5, soldiers: 2, systems: [() => ({ id: 'probe', respawnDelay: fn })] });
    const v = [...m.players.values()][0];
    let sent = null;
    m.addClient((msg) => { if (msg.t === 'die') sent = msg.respawn; }).player = { team: 0, id: -1 };
    m.kill(v, null, null, false);
    return [v.respawnAt - m.time, sent];
  };
  assert.equal(delayOf((s) => s)[0], MATCH.respawnTime);
  assert.equal(delayOf((s) => s - 2)[0], MATCH.respawnTime - 2);
  assert.equal(delayOf((s) => s - 100)[0], 1, 'never below one second');
  assert.equal(delayOf((s) => s - 2)[1], MATCH.respawnTime - 2);
});

test('people deploy when they choose (not before the respawn wait); bots deploy at once', () => {
  const m = new Match({ seed: 7, soldiers: 1 });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', name: 'T', race: 'terran', team: 0, role: 'soldier' });
  const p = c.player;
  for (let i = 0; i < (MATCH.firstSpawnTime + 5) * 20; i++) m.tick(0.05);
  assert.equal(p.alive, false, 'no auto-deploy for people');
  assert.ok([...m.players.values()].some((q) => q.bot && q.alive), 'bots deploy by themselves');
  m.message(c, { t: 'deploy' });
  m.tick(0.05);
  assert.equal(p.alive, true);
  // Queued early: deploys only once the wait is over.
  m.kill(p, null, null, true);
  m.message(c, { t: 'deploy' });
  m.tick(0.05);
  assert.equal(p.alive, false);
  for (let i = 0; i < (MATCH.respawnTime + 0.5) * 20; i++) m.tick(0.05);
  assert.equal(p.alive, true);
  // Cancelling a queued deploy.
  m.kill(p, null, null, true);
  m.message(c, { t: 'deploy' });
  m.message(c, { t: 'deploy', on: false });
  for (let i = 0; i < (MATCH.respawnTime + 1) * 20; i++) m.tick(0.05);
  assert.equal(p.alive, false);
});

test('hook filterMessage trims or drops broadcasts, welcomes and snapshots per receiver', () => {
  const probe = () => ({
    id: 'probe',
    filterMessage(msg, p) {
      if (msg.t === 'sys' && p.team === 1) return null;            // dropped for team 1
      if (msg.t === 'snap') return { ...msg, ps: [] };              // trimmed copy
      if (msg.t === 'welcome') return { ...msg, probed: p.id };
      return msg;
    },
  });
  const m = new Match({ seed: 4, soldiers: 1, systems: [...SYSTEMS, probe], settings: { vision: false } });
  const got = [[], []];
  const c0 = m.addClient((msg) => got[0].push(msg)), c1 = m.addClient((msg) => got[1].push(msg));
  m.message(c0, { t: 'join', name: 'A', team: 0 });
  m.message(c1, { t: 'join', name: 'B', team: 1 });
  assert.equal(got[0].find((g) => g.t === 'welcome').probed, c0.player.id);
  m.broadcast({ t: 'sys', m: 'hello' });
  assert.ok(got[0].some((g) => g.t === 'sys' && g.m === 'hello'));
  assert.ok(!got[1].some((g) => g.t === 'sys' && g.m === 'hello'));
  run(m, MATCH.firstSpawnTime + 1);
  const snap = got[0].filter((g) => g.t === 'snap').at(-1);
  assert.deepEqual(snap.ps, []);
  assert.equal(m.outgoing({ t: 'x' }, c0.player).t, 'x');
});
