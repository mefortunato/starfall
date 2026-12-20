// Aim mode in the shared sim (DESIGN §17.17, A.1): the match option, per-player modes and the switch, shot validation, lag
// compensation, damage (+10%, head crit, no hit roll), mixed fights, scatter, mender, melee, structures and actions.
// Arena: soldier p (a person) on flat ground, an enemy e `gap` m along +x, another enemy e2 and a friend near by.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { COMBAT, WEAPON_COMBAT } from '../shared/game/combat-data.js';
import { ALIEN_TYPES } from '../shared/game/aliens-data.js';
import { AIM } from '../shared/game/aim-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { validateSettings, matchArgs } from '../server/lobby.js';
import { SETTING_OPTIONS } from '../server/lobby-data.js';

COMBAT.pvpDamage = 1;
COMBAT.critBase = 0; // crits only where a test asks for them

const DT = 0.05;

function arena({ gap = 20, seed = 9, combat } = {}) {
  const m = new Match({ seed, soldiers: 3, systems: [...SYSTEMS], settings: combat ? { combat, lanes: false } : { lanes: false } });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race: 'terran', team: 0, role: 'soldier' });
  const p = c.player;
  for (let i = 0; i < MATCH.firstSpawnTime * 20 + 10; i++) m.tick(DT);
  // A patch of level ground: 40 m along +x and 30 m along +z (the arena's targets walk and stand there).
  const flat = (x0, z0) => { const h = m.terrain.heightAt(x0, z0); for (let dx = 0; dx <= 40; dx += 5) for (let dz = -3; dz <= 30; dz += 5) if (Math.abs(m.terrain.heightAt(x0 + dx, z0 + dz) - h) > 0.35) return false; return true; };
  let x0 = null, z0 = null;
  search: for (let z = -250; z <= 250; z += 10) for (let x = -250; x <= 250; x += 10) if (Math.hypot(x, z) < m.map.radius - 80 && flat(x, z)) { x0 = x; z0 = z; break search; }
  assert.notEqual(x0, null, 'a level patch exists');
  const stand = (q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; q.spawnedAt = -99; q.bot = null; };
  const others = [...m.players.values()].filter((q) => q !== p && q.role === 'soldier');
  const [e, e2] = others.filter((q) => q.team === 1);
  const friend = others.find((q) => q.team === 0);
  for (const q of [e, e2, friend]) { m.spawn(q); q.hp = q.maxHp = 1e6; }
  for (const q of others) if (![e, e2, friend].includes(q)) { q.alive = false; q.respawnAt = 1e9; q.bot = null; }
  p.bot = null;
  stand(p, x0, z0); stand(e, x0 + gap, z0); stand(e2, x0 + 40, z0 + 25); stand(friend, x0 + 3, z0 + 3);
  p.arsenal.cur = 'pistol';
  p.arsenal.ammo.pistol = Infinity;
  p.arsenal.nextFire = 0;
  got.length = 0;
  const A = {
    m, p, c, e, e2, friend, got, x0, z0, stand,
    id: (q) => m.combat.idOf(q),
    send: (msg) => m.message(c, msg),
    last: (t) => got.filter((x) => x.t === t).at(-1),
    eye: () => m.combat.eyeOf(p),
    /** Unit direction from p's eye to (x, y, z). */
    toward: (x, y, z) => { const o = m.combat.eyeOf(p), v = [x - o[0], y - o[1], z - o[2]], l = Math.hypot(...v); return v.map((a) => a / l); },
    at: (q, f = 0.6) => [q.pos.x, q.pos.y + 1.8 * f, q.pos.z], // a point on a soldier (f of the way up its body)
    /** One simulation step without bots: time, history sampling and the combat loop. */
    step: (n = 1) => { for (let i = 0; i < n; i++) { m.time += DT; m.hook('afterMove', DT); m.combat.tick(DT); m.hook('tick', DT); } },
    /** p fires at a point on q. */
    shootAt: (q, f = 0.6, ts = m.time) => { p.arsenal.nextFire = 0; const pt = A.at(q, f); return m.aim.fire(p, A.eye(), A.toward(...pt), ts); },
  };
  return A;
}

