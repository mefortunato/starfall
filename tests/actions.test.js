// The action system (shared/game/actions.js, systems/actions.js; contract docs/contracts/combat.md "Wave 2"):
// validation, global and per-action cooldowns, casts, every weapon special's main rule, programs and utilities as
// actions, gear that modifies or grants actions, and register() / provide() for other systems.
// The clock is stepped by hand (m.time) and the actions system ticked directly, so only what a test drives moves.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES, PROJECTILES, WEAPONS } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { makeItem } from '../shared/game/items.js';
import { makeArsenal } from '../shared/game/arsenal.js';
import { canPlace } from '../shared/game/rules.js';
import { ACTIONS, ACTION_CONFIG, STATUSES } from '../shared/game/actions-data.js';
import { WEAPON_MODS } from '../shared/game/weapon-mods-data.js';
import { COMBAT } from '../shared/game/combat-data.js';
COMBAT.pvpDamage = 1; // these tests assert raw damage numbers; the soldier-vs-soldier scale is tested in combat.test.js

const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };
const sureHit = () => ({ id: 'surehit', modifyAttack: (info) => ({ ...info, noMiss: true }) });

/**
 * Soldier `p` (a person, team 0, every weapon, `got` collects what the client receives) and enemies in a line along +x
 * (`gap` m, then 6 m apart), frozen on flat ground. Attacks are recorded in `attacks` (with the final attack info).
 */
function scene({ gear = [], foes = 1, gap = 10, weapon = 'carbine', extra = [], sure = true } = {}) {
  const attacks = [];
  const probe = () => ({ id: 'probe', onAttack: (a, id, result, info) => { if (!info.heal) attacks.push({ a, id, ...result, info }); } });
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ seed: 9, soldiers: 4, systems: [...SYSTEMS, ...(sure ? [sureHit] : []), probe, ...extra], settings: { extras: false, opening: false, outposts: false, fields: false } });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race: 'terran', team: 0, role: 'soldier' });
  const p = c.player;
  tick(m, MATCH.firstSpawnTime * 20 + 10);
  // The flattest 36 m strip within 150 m of the centre (the rolling grassland has no perfectly flat ground).
  const unevenness = (x0, z0) => Math.max(...[6, 12, 18, 24, 30, 36].map((d) => Math.abs(m.terrain.heightAt(x0 + d, z0) - m.terrain.heightAt(x0, z0))));
  let x0 = 0, z0 = 0, best = Infinity;
  for (let z = -150; z <= 150; z += 10) for (let x = -150; x <= 150; x += 10) { const u = unevenness(x, z); if (u < best) { best = u; x0 = x; z0 = z; } }
  const y = m.terrain.heightAt(x0, z0) + 0.2;
  const stand = (q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; q.spawnedAt = -99; q.bot = null; };
  const others = [...m.players.values()].filter((q) => q !== p && q.role === 'soldier');
  const enemies = others.filter((q) => q.team === 1).slice(0, foes);
  const friend = others.find((q) => q.team === 0);
  for (const q of [...enemies, friend]) { m.spawn(q); q.hp = q.maxHp = 1000; }
  for (const q of others) if (!enemies.includes(q) && q !== friend) { q.alive = false; q.respawnAt = 1e9; q.bot = null; }
  stand(p, x0, z0);
  p.arsenal = makeArsenal({ primary: 'carbine', mender: true, grenades: true }, m.statsOf(p));
  p.arsenal.items.push(...['scatter', 'rail', 'launcher'].filter((w) => !p.arsenal.items.includes(w)));
  for (const w of p.arsenal.items) p.arsenal.ammo[w] = WEAPONS[w].count ?? WEAPONS[w].mag ?? Infinity;
  p.arsenal.cur = weapon;
  enemies.forEach((q, i) => stand(q, x0 + gap + i * 6, z0));
  stand(friend, x0 + 3, z0 + 3);
  friend.hp = friend.maxHp - 100;
  for (const g of gear) {
    const [base, tier = 1, traits = []] = Array.isArray(g) ? g : [g];
    assert.ok(m.inventory.give(p, m.inventory.newItem(makeItem(base, tier, traits)), { equip: true }), `equip ${base}`);
  }
  m.refreshStats(p);
  got.length = 0;
  const sys = m.systems.find((s) => s.id === 'actions');
  const id = (q) => m.combat.idOf(q);
  const [e, e2] = enemies;
  /** Advances the clock; the actions system (casts, statuses) runs each step. */
  const step = (seconds) => { for (let t = 0; t < seconds - 1e-9; t += 0.05) { m.time += 0.05; sys.tick(0.05); } };
  /** Waits out the global cooldown. */
  const gcd = () => step(ACTION_CONFIG.gcd + 0.1);
  const hold = (w) => { p.arsenal.cur = w; m.refreshStats(p); };
  const use = (aid, target = e, at = null) => m.actions.use(p, aid, target ? id(target) : null, at);
  const last = (t) => got.filter((g) => g.t === t).at(-1);
  const by = (aid) => attacks.filter((a) => a.info.source === aid);
  return { m, p, c, e, e2, enemies, friend, got, attacks, x0, z0, y, stand, id, step, gcd, hold, use, last, by, sys };
}
/** Damage of an attack before the crit multiplier. */
const plain = (a) => a.n / (a.r === 2 ? 1.5 : 1);
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