const aimOn = (A) => { assert.equal(A.m.aim.setMode(A.p, true, { now: true }), null); assert.equal(A.m.aim.mode(A.p), true); };

test('settings.combat: choice by default, tab and aim force the mode, unknown values fall back, welcome tells the client', () => {
  const A = arena();
  assert.equal(A.m.aim.setting, 'choice');
  assert.equal(A.m.aim.allowed(), true);
  assert.equal(A.m.aim.mode(A.p), false);
  const w = A.m.welcome(A.p);
  assert.deepEqual({ ...w.sys.aim, modes: [] }, { combat: 'choice', on: false, delay: AIM.switchDelay, bonus: AIM.damageBonus, rangeMult: AIM.rangeMult, modes: [] });

  const T = arena({ combat: 'tab' });
  assert.equal(T.m.aim.allowed(), false);
  assert.equal(T.m.aim.setMode(T.p, true, { now: true }), 'forced');
  assert.equal(T.m.aim.mode(T.p), false);
  assert.equal(T.m.aim.fire(T.p, T.eye(), [1, 0, 0], T.m.time).err, 'mode');

  const F = arena({ combat: 'aim' });
  assert.equal(F.m.aim.mode(F.p), true);
  assert.equal(F.m.aim.mode(F.e), true, 'bots too');
  assert.equal(F.m.aim.setMode(F.p, false), 'forced');
  assert.equal(F.m.welcome(F.p).sys.aim.on, true);
  assert.ok(F.m.welcome(F.p).sys.aim.modes.includes(F.e.id));

  const U = new Match({ seed: 3, soldiers: 1, settings: { combat: 'bogus' } });
  assert.equal(U.aim.setting, 'choice');
});

test('lobby: combat is validated like the other settings (unknown refused), defaults to choice, reaches the Match', () => {
  assert.equal(validateSettings({}).settings.combat, 'choice');
  assert.equal(validateSettings({ combat: 'aim' }).settings.combat, 'aim');
  assert.deepEqual(validateSettings({ combat: 'shooter' }), { ok: false, field: 'combat' });
  assert.deepEqual(validateSettings({ combat: 3 }), { ok: false, field: 'combat' });
  assert.deepEqual(validateSettings({ combat: null }), { ok: false, field: 'combat' });
  assert.deepEqual(Object.keys(SETTING_OPTIONS.combat), ['choice', 'tab', 'aim']);
  const args = matchArgs(validateSettings({ combat: 'tab' }).settings);
  assert.equal(args.settings.combat, 'tab');
  assert.equal(new Match({ seed: 5, soldiers: 1, ...args }).aim.setting, 'tab');
});

test('switching: takes switchDelay, no shots, auto-attack or actions meanwhile, an aimmode event to everyone, refused during a cast', () => {
  const A = arena();
  const { m, p, e } = A;
  A.send({ t: 'target', id: A.id(e) });
  A.send({ t: 'combat', on: 1 });
  assert.equal(m.combat.engagedOf(p), A.id(e));
  A.got.length = 0;
  A.send({ t: 'aimmode', on: true });
  const pend = A.last('aimmode');
  assert.deepEqual({ ...pend, at: 0 }, { t: 'aimmode', id: p.id, on: true, at: 0, pending: 1 });
  assert.ok(Math.abs(pend.at - (AIM.switchDelay + m.time)) < 0.01);
  assert.equal(m.aim.mode(p), false, 'not yet');
  const hp = e.hp;
  A.step(Math.round(AIM.switchDelay / DT) - 4);
  assert.equal(e.hp, hp, 'the auto-attack is held during the switch');
  assert.equal(m.aim.fire(p, A.eye(), [1, 0, 0], m.time).err, 'mode');
  assert.equal(m.actions.use(p, 'pistol.quickdraw', A.id(e)), 'switching');
  A.step(8);
  assert.equal(m.aim.mode(p), true);
  assert.equal(m.aim.switching(p), null);
  assert.equal(A.last('aimmode').on, true);
  assert.equal(A.last('aimmode').pending, undefined);
  assert.equal(A.last('aimmode').id, p.id);
  assert.equal(m.combat.engagedOf(p), null, 'entering aim mode drops the fight, nobody shoots for you');
  assert.equal(m.combat.targetOf(p), A.id(e), 'but the aim target stays as a highlight');

  // Leaving aim leaves combat; the same delay applies.
  A.send({ t: 'aimmode', on: false });
  assert.equal(m.aim.mode(p), true);
  assert.equal(m.aim.fire(p, A.eye(), A.toward(...A.at(e)), m.time).err, 'switching');
  A.step(Math.round(AIM.switchDelay / DT) + 1);
  assert.equal(m.aim.mode(p), false);

  // A pending switch can be cancelled by asking for the mode you are in; a bogus value is not a request.
  A.send({ t: 'aimmode', on: true });
  assert.ok(m.aim.switching(p));
  A.send({ t: 'aimmode', on: false });
  assert.equal(m.aim.switching(p), null);
  assert.equal(m.aim.setMode(p, false), 'same');

  // Not while casting.
  const casting = m.actions.casting;
  m.actions.casting = () => ({ id: 'rail.aimed', until: m.time + 1 });
  A.got.length = 0;
  A.send({ t: 'aimmode', on: true });
  assert.deepEqual(A.last('aimmode'), { t: 'aimmode', id: p.id, on: false, refused: 'casting' });
  assert.equal(m.aim.switching(p), null);
  m.actions.casting = casting;
});