/** A finished turret of `team` at the first valid spot near that team's base. */
function turretOf(m, team, type = 'sentry') {
  const b = m.map.bases[team];
  for (let r = 20; r < 80; r += 4) for (let a = 0; a < 6.28; a += 0.4) {
    const res = canPlace({ ...m.placementContext(team), flux: 1e9 }, team, type, b.x + Math.sin(a) * r, b.z + Math.cos(a) * r, 0);
    if (res.ok) return m.addStructure(team, type, res.x, res.z, res.rot, 1);
  }
  throw new Error('no spot');
}

// ---------------------------------------------------------------- registry and availability

test('every record has the contract fields and a handler; ids follow the naming rules', () => {
  const { m } = scene();
  for (const rec of Object.values(ACTIONS)) {
    const got = m.actions.get(rec.id);
    assert.ok(got, rec.id);
    for (const k of ['id', 'name', 'kind', 'icon', 'target', 'range', 'los', 'cooldown', 'gcd', 'cast', 'castBreak', 'cost', 'requires', 'desc']) assert.ok(k in got, `${rec.id}.${k}`);
    assert.ok(['weapon', 'program', 'utility', 'perk', 'gear', 'basic'].includes(got.kind));
    assert.ok(['enemy', 'friendly', 'self', 'ground', 'any'].includes(got.target));
    if (got.kind === 'weapon' || got.kind === 'program' || got.kind === 'utility') assert.ok(got.id.startsWith(got.kind === 'weapon' ? got.requires.weapon ?? got.requires.carry : got.kind), got.id);
  }
  assert.equal(m.actions.get('nope'), null);
  assert.equal(m.systems.some((s) => s.id === 'actions'), true);
});

test('available(p) follows the weapon in hand, equipped programs, utilities and granted gear', () => {
  const s = scene({ weapon: 'pistol' });
  const has = (id) => s.m.actions.available(s.p).includes(id);
  assert.ok(has('basic.reload') && has('pistol.quickdraw') && has('grenade.throw'));
  assert.ok(!has('carbine.burst') && !has('mender.surge'));
  s.hold('carbine');
  assert.ok(has('carbine.burst') && has('carbine.suppress') && !has('pistol.quickdraw'));
  s.hold('mender');
  assert.ok(has('mender.surge') && !has('carbine.burst'));
  assert.ok(!has('program.blink') && !has('gear.adrenal_surge'));
  assert.ok(m_inv(s, 'program.blink') && has('program.blink'));
  m_inv(s, 'implant.adrenal');
  assert.ok(has('gear.adrenal_surge'));
  s.p.arsenal.items = s.p.arsenal.items.filter((w) => w !== 'grenade');
  assert.ok(!has('grenade.throw'), 'no grenades carried');
  s.p.alive = false;
  assert.deepEqual(s.m.actions.available(s.p), []);
});
const m_inv = (s, base, tier = 1, traits = []) => s.m.inventory.give(s.p, s.m.inventory.newItem(makeItem(base, tier, traits)), { equip: true });

test('the actions message lists what you can use and is re-sent only when it changes', () => {
  const s = scene();
  s.sys.tick(0.05);
  const first = s.last('actions');
  assert.ok(first.list.some((a) => a.id === 'carbine.burst' && a.readyAt === 0));
  assert.equal(first.gcd, 0);
  const n = s.got.filter((g) => g.t === 'actions').length;
  s.sys.tick(0.05); s.sys.tick(0.05);
  assert.equal(s.got.filter((g) => g.t === 'actions').length, n, 'nothing changed, nothing sent');
  assert.equal(s.use('carbine.burst'), null);
  s.sys.tick(0.05);
  const after = s.last('actions');
  assert.ok(after.gcd > 0);
  assert.ok(after.list.find((a) => a.id === 'carbine.burst').readyAt > s.m.time);
  s.hold('pistol');
  s.sys.tick(0.05);
  assert.ok(!s.last('actions').list.some((a) => a.id === 'carbine.burst') && s.last('actions').list.some((a) => a.id === 'pistol.quickdraw'));
});

// ---------------------------------------------------------------- validation

test('use() refuses: unknown id, not available, dead, no target, wrong target, range, line of sight', () => {
  const s = scene();
  const { m, p, e, friend } = s;
  assert.equal(s.use('nope'), 'unknown');
  assert.equal(s.use('rail.aimed'), 'unavailable', 'the rail is not in hand');
  assert.equal(s.use('carbine.burst', null), 'no_target');
  assert.equal(s.use('carbine.burst', friend), 'bad_target', 'a friend is no target for an attack');
  assert.equal(s.use('carbine.burst', 'p99999'), 'bad_target');
  assert.equal(m.actions.use(p, 'carbine.burst', 'garbage'), 'bad_target');
  m.combat.setTarget(p, s.id(friend));
  assert.equal(m.actions.use(p, 'carbine.burst', null), 'bad_target', 'the selected target is used when none is named');
  m.combat.setTarget(p, s.id(e));
  assert.equal(m.actions.use(p, 'mender.surge', null), 'unavailable');
  s.hold('scatter');
  assert.equal(s.use('scatter.pointblank'), 'range', '10 m is outside 8 m');
  s.stand(e, s.x0 + 6, s.z0);
  // A wall in between.
  const wall = m.colliders.add({ kind: 'box', x: s.x0 + 3, z: s.z0, yaw: 0, hx: 0.5, hz: 8, y0: s.y - 2, top: s.y + 8, owner: 'blocker' });
  assert.equal(s.use('scatter.pointblank'), 'los');
  m.colliders.remove(wall);
  m.combat.setTarget(p, null);
  assert.equal(m.actions.use(p, 'scatter.pointblank', s.id(e)), null, 'an explicit target needs no selection');
  p.alive = false;
  assert.equal(s.use('scatter.concuss'), 'dead');
});