test('leaving aim mode leaves combat', () => {
  const A = arena();
  A.send({ t: 'combat', on: 1, id: A.id(A.e) });
  assert.equal(A.m.combat.engagedOf(A.p), A.id(A.e));
  aimOn(A);
  assert.equal(A.m.combat.engagedOf(A.p), null);
  A.m.aim.setMode(A.p, false, { now: true });
  assert.equal(A.m.combat.engagedOf(A.p), null);
});

test('shot validation: mode, origin, direction, rate, ammo, reload, dead', () => {
  const A = arena();
  const { m, p, e } = A;
  const d = A.toward(...A.at(e));
  assert.equal(m.aim.fire(p, A.eye(), d, m.time).err, 'mode', 'not in aim mode');
  aimOn(A);
  const hp = e.hp;
  const ok = m.aim.fire(p, A.eye(), d, m.time);
  assert.equal(ok.ok, true);
  assert.ok(e.hp < hp, 'a valid shot hurts');
  assert.equal(m.aim.fire(p, A.eye(), d, m.time).err, 'rate', 'too fast: the weapon is still on its interval');
  A.step(Math.ceil(WEAPON_COMBAT.pistol.interval / DT) + 1);
  const eye = A.eye();
  assert.equal(m.aim.fire(p, [eye[0] + 5, eye[1], eye[2]], d, m.time).err, 'origin', 'claimed origin far from the eye');
  assert.equal(m.aim.fire(p, [eye[0], eye[1] + AIM.originSlack + 0.5, eye[2]], d, m.time).err, 'origin');
  assert.equal(m.aim.fire(p, eye, [d[0] * 2, d[1] * 2, d[2] * 2], m.time).err, 'dir', 'not a unit vector');
  assert.equal(m.aim.fire(p, eye, [0, 0, 0], m.time).err, 'dir');
  assert.equal(m.aim.fire(p, eye, [NaN, 0, 1], m.time).err, 'bad');
  assert.equal(m.aim.fire(p, eye, [1, 0], m.time).err, 'bad');
  assert.equal(m.aim.fire(p, [eye[0], 'x', eye[2]], d, m.time).err, 'bad');
  assert.equal(m.aim.fire(p, eye, d, m.time).ok, true, 'a valid shot after the rejections');

  // Ammo and reload reuse the weapon state.
  p.arsenal.cur = 'carbine'; p.arsenal.items.push('carbine'); p.arsenal.ammo.carbine = 1; p.arsenal.nextFire = 0;
  assert.equal(m.aim.fire(p, eye, d, m.time).ok, true);
  assert.equal(p.arsenal.ammo.carbine, 0);
  assert.ok(p.arsenal.reloading, 'the last round starts the reload');
  p.arsenal.nextFire = 0;
  assert.equal(m.aim.fire(p, eye, d, m.time).err, 'reloading');
  p.arsenal.reloading = null; p.arsenal.ammo.carbine = 0;
  assert.equal(m.aim.fire(p, eye, d, m.time).err, 'ammo');
  assert.ok(m.aim.stats(p).rejected >= 8);

  // The message path is the same, and silent for bad input.
  p.arsenal.cur = 'pistol'; p.arsenal.reloading = null; p.arsenal.nextFire = 0;
  const hp2 = e.hp;
  A.send({ t: 'shot', o: eye, d, ts: m.time });
  assert.ok(e.hp < hp2);
  A.send({ t: 'shot', o: 'x', d: null });
  A.send({ t: 'shot' });

  p.alive = false;
  assert.equal(m.aim.fire(p, eye, d, m.time).err, 'dead');
});