test('global cooldown, per-action cooldowns, ammo and reload', () => {
  const s = scene();
  const { m, p } = s;
  assert.equal(s.use('carbine.burst'), null);
  assert.equal(s.use('carbine.suppress'), 'gcd');
  assert.equal(m.actions.gcdUntil(p), m.time + ACTION_CONFIG.gcd);
  s.gcd();
  assert.equal(s.use('carbine.burst'), 'cooldown');
  assert.ok(near(m.actions.readyAt(p, 'carbine.burst'), m.time - ACTION_CONFIG.gcd - 0.1 + ACTIONS['carbine.burst'].cooldown));
  assert.equal(s.use('carbine.suppress'), null);
  assert.equal(s.use('basic.reload'), null, 'basic.reload is not on the global cooldown');
  assert.equal(p.arsenal.reloading, 'carbine');
  s.step(ACTIONS['carbine.burst'].cooldown);
  assert.equal(s.use('carbine.burst'), 'reloading');
  p.arsenal.reloading = null;
  p.arsenal.ammo.carbine = 2;
  assert.equal(s.use('carbine.burst'), 'ammo');
  p.arsenal.ammo.carbine = 30;
  assert.equal(s.use('basic.reload'), 'no_reload', 'a full magazine');
  assert.equal(s.use('carbine.burst'), null);
  assert.equal(p.arsenal.ammo.carbine, 27, 'burst spends its rounds');
});

test('the action message validates and answers with act, actions and err events', () => {
  const s = scene();
  s.m.message(s.c, { t: 'action', id: 'carbine.burst', target: s.id(s.e) });
  const act = s.last('act');
  assert.deepEqual({ ...act, at: undefined }, { t: 'act', a: s.id(s.p), id: 'carbine.burst', v: s.id(s.e), at: undefined });
  assert.ok(s.last('actions').gcd > 0, 'synced right away');
  s.m.message(s.c, { t: 'action', id: 'carbine.suppress', target: s.id(s.e) });
  assert.deepEqual(s.last('err'), { t: 'err', m: 'Not ready yet', id: 'carbine.suppress', code: 'gcd' });
  s.m.message(s.c, { t: 'action', id: 7 }); // ignored
  s.gcd();
  s.m.message(s.c, { t: 'action', id: 'grenade.throw', at: [1e9, 0] });
  assert.equal(s.last('err').code, 'bad_ground');
  const quiet = scene();
  quiet.m.message(quiet.c, { t: 'action', id: 'carbine.burst', target: quiet.id(quiet.friend) });
  assert.equal(quiet.last('err').code, 'bad_target');
});

// ---------------------------------------------------------------- casts

test('Aimed Shot is a 2 s cast: nothing happens until it finishes, then a high-crit rail shot', () => {
  const s = scene({ weapon: 'rail', gap: 40 });
  const { m, p } = s;
  assert.equal(s.use('rail.aimed'), null);
  assert.equal(m.actions.casting(p).id, 'rail.aimed');
  assert.ok(near(m.actions.casting(p).until, m.time + 2));
  assert.ok(near(s.last('cast').until, m.time + 2, 0.01));
  assert.equal(s.use('rail.overload'), 'casting');
  s.step(1.5);
  assert.equal(s.attacks.length, 0);
  assert.equal(p.arsenal.ammo.rail, 5, 'no ammo spent yet');
  s.step(0.6);
  assert.equal(s.by('rail.aimed').length, 1);
  const a = s.by('rail.aimed')[0];
  assert.equal(a.info.weapon, 'rail');
  assert.ok(near(a.info.critAdd, ACTIONS['rail.aimed'].params.critAdd));
  assert.ok(near(a.info.dmgMul, ACTIONS['rail.aimed'].params.dmgMul) && a.info.dmgMul > 1);
  assert.equal(p.arsenal.ammo.rail, 4);
  assert.equal(m.actions.casting(p), null);
  assert.deepEqual(s.last('cast'), { t: 'cast', id: 'rail.aimed', until: null, why: 'done' });
  assert.ok(m.actions.readyAt(p, 'rail.aimed') > m.time + 10);
});

test('a cast breaks when you move or take a big hit, and a broken cast costs nothing', () => {
  const s = scene({ weapon: 'rail', gap: 40 });
  const { m, p } = s;
  // Moving.
  assert.equal(s.use('rail.aimed'), null);
  s.step(0.5);
  p.pos.x += ACTION_CONFIG.castMoveTolerance / 2;
  s.step(0.1);
  assert.ok(m.actions.casting(p), 'a small shuffle is fine');
  p.pos.x += ACTION_CONFIG.castMoveTolerance;
  s.step(0.1);
  assert.equal(m.actions.casting(p), null);
  assert.deepEqual(s.last('cast'), { t: 'cast', id: 'rail.aimed', until: null, why: 'move' });
  s.step(3);
  assert.equal(s.attacks.length, 0);
  assert.equal(m.actions.readyAt(p, 'rail.aimed'), 0, 'no cooldown for a broken cast');
  assert.equal(m.actions.gcdUntil(p) <= m.time, true, 'and no global cooldown');
  // Damage: a scratch does not break it, a big hit does.
  assert.equal(s.use('rail.aimed'), null);
  m.damagePlayer(p, ACTION_CONFIG.castBreakDamage / 4, s.e, 'carbine');
  assert.ok(m.actions.casting(p));
  m.damagePlayer(p, ACTION_CONFIG.castBreakDamage * 2, s.e, 'carbine');
  assert.equal(m.actions.casting(p), null);
  assert.equal(s.last('cast').why, 'damage');
  // Cancel, weapon switch, target lost, death.
  assert.equal(s.use('rail.aimed'), null);
  m.message(s.c, { t: 'cancel' });
  assert.equal(s.last('cast').why, 'cancel');
  assert.equal(s.use('rail.aimed'), null);
  s.hold('carbine');
  s.step(0.1);
  assert.equal(s.last('cast').why, 'weapon');
  s.hold('rail');
  assert.equal(s.use('rail.aimed'), null);
  s.e.alive = false;
  s.step(0.1);
  assert.equal(s.last('cast').why, 'target');
  s.e.alive = true;
  assert.equal(s.use('rail.aimed'), null);
  m.kill(p, s.e, 'carbine');
  assert.equal(s.last('cast').why, 'dead');
  assert.equal(m.actions.casting(p), null);
});

test('a cast is checked again when it finishes (a target that walked out of range makes it fail)', () => {
  const s = scene({ weapon: 'rail', gap: 30 });
  assert.equal(s.use('rail.aimed'), null);
  s.step(1);
  s.e.pos.x = s.x0 + 300;
  // Out of rail range (120 m) is also out of the caster's own sight (80 m), and an unseen enemy fails as bad_target first
  // (2c0a751). A teammate standing by the target keeps it in the team's vision, so this checks the range itself.
  s.stand(s.friend, s.x0 + 300, s.z0 + 3);
  s.step(1.2);
  assert.equal(s.attacks.length, 0);
  assert.equal(s.last('cast').why, 'range');
  assert.equal(s.m.actions.casting(s.p), null);
});

test('auto-attack pauses during a cast and comes back after it; the fight stays engaged (DESIGN §16.8)', () => {
  const s = scene({ weapon: 'rail', gap: 40 });
  s.m.combat.setTarget(s.p, s.id(s.e));
  s.m.combat.setAttack(s.p, true);
  assert.equal(s.use('rail.aimed'), null);
  assert.ok(s.m.actions.casting(s.p));
  assert.equal(s.m.combat.engagedOf(s.p), s.id(s.e), 'still engaged while casting');
  s.step(2.1);
  assert.equal(s.m.actions.casting(s.p), null);
  assert.equal(s.m.combat.attacking(s.p), true);
});

// ---------------------------------------------------------------- weapon specials

test('carbine.burst: three quick rolls with a little AR; Burst Converter adds a fourth', () => {
  const s = scene();
  assert.equal(s.use('carbine.burst'), null);
  const rolls = s.by('carbine.burst');
  assert.equal(rolls.length, 3);
  for (const r of rolls) assert.ok(r.info.weapon === 'carbine' && near(r.info.arMul, ACTIONS['carbine.burst'].params.arMul) && r.r > 0);
  const mod = scene({ gear: ['mod.burst'] });
  assert.equal(mod.use('carbine.burst'), null);
  assert.equal(mod.by('carbine.burst').length, 3 + WEAPON_MODS.specials.burstExtraRolls);
  assert.equal(mod.p.arsenal.ammo.carbine, 30 - 4);
});

test('carbine.suppress: a hit cuts the target\'s AR for 6 s, then it wears off', () => {
  const s = scene();
  const base = s.m.statsOf(s.e).ar;
  assert.equal(s.use('carbine.suppress'), null);
  assert.ok(near(s.m.statsOf(s.e).ar, base * STATUSES.suppressed.stats.ar));
  assert.ok(s.m.actions.hasStatus(s.e, 'suppressed'));
  assert.ok(s.m.combat.hitChance(s.e, s.id(s.p)) < s.m.combat.hitChance(s.p, s.id(s.e)) + 1);
  s.step(STATUSES.suppressed.duration - 0.5);
  assert.ok(near(s.m.statsOf(s.e).ar, base * 0.7));
  s.step(1);
  assert.ok(near(s.m.statsOf(s.e).ar, base));
  assert.ok(!s.m.actions.hasStatus(s.e, 'suppressed'));
  // Only soldiers can be suppressed.
  s.gcd(); s.step(14);
  assert.equal(s.m.actions.use(s.p, 'carbine.suppress', 'a1'), 'bad_target');
});

test('scatter.pointblank: huge damage, only under 8 m', () => {
  const s = scene({ weapon: 'scatter', gap: 7 });
  assert.equal(s.use('scatter.pointblank'), null);
  const a = s.by('scatter.pointblank')[0];
  assert.equal(a.info.dmgMul, ACTIONS['scatter.pointblank'].params.dmgMul);
  assert.ok(plain(a) >= 32 * 3 - 1 && plain(a) <= 50 * 3 + 1, `hit for ${a.n}`);
  assert.equal(s.p.arsenal.ammo.scatter, 5);
  s.gcd(); s.step(8);
  s.e.pos.x = s.x0 + 9;
  assert.equal(s.use('scatter.pointblank'), 'range');
});

test('scatter.concuss: knocks the soldier back and slows it briefly', () => {
  const s = scene({ weapon: 'scatter', gap: 8 });
  s.e.bot = { onHurt() {} }; // bots take the push as velocity
  const speed = s.m.statsOf(s.e).speed;
  assert.equal(s.use('scatter.concuss'), null);
  assert.ok(s.e.vel.x > 5, `pushed away along +x, got ${s.e.vel.x}`);
  assert.ok(near(s.m.statsOf(s.e).speed, speed * STATUSES.concussed.stats.speed));
  s.step(STATUSES.concussed.duration + 0.1);
  assert.ok(near(s.m.statsOf(s.e).speed, speed));
  // A person gets a push message instead.
  const q = scene({ weapon: 'scatter', gap: 8 });
  const msgs = [];
  q.e.client = { send: (msg) => msgs.push(msg) };
  assert.equal(q.use('scatter.concuss'), null);
  assert.ok(msgs.some((g) => g.t === 'push' && g.v[0] > 5));
});