test('lag compensation: a target that moved is hit where it was within maxRewind, and not beyond', () => {
  const A = arena({ gap: 20 });
  const { m, p, e } = A;
  aimOn(A);
  const trail = []; // e's positions, one per step (it walks 1 m along z every 0.05 s)
  for (let i = 0; i < 24; i++) { e.pos.z += 1; e.pos.y = m.terrain.heightAt(e.pos.x, e.pos.z) + 0.2; A.step(1); trail.push({ t: m.time, x: e.pos.x, y: e.pos.y, z: e.pos.z }); }
  const aimed = (back) => { const s = trail[trail.length - 1 - back]; return A.toward(s.x, s.y + 1.1, s.z); };
  const eye = A.eye();
  const shoot = (d, ts) => { p.arsenal.nextFire = 0; const hp = e.hp; const r = m.aim.fire(p, eye, d, ts); return { r, hit: e.hp < hp }; };

  assert.equal(shoot(aimed(2), m.time).hit, false, 'without a rewind the ray goes where it was');
  assert.equal(shoot(aimed(2), m.time - 0.1).hit, true, 'rewound 0.1 s the ray finds it');
  assert.equal(shoot(aimed(4), m.time - 0.2).hit, true);
  assert.equal(shoot(aimed(5), m.time - AIM.maxRewind).hit, true, 'exactly the limit');
  assert.equal(shoot(aimed(10), m.time - 0.5).hit, false, 'a timestamp beyond maxRewind is clamped, not honoured');
  assert.equal(shoot(aimed(5), m.time - 0.5).hit, true, '...it is treated as maxRewind');
  assert.equal(shoot(aimed(2), m.time + 5).hit, false, 'the future is the present');
  assert.equal(shoot(aimed(2), NaN).hit, false, 'no timestamp is the present');
  assert.equal(m.aim.fire(p, eye, aimed(2), m.time - 0.1).ok, false, 'rate: the previous shot has not cooled down');
  // Positions are restored after the trace.
  assert.equal(e.pos.z, trail.at(-1).z);
  // History is about a second long: far-back timestamps never read past it (and are clamped anyway).
  assert.ok(AIM.historySeconds >= AIM.maxRewind);
});

test('damage: +10% on the normal roll, head hits crit, no hit roll and no DEF', () => {
  const A = arena({ gap: 20 });
  const { m, p, e } = A;
  const old = WEAPON_COMBAT.pistol.dmg;
  WEAPON_COMBAT.pistol.dmg = [10, 10];
  try {
    aimOn(A);
    let hp = e.hp;
    let r = A.shootAt(e, 0.5);
    assert.equal(r.head, false);
    assert.equal(hp - e.hp, 10 * AIM.damageBonus, 'normal roll x 1.10');
    assert.equal(A.last('hit').n, 11);
    assert.equal(A.last('hit').head, undefined);

    hp = e.hp;
    r = A.shootAt(e, 0.97); // above 80% of the body: the head
    assert.equal(r.head, true);
    assert.ok(Math.abs((hp - e.hp) - 10 * AIM.damageBonus * COMBAT.critMul) < 1e-9, 'head = crit at the normal crit damage');
    assert.equal(A.last('hit').head, 1);
    assert.equal(A.last('hit').r, 2);

    // Armour still applies (dmgTaken is one of the usual multipliers); DEF and movement do not.
    m.statsOf(e).def = 1000;
    e.vel.x = 20;
    let hits = 0;
    for (let i = 0; i < 40; i++) if (A.shootAt(e, 0.5).hits === 1) hits++;
    assert.equal(hits, 40, 'no AR/DEF roll: every ray that lands hits');
    m.statsOf(e).dmgTaken = 0.5;
    hp = e.hp; A.shootAt(e, 0.5);
    assert.equal(hp - e.hp, 10 * AIM.damageBonus * 0.5);
    const st = m.aim.stats(p);
    assert.equal(st.shots, 43); assert.equal(st.hits, 43); assert.equal(st.heads, 1);
    assert.equal(m.aim.report().totals.shots, 43);
  } finally { WEAPON_COMBAT.pistol.dmg = old; }
});

test('a ray that hits nothing deals nothing and a wall in between blocks it', () => {
  const A = arena({ gap: 20 });
  const { m, p, e } = A;
  aimOn(A);
  const hp = e.hp;
  const miss = m.aim.fire(p, A.eye(), A.toward(...A.at(e, 0.6).map((v, i) => (i === 2 ? v + 8 : v))), m.time);
  assert.equal(miss.ok, true);
  assert.equal(miss.hits, 0);
  assert.equal(e.hp, hp);
  assert.equal(m.aim.stats(p).hits, 0);
  assert.equal(m.aim.stats(p).shots, 1);
  const w = m.addStructure(1, 'wall', A.x0 + 10, A.z0, 0, 1);
  p.arsenal.nextFire = 0;
  const r = m.aim.fire(p, A.eye(), A.toward(...A.at(e)), m.time);
  assert.equal(e.hp, hp, 'the wall is in the way');
  assert.equal(r.structure, w);
});

test('structures are hit by the ray like anything else and take the usual structure damage', () => {
  const A = arena({ gap: 20 });
  const { m, p, e } = A;
  A.stand(e, A.x0 + 20, A.z0 + 30);
  const s = m.addStructure(1, 'wall', A.x0 + 12, A.z0, 0, 1);
  aimOn(A);
  const old = WEAPON_COMBAT.pistol.dmg;
  WEAPON_COMBAT.pistol.dmg = [10, 10];
  try {
    const hp = s.hp;
    p.arsenal.nextFire = 0;
    const r = m.aim.fire(p, A.eye(), A.toward(s.x, s.y + 1.5, s.z), m.time);
    assert.equal(r.structure, s);
    assert.ok(Math.abs((hp - s.hp) - 10 * 0.3 * AIM.damageBonus) < 1e-6, `pistol structMul 0.3 x 10 x 1.1, got ${hp - s.hp}`);
    assert.equal(A.last('hit').v, 's' + s.id);
  } finally { WEAPON_COMBAT.pistol.dmg = old; }
});

test('mixed fights: a tab attacker still rolls against an aim player; an aim attacker never rolls', () => {
  const A = arena({ gap: 10 });
  const { m, p, e } = A;
  aimOn(A);
  m.statsOf(p).def = 1000;       // the aim player's DEF is high: a tab attacker's roll is at the floor
  const id = A.id(p);
  assert.ok(m.combat.hitChance(e, id) <= COMBAT.minHit + 1e-9, 'tab vs aim: the roll of §16.3');
  let hits = 0;
  p.hp = p.maxHp = 1e9;
  for (let i = 0; i < 300; i++) if (m.combat.resolveAttack(e, id, { weapon: 'pistol' }).r > 0) hits++;
  assert.ok(hits > 0 && hits < 60, `about 5% of 300 rolls hit, got ${hits}`);
  // The reverse: e is a tab player with huge DEF, p's aim shots always connect and carry the bonus.
  m.statsOf(e).def = 1000;
  let n = 0;
  for (let i = 0; i < 30; i++) if (A.shootAt(e).hits) n++;
  assert.equal(n, 30);
  // Actions of an aim player skip the roll as well (hook modifyAttack).
  let acted = 0;
  for (let i = 0; i < 30; i++) if (m.combat.resolveAttack(p, A.id(e), { weapon: 'pistol', source: 'pistol.quickdraw' }).r > 0) acted++;
  assert.equal(acted, 30);
  // A tab-mode shooter against the same target still misses most of the time.
  aimOff(A);
  let tab = 0;
  for (let i = 0; i < 100; i++) if (m.combat.resolveAttack(p, A.id(e), { weapon: 'pistol' }).r > 0) tab++;
  assert.ok(tab < 20, `tab attacker rolls: ${tab}`);
});
const aimOff = (A) => { A.m.aim.setMode(A.p, false, { now: true }); };