test('rail.overload ignores part of DEF: better AR and damage than a plain shot', () => {
  const s = scene({ weapon: 'rail', gap: 40 });
  assert.equal(s.use('rail.overload'), null);
  const a = s.by('rail.overload')[0];
  assert.equal(a.info.arMul, ACTIONS['rail.overload'].params.arMul);
  assert.equal(a.info.dmgMul, ACTIONS['rail.overload'].params.dmgMul);
  assert.ok(s.m.combat.hitChance(s.p, s.id(s.e), { arMul: a.info.arMul }) > s.m.combat.hitChance(s.p, s.id(s.e)));
});

test('launcher.demolition doubles damage to structures; Cluster Warhead adds bomblets', () => {
  const s = scene({ weapon: 'launcher', gap: 30 });
  assert.equal(s.use('launcher.demolition'), null);
  const pr = [...s.m.projectiles.values()].find((q) => q.action === 'launcher.demolition');
  assert.ok(pr, 'the rocket carries the action');
  assert.ok(near(pr.def.structMul, PROJECTILES.rocket.structMul * ACTIONS['launcher.demolition'].params.structMul));
  assert.ok(!s.m.projectiles.get(pr.id + 1));

  const count = (gear, action) => {
    const t = scene({ weapon: 'launcher', gap: 30, gear });
    assert.equal(t.use(action), null);
    const rocket = [...t.m.projectiles.values()].find((q) => q.action === action);
    t.got.length = 0;
    t.m.explode(rocket, [t.x0 + 30, t.y + 1, t.z0]);
    return t.got.filter((g) => g.t === 'boom' && g.kind === 'shell').length;
  };
  assert.equal(count([], 'launcher.demolition'), 0);
  assert.equal(count(['mod.cluster'], 'launcher.demolition'), 4 * WEAPON_MODS.specials.clusterMul['launcher.demolition']);
  assert.equal(count(['mod.cluster'], 'launcher.shrapnel'), 4);
});

test('a demolition rocket really hurts a structure twice as much', () => {
  const dmg = (action) => {
    const s = scene({ weapon: 'launcher', gap: 30 });
    const t = turretOf(s.m, 1);
    s.stand(s.p, t.x - 25, t.z);
    s.p.arsenal.cur = 'launcher';
    t.hp = t.maxHp;
    assert.equal(s.m.actions.use(s.p, action, s.id(t)), null);
    const rocket = [...s.m.projectiles.values()].find((q) => q.action === action);
    s.m.explode(rocket, [t.x, t.y + 1, t.z]);
    return t.maxHp - t.hp;
  };
  const demo = dmg('launcher.demolition'), shrap = dmg('launcher.shrapnel');
  assert.ok(demo > 0 && shrap > 0);
  assert.ok(demo > shrap * 2, `${demo} vs ${shrap}`);
});

test('launcher.shrapnel: a wide blast that slows every enemy soldier it touches', () => {
  const s = scene({ weapon: 'launcher', gap: 30, foes: 2 });
  s.stand(s.e2, s.x0 + 33, s.z0);
  assert.equal(s.use('launcher.shrapnel'), null);
  const pr = [...s.m.projectiles.values()].find((q) => q.action === 'launcher.shrapnel');
  assert.ok(near(pr.def.splash, PROJECTILES.rocket.splash * ACTIONS['launcher.shrapnel'].params.splashMul));
  s.m.explode(pr, [s.x0 + 31, s.y + 1, s.z0]);
  for (const q of [s.e, s.e2]) assert.ok(s.m.actions.hasStatus(q, 'shrapnel'), `soldier ${q.id}`);
  s.step(STATUSES.shrapnel.duration + 0.1);
  assert.ok(!s.m.actions.hasStatus(s.e, 'shrapnel'));
});

test('pistol.quickdraw: two instant rolls', () => {
  const s = scene({ weapon: 'pistol' });
  assert.equal(s.use('pistol.quickdraw'), null);
  assert.equal(s.by('pistol.quickdraw').length, 2);
  assert.equal(s.p.arsenal.ammo.pistol, WEAPONS.pistol.mag - 2);
});

test('mender.surge: one big heal on a friendly soldier; nothing to heal is refused', () => {
  const s = scene({ weapon: 'mender' });
  const hp = s.friend.hp;
  assert.equal(s.use('mender.surge', s.friend), null);
  const gained = s.friend.hp - hp;
  assert.ok(gained >= 55 - 1e-6 && gained <= 70 + 1e-6, `healed ${gained}`);
  assert.deepEqual(s.last('hit') && { heal: s.last('hit').heal, w: s.last('hit').w, v: s.last('hit').v }, { heal: 1, w: 'mender.surge', v: s.id(s.friend) });
  s.friend.hp = s.friend.maxHp;
  s.gcd(); s.step(12);
  assert.equal(s.use('mender.surge', s.friend), 'need_heal');
  assert.equal(s.use('mender.surge', s.e), 'bad_target', 'the surge is for friends');
  s.friend.hp = 10;
  s.stand(s.friend, s.x0 + 30, s.z0);
  assert.equal(s.use('mender.surge', s.friend), 'range');
});