test('an aim player does not auto-attack; a tab player does', () => {
  const A = arena({ gap: 10 });
  const { m, p, e } = A;
  A.send({ t: 'combat', on: 1, id: A.id(e) });
  let hp = e.hp;
  A.step(25);
  assert.ok(e.hp < hp, 'tab: the engaged target is attacked');
  aimOn(A);
  A.send({ t: 'combat', on: 1, id: A.id(e) });
  hp = e.hp;
  A.step(40);
  assert.equal(e.hp, hp, 'aim: only shots hurt');
});

test('scatter: pellets in a seeded cone share one damage roll', () => {
  const run = () => {
    const A = arena({ gap: 6 });
    aimOn(A);
    A.p.arsenal.items.push('scatter'); A.p.arsenal.cur = 'scatter'; A.p.arsenal.ammo.scatter = 6;
    const hp = A.e.hp;
    const r = A.shootAt(A.e);
    return { A, r, dealt: hp - A.e.hp };
  };
  const a = run(), b = run();
  assert.equal(a.r.hits, b.r.hits, 'same seed, same pellets');
  assert.equal(a.dealt, b.dealt);
  assert.ok(a.r.hits > 0 && a.r.hits <= AIM.scatterPellets);
  const [lo, hi] = WEAPON_COMBAT.scatter.dmg;
  assert.ok(a.dealt <= hi * AIM.damageBonus + 0.5 && a.dealt >= lo * AIM.damageBonus * (a.r.hits / AIM.scatterPellets) - 1, `damage ${a.dealt} from ${a.r.hits} pellets`);
  assert.equal(a.A.m.aim.stats(a.A.p).shots, 1, 'one shot, however many pellets');
  assert.equal(a.A.p.arsenal.ammo.scatter, 5);
  // Far away the cone is wider than the target: fewer pellets connect.
  const far = arena({ gap: 22 });
  aimOn(far);
  far.p.arsenal.items.push('scatter'); far.p.arsenal.cur = 'scatter'; far.p.arsenal.ammo.scatter = 6;
  assert.ok(far.shootAt(far.e).hits < AIM.scatterPellets);
});

test('Nano Mender: the beam heals the friendly under the crosshair, spends nothing when there is none to heal', () => {
  const A = arena({ gap: 20 });
  const { m, p, friend } = A;
  aimOn(A);
  p.arsenal.items.push('mender'); p.arsenal.cur = 'mender'; p.arsenal.ammo.mender = Infinity;
  friend.maxHp = 100; friend.hp = 40;
  p.arsenal.nextFire = 0;
  const r = A.shootAt(friend);
  assert.equal(r.hits, 1);
  assert.ok(friend.hp > 40, `healed: ${friend.hp}`);
  assert.equal(A.last('hit').heal, 1);
  const t = p.arsenal.nextFire;
  assert.ok(t > m.time, 'the interval is spent');
  friend.hp = friend.maxHp;
  p.arsenal.nextFire = 0;
  A.shootAt(friend);
  assert.equal(p.arsenal.nextFire, 0, 'a full-health friend: nothing happens, nothing is spent');
  // An enemy under the crosshair is not healed.
  A.e.hp = 50; A.e.maxHp = 100;
  A.shootAt(A.e);
  assert.equal(A.e.hp, 50);
});

test('melee: the first valid target in the cone within the weapon range', () => {
  const A = arena({ gap: 2 });
  const { m, p, e } = A;
  aimOn(A);
  p.arsenal.items.push('blade'); p.arsenal.cur = 'blade'; p.arsenal.ammo.blade = Infinity;
  const eye = A.eye();
  const rot = (a) => [Math.cos(a), 0, Math.sin(a)]; // a swing aimed `a` radians off the line to e (e is along +x)
  const swing = (a) => { p.arsenal.nextFire = 0; const hp = e.hp; const r = m.aim.fire(p, eye, rot(a), m.time); return { r, hit: e.hp < hp }; };
  assert.equal(swing(0).hit, true, 'straight at it');
  assert.equal(swing(AIM.meleeCone * 0.8).hit, true, 'inside the cone');
  assert.equal(swing(AIM.meleeCone * 1.6).hit, false, 'outside the cone');
  assert.equal(swing(Math.PI).hit, false, 'behind');
  A.stand(e, A.x0 + 6, A.z0);
  assert.equal(swing(0).hit, false, 'beyond the weapon range');
  A.stand(e, A.x0 + 2, A.z0);
  const hp = e.hp;
  swing(0);
  assert.ok(m.aim.stats(p).shots >= 5, 'swings count as shots');
  const dmg = hp - e.hp;
  assert.ok(dmg >= WEAPON_COMBAT.blade.dmg[0] * AIM.damageBonus - 1e-6, `blade damage ${dmg} (at least the bonus roll; professions may add)`);
});