test('mender.surge repairs a hurt friendly structure', () => {
  const s = scene({ weapon: 'mender' });
  const t = turretOf(s.m, 0);
  s.stand(s.p, t.x - 6, t.z);
  t.hp = t.maxHp - 150;
  assert.equal(s.use('mender.surge', { id: `s${t.id}` }), null);
  assert.ok(t.hp > t.maxHp - 150 + 100);
});

test('grenade.throw: uses a grenade, lands on the ground spot or rolls at an enemy', () => {
  const s = scene({ weapon: 'pistol' });
  assert.equal(s.p.arsenal.ammo.grenade, 2);
  assert.equal(s.use('grenade.throw', null, [s.x0 + 15, s.z0]), null);
  const pr = [...s.m.projectiles.values()].find((q) => q.kind === 'grenade');
  assert.ok(pr && pr.action === 'grenade.throw' && pr.owner === s.p.id);
  assert.equal(s.p.arsenal.ammo.grenade, 1);
  s.gcd(); s.step(2.5);
  assert.equal(s.use('grenade.throw', null, [s.x0 + 80, s.z0]), 'range');
  assert.equal(s.use('grenade.throw', null, null), 'no_target');
  assert.equal(s.use('grenade.throw', s.e), null, 'at an enemy: a roll');
  assert.equal(s.by('grenade.throw').length, 1);
  assert.equal(s.by('grenade.throw')[0].info.weapon, 'grenade');
  assert.equal(s.p.arsenal.ammo.grenade, 0);
  s.gcd(); s.step(2.5);
  assert.equal(s.use('grenade.throw', null, [s.x0 + 15, s.z0]), 'ammo');
  assert.ok(![...s.m.projectiles.values()].every((q) => q.kind !== 'grenade'));
});

// ---------------------------------------------------------------- gear changes specials

test('Piercing Coil: the aimed shot also hits one enemy behind the target; without it, only the target', () => {
  const run = (gear) => {
    const s = scene({ weapon: 'rail', gap: 30, foes: 2, gear });
    assert.equal(s.use('rail.aimed'), null);
    s.step(2.1);
    return s.by('rail.aimed');
  };
  assert.equal(run([]).length, 1);
  const hits = run(['mod.pierce']);
  assert.equal(hits.length, 2);
  assert.ok(near(hits[1].info.dmgMul / hits[0].info.dmgMul, WEAPON_MODS.specials.pierce.dmgMul));
  // An enemy off to the side is not in the line.
  const s = scene({ weapon: 'rail', gap: 30, foes: 2, gear: ['mod.pierce'] });
  s.stand(s.e2, s.x0 + 36, s.z0 + 8);
  assert.equal(s.use('rail.aimed'), null);
  s.step(2.1);
  assert.equal(s.by('rail.aimed').length, 1);
});

test('Overcharge improves the aimed shot\'s crit chance; the headshot trait adds crit to every special', () => {
  const crit = (gear, weapon, action) => {
    const s = scene({ weapon, gap: 6, gear });
    assert.equal(s.use(action), null);
    if (ACTIONS[action].cast) s.step(ACTIONS[action].cast + 0.1);
    return s.by(action)[0].info.critAdd;
  };
  const base = ACTIONS['rail.aimed'].params.critAdd;
  assert.ok(near(crit([], 'rail', 'rail.aimed'), base));
  assert.ok(near(crit(['mod.overcharge'], 'rail', 'rail.aimed'), base + 0.6 * WEAPON_MODS.specials.overchargeCrit));
  assert.ok(near(crit([], 'scatter', 'scatter.pointblank'), 0));
  const head = [['implant.optic', 1, [{ id: 'headshot', roll: 1 }]]];
  const got = crit(head, 'scatter', 'scatter.pointblank');
  assert.ok(got > 0.04, `headshot crit ${got}`);
});

test('without gear, specials change nothing else about attacks (auto-attacks are untouched)', () => {
  const s = scene({ gear: ['mod.pierce'], weapon: 'rail', foes: 2, gap: 20 });
  s.m.combat.setTarget(s.p, s.id(s.e));
  s.m.combat.setAttack(s.p, true);
  s.m.time += 2; s.m.combat.tick(0.05);
  assert.equal(s.attacks.length, 1, 'an auto-attack rail shot hits only its target');
});

// ---------------------------------------------------------------- programs and utilities

test('program actions: blink toward the target, cooldown from the item, GCD in between', () => {
  const s = scene({ gear: ['program.blink'], gap: 10 });
  const { m, p } = s;
  assert.ok(m.actions.available(p).includes('program.blink'));
  const x = p.pos.x;
  assert.equal(s.use('program.blink'), null);
  assert.ok(p.pos.x - x > 4, `blinked toward the target, moved ${p.pos.x - x}`);
  assert.ok(s.e.pos.x - p.pos.x > 0.5, 'but stopped short of it');
  assert.ok(m.actions.readyAt(p, 'program.blink') > m.time + 10);
  assert.ok(s.last('cooldown'));
  s.gcd();
  assert.equal(s.use('program.blink'), 'cooldown');
  // Forward without a target.
  const f = scene({ gear: ['program.blink'] });
  f.p.yaw = Math.PI / 2; // facing -x... forward is (-sin yaw, -cos yaw) = (-1, 0)
  const x0 = f.p.pos.x;
  assert.equal(f.m.actions.use(f.p, 'program.blink', null, null), null);
  assert.ok(f.p.pos.x < x0 - 4, `forward blink moved ${f.p.pos.x - x0}`);
  // Programs not equipped are unavailable.
  assert.equal(scene().use('program.blink'), 'unavailable');
});

test('Turret Jack targets the chosen turret; Stim spends a charge; Repair Kit needs a hurt friendly structure', () => {
  const s = scene({ gear: ['program.jack', 'utility.stim'] });
  const t = turretOf(s.m, 1);
  s.stand(s.p, t.x - 8, t.z);
  assert.equal(s.m.actions.use(s.p, 'program.jack', `s${t.id}`), null);
  assert.ok(s.m.abilities.isJacked(t));
  assert.ok(s.last('ability') && s.last('ability').base === 'program.jack');
  s.gcd();
  assert.equal(s.m.inventory.chargesOf(s.p), 2);
  s.p.hp = 50;
  assert.equal(s.m.actions.use(s.p, 'utility.stim'), null);
  assert.equal(s.m.inventory.chargesOf(s.p), 1, 'a charge is spent');
  const ab = s.m.systems.find((x) => x.id === 'abilities');
  for (let i = 0; i < 42; i++) { s.m.time += 0.05; ab.tick(0.05); }
  assert.ok(s.p.hp > 90, `stim healed to ${s.p.hp}`);
  assert.equal(s.m.actions.use(s.p, 'utility.stim'), null);
  s.gcd();
  assert.equal(s.m.actions.use(s.p, 'utility.stim'), 'unavailable', 'the last charge empties the slot');

  const r = scene({ gear: ['utility.repair'] });
  const own = turretOf(r.m, 0);
  r.stand(r.p, own.x + 5, own.z);
  assert.equal(r.m.actions.use(r.p, 'utility.repair', `s${own.id}`), 'That structure is not damaged');
  assert.equal(r.m.actions.gcdUntil(r.p), 0, 'a failed effect costs no global cooldown');
  own.hp = own.maxHp - 200;
  r.gcd();
  assert.equal(r.m.actions.use(r.p, 'utility.repair', `s${own.id}`), null);
  assert.ok(own.hp > own.maxHp - 200 + 100);
  r.gcd();
  assert.equal(r.m.actions.use(r.p, 'utility.repair', null), 'no_target');
  assert.equal(r.m.actions.use(r.p, 'utility.repair', r.id(r.e)), 'bad_target', 'a soldier is not a structure');
});

test('utilities and programs aimed at a spot on the ground', () => {
  const s = scene({ gear: ['utility.decoy'] });
  const n = s.m.entities.size;
  assert.equal(s.m.actions.use(s.p, 'utility.decoy', null, [s.x0 + 10, s.z0]), null);
  assert.equal(s.m.entities.size, n + 1);
  const d = [...s.m.entities.values()].find((q) => q.decoy);
  assert.ok(d.pos.x > s.p.pos.x + 1, 'placed toward the spot');
});

test('the legacy program message still works as an alias (without the global cooldown)', () => {
  const s = scene({ gear: ['program.overdrive'] });
  s.m.message(s.c, { t: 'program', d: [1, 0, 0] });
  assert.ok(s.last('ability'));
  assert.equal(s.m.actions.gcdUntil(s.p), 0);
  assert.equal(s.m.actions.readyAt(s.p, 'program.overdrive') > s.m.time, true);
});

// ---------------------------------------------------------------- gear that grants actions

test('gear grants actions through the base `action` field: Adrenal Surge, Field Patch, Shockwave', () => {
  const s = scene({ gear: ['implant.adrenal'] });
  assert.equal(s.use('gear.adrenal_surge', null), null);
  assert.ok(s.m.statsOf(s.p).speed > 1.25 && s.m.statsOf(s.p).dmgTaken < 0.9);
  s.step(STATUSES.adrenal.duration + 0.1);
  assert.ok(near(s.m.statsOf(s.p).speed, 1));
  assert.equal(s.use('gear.adrenal_surge', null), 'cooldown');
  assert.equal(scene().use('gear.adrenal_surge', null), 'unavailable', 'without the implant');

  const f = scene({ gear: ['implant.mender'] });
  f.p.hp = 20;
  assert.equal(f.use('gear.field_patch', null), null);
  assert.ok(near(f.p.hp, 60, 1e-6) || f.p.hp > 55);

  const w = scene({ gear: ['armor.graven.chest'], gap: 4 });
  w.e.bot = { onHurt() {} };
  assert.equal(w.use('gear.shockwave', null), null);
  assert.ok(w.e.vel.x > 4 && w.m.actions.hasStatus(w.e, 'shockwaved'));
  assert.ok(!w.m.actions.hasStatus(w.friend, 'shockwaved'));
});

// ---------------------------------------------------------------- other systems register actions

test('register(): another system adds an action with its own handler; the cooldown hook reshapes cooldowns', () => {
  const calls = [];
  const mine = (match) => {
    match.actions.register({ id: 'perk.test.bolt', name: 'Bolt', kind: 'perk', icon: 'bolt', target: 'enemy', range: 50, los: true, cooldown: 10, gcd: true, requires: { perk: 'testperk' } },
      (p, ctx) => { calls.push({ p, ctx }); return null; });
    return { id: 'mine', actionCooldown: (s, p, id) => (id === 'perk.test.bolt' ? s * 0.5 : s) };
  };
  const s = scene({ extra: [mine] });
  assert.ok(!s.m.actions.available(s.p).includes('perk.test.bolt'), 'not owned');
  assert.equal(s.use('perk.test.bolt'), 'unavailable');
  s.m.pperks = { owned: () => ['testperk'] };
  assert.ok(s.m.actions.available(s.p).includes('perk.test.bolt'));
  assert.equal(s.use('perk.test.bolt'), null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].ctx.id, 'perk.test.bolt');
  assert.equal(calls[0].ctx.target, s.id(s.e));
  assert.equal(calls[0].ctx.t.kind, 'player');
  assert.equal(s.m.actions.readyAt(s.p, 'perk.test.bolt'), s.m.time + 5, 'cooldown hook applied');
  s.stand(s.e, s.x0 + 70, s.z0);
  s.gcd(); s.step(6);
  assert.equal(s.use('perk.test.bolt'), 'range');
  assert.equal(s.m.actions.get('perk.test.bolt').kind, 'perk');
});