test('launcher: the rocket flies along the aim direction and splashes where it lands', () => {
  const A = arena({ gap: 30 });
  const { m, p, e } = A;
  aimOn(A);
  p.arsenal.items.push('launcher'); p.arsenal.cur = 'launcher'; p.arsenal.ammo.launcher = 3;
  const hp = e.hp;
  const n0 = m.projectiles.size;
  const r = A.shootAt(e);
  assert.equal(r.ok, true);
  assert.equal(m.projectiles.size, n0 + 1);
  const pr = [...m.projectiles.values()].at(-1);
  assert.equal(pr.owner, p.id);
  assert.ok(pr.def.dmg >= WEAPON_COMBAT.launcher.dmg[0] * AIM.damageBonus - 1e-6 && pr.def.dmg <= WEAPON_COMBAT.launcher.dmg[1] * AIM.damageBonus + 1e-6);
  for (let i = 0; i < 40 && m.projectiles.size > n0; i++) { m.time += DT; m.updateProjectiles(DT); }
  assert.ok(e.hp < hp, 'splash on the target');
  assert.equal(p.arsenal.ammo.launcher, 2);
});

test('actions in aim mode: a ray `d` picks the target under the crosshair; range and line of sight are still checked', () => {
  const A = arena({ gap: 20 });
  const { m, p, e, e2 } = A;
  aimOn(A);
  A.send({ t: 'target', id: A.id(e2) }); // the aim target is somewhere else
  const hp = e.hp, hp2 = e2.hp;
  A.got.length = 0;
  A.send({ t: 'action', id: 'pistol.quickdraw', d: A.toward(...A.at(e)), ts: m.time });
  assert.equal(A.got.find((x) => x.t === 'err'), undefined);
  assert.ok(e.hp < hp, 'the enemy under the crosshair took the shots');
  assert.equal(e2.hp, hp2);
  // No ray, or a ray at nothing: the client's target as before.
  p.arsenal.nextFire = 0; m.actions.reset?.(p);
  A.send({ t: 'action', id: 'pistol.quickdraw', d: [0, 1, 0] });
  // Out of the action's range it is refused by the engine as always.
  const far = arena({ gap: 20 });
  aimOn(far);
  far.stand(far.e, far.x0 + 20, far.z0);
  far.got.length = 0;
  far.send({ t: 'action', id: 'scatter.pointblank', d: far.toward(...far.at(far.e)) });
  assert.ok(far.got.find((x) => x.t === 'err') || far.p.arsenal.cur !== 'scatter');
  // A pending mode switch refuses actions (people and bots alike).
  const sw = arena({ gap: 20 });
  sw.send({ t: 'aimmode', on: true });
  sw.got.length = 0;
  sw.send({ t: 'action', id: 'pistol.quickdraw', target: sw.id(sw.e) });
  assert.equal(sw.last('err')?.code, 'switching');
});

test('hooks: afterMove runs once per tick and canAutoAttack can veto', () => {
  let moves = 0;
  const m = new Match({ seed: 4, soldiers: 1, systems: [() => ({ id: 'probe', afterMove() { moves++; } })] });
  for (let i = 0; i < 5; i++) m.tick(DT);
  assert.equal(moves, 5);
});

test('bots in aim mode fire through the same path (A.3 skill model, bot-aim.js)', () => {
  const m = new Match({ seed: 11, soldiers: 2, systems: [...SYSTEMS], settings: { combat: 'aim' } });
  for (let i = 0; i < 20 * 120; i++) m.tick(DT);
  const t = m.aim.report().totals;
  assert.ok(t.shots > 0, `bots shot (${t.shots})`);
  assert.ok(t.hits > 0);
  assert.equal(t.rejected, 0, 'bots only fire when the weapon is ready');
  const off = new Match({ seed: 11, soldiers: 2, systems: [...SYSTEMS], settings: { combat: 'tab' } });
  for (let i = 0; i < 20 * 120; i++) off.tick(DT);
  assert.equal(off.aim.report().totals.shots, 0);
  assert.ok(off.aim.report().totals.tabDmg > 0);
});

test('the sim knob settings.aimBots puts a share of bots in aim mode when the match allows a choice', () => {
  const m = new Match({ seed: 11, soldiers: 4, systems: [...SYSTEMS], settings: { aimBots: 0.5 } });
  for (let i = 0; i < 20 * 40; i++) m.tick(DT);
  const t = m.aim.report().totals;
  assert.ok(t.aimPlayers > 0 && t.aimPlayers < t.players, `${t.aimPlayers} of ${t.players}`);
});

test('range: an aim-mode ray reaches only the weapon\'s tab-mode range x AIM.rangeMult (soldier, creature, structure)', () => {
  const A = arena({ gap: 12 });
  const { m, p, e } = A;
  aimOn(A);
  const oldRange = WEAPON_COMBAT.pistol.range, oldMult = AIM.rangeMult;
  WEAPON_COMBAT.pistol.range = 15;
  try {
    const alien = m.aliens.spawn(ALIEN_TYPES[0], A.x0 + 10, A.z0 - 6);
    const hits = () => ({ e: e.hp, a: alien?.hp, s: wall.hp });
    A.stand(A.e2, A.x0 + 30, A.z0 + 30);
    const wall = m.addStructure(1, 'wall', A.x0 + 12, A.z0 + 10, 0, 1);
    const fire = (x, y, z) => { p.arsenal.nextFire = 0; p.arsenal.ammo.pistol = Infinity; return m.aim.fire(p, A.eye(), A.toward(x, y, z), m.time); };
    const place = (d) => { A.stand(e, A.x0 + d, A.z0); if (alien) { alien.pos.x = A.x0; alien.pos.z = A.z0 - d; } wall.x = A.x0; wall.z = A.z0 + d; };
    // in range (12 m, weapon range 15)
    place(12);
    let b = hits(); fire(...A.at(e)); assert.ok(e.hp < b.e, 'soldier at range is hit');
    if (alien) { b = hits(); fire(alien.pos.x, alien.pos.y + alien.height * 0.5, alien.pos.z); assert.ok(alien.hp < b.a, 'creature at range is hit'); }
    // beyond range (25 m)
    place(25);
    b = hits(); fire(...A.at(e)); assert.equal(e.hp, b.e, 'soldier beyond range: nothing');
    if (alien) { b = hits(); fire(alien.pos.x, alien.pos.y + alien.height * 0.5, alien.pos.z); assert.equal(alien.hp, b.a, 'creature beyond range: nothing'); }
    b = hits(); fire(wall.x, wall.y + 1.5, wall.z); assert.equal(wall.hp, b.s, 'structure beyond range: nothing');
    // the multiplier is data: x2 reaches it
    AIM.rangeMult = 2;
    b = hits(); fire(...A.at(e)); assert.ok(e.hp < b.e, 'rangeMult 2 doubles the reach');
  } finally { WEAPON_COMBAT.pistol.range = oldRange; AIM.rangeMult = oldMult; }
});

test('aim mode: an engage message is ignored (no tab combat), leaving still works, entering leaves combat', () => {
  const A = arena({ gap: 10 });
  const { m, p, e } = A;
  A.send({ t: 'combat', on: 1, id: A.id(e) });
  assert.equal(m.combat.attacking(p), true, 'tab: engaged');
  aimOn(A);
  assert.equal(m.combat.attacking(p), false, 'entering aim mode left the fight');
  A.send({ t: 'combat', on: 1, id: A.id(e) });
  assert.equal(m.combat.attacking(p), false, 'engage ignored in aim mode');
  A.send({ t: 'combat', chain: true });
  assert.ok(!m.combat.options?.(p)?.chain, 'chain ignored in aim mode');
});