test('register(): a handler can fail with an error (no cooldown spent) and a provider predicate grants actions', () => {
  let owned = false;
  const mine = (match) => {
    match.actions.register({ id: 'perk.test.dash', name: 'Dash', kind: 'perk', icon: 'dash', target: 'self', cooldown: 20 },
      (p, ctx) => (ctx.p.hp < 5 ? 'Too weak' : null));
    match.actions.provide((p) => (owned ? ['perk.test.dash'] : []));
    return { id: 'mine2' };
  };
  const s = scene({ extra: [mine] });
  assert.equal(s.use('perk.test.dash', null), 'unavailable');
  owned = true;
  assert.ok(s.m.actions.available(s.p).includes('perk.test.dash'));
  s.p.hp = 1;
  assert.equal(s.use('perk.test.dash', null), 'Too weak');
  assert.equal(s.m.actions.readyAt(s.p, 'perk.test.dash'), 0);
  assert.equal(s.m.actions.gcdUntil(s.p), 0);
  s.p.hp = 100;
  assert.equal(s.use('perk.test.dash', null), null);
  assert.ok(s.m.actions.readyAt(s.p, 'perk.test.dash') > s.m.time + 15);
  assert.throws(() => s.m.actions.register({ id: 'x' }, null));
});

test('dying clears cooldowns and statuses; the respawned soldier starts fresh', () => {
  const s = scene();
  assert.equal(s.use('carbine.suppress'), null);
  s.m.kill(s.e, s.p, 'carbine');
  assert.ok(!s.m.actions.hasStatus(s.e, 'suppressed'));
  s.m.kill(s.p, s.e, 'carbine');
  assert.deepEqual(s.m.actions.available(s.p), []);
  assert.equal(s.m.actions.readyAt(s.p, 'carbine.suppress'), 0);
});

// ---------------------------------------------------------------- bots

test('bots can use actions (same API); a bot in an AI match has actions available', () => {
  const s = scene();
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const b = new Match({ settings: { extras: false, opening: false }, seed: 9, soldiers: 2 });
  tick(b, MATCH.firstSpawnTime * 20 + 10);
  const bot = [...b.players.values()].find((q) => q.bot);
  b.spawn(bot);
  assert.ok(bot);
  s.m = b;
  assert.ok(s.m.actions.available(bot).includes('basic.reload'));
  bot.arsenal.cur = 'pistol'; // a melee bot starts with the blade, which has no magazine
  bot.arsenal.ammo[bot.arsenal.cur] = 0;
  assert.equal(s.m.actions.use(bot, 'basic.reload', null), null);
  assert.equal(bot.arsenal.reloading, bot.arsenal.cur);
});

// ---------------------------------------------------------------- C.3's personal perk actions

test('personal perk actions (C.3): registered at construction, available through pperks.has, casts run the handler once', () => {
  const s = scene();
  const { m, p } = s;
  const perkIds = ['perk.breacher.charge', 'perk.breacher.overpressure', 'perk.marksman.called', 'perk.marksman.mark',
    'perk.medic.triage', 'perk.medic.revive', 'perk.vanguard.bulwark', 'perk.vanguard.taunt'];
  for (const id of perkIds) {
    const rec = m.actions.get(id);
    assert.ok(rec, id);
    assert.equal(rec.kind, 'perk');
    assert.ok(rec.requires.perk, id);
    assert.ok(!m.actions.available(p).includes(id), 'not unlocked yet');
    assert.equal(s.use(id, null), 'unavailable');
  }
  assert.equal(m.actions.get('perk.breacher.charge').los, false);
  // Unlock Called Shot and Charge Placement (their cards).
  for (const id of ['called_shot', 'charge_placement']) assert.equal(m.pperks.grant(p, id), null, id);
  assert.ok(m.pperks.has(p, 'called_shot'));
  assert.ok(m.actions.available(p).includes('perk.marksman.called') && m.actions.available(p).includes('perk.breacher.charge'));
  assert.equal(s.use('perk.marksman.called', null), null);
  assert.ok(m.actions.readyAt(p, 'perk.marksman.called') > m.time + 20);

  // Charge Placement: a 3 s cast on an enemy structure that applies once, when the cast completes.
  const t = turretOf(m, 1);
  s.stand(p, t.x - 6, t.z);
  const hp = t.hp;
  s.gcd();
  assert.equal(m.actions.use(p, 'perk.breacher.charge', `s${t.id}`), null);
  assert.ok(m.actions.casting(p));
  s.step(2.5);
  assert.equal(t.hp, hp, 'nothing before the cast completes');
  s.step(0.7);
  assert.ok(t.hp < hp, 'the charge went off once the cast finished');
  const after = t.hp;
  s.step(2);
  assert.equal(t.hp, after, 'and only once');
});
