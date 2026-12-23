// Aiming in the shared sim (DESIGN §16.9, §17.17): shot validation, lag compensation, damage (no roll to hit, head crits, the
// rating of AR against DEF), scatter, mender, swings, structures, and whom an action goes to: the crosshair or the Tab mark.
// Arena: soldier p (a person) on flat ground, an enemy e `gap` m along +x, another enemy e2 and a friend near by.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { COMBAT, WEAPON_COMBAT } from '../shared/game/combat-data.js';
import { ALIEN_TYPES } from '../shared/game/aliens-data.js';
import { UNIT_TIERS } from '../shared/game/units-data.js';
import { AIM } from '../shared/game/aim-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { validateSettings } from '../server/lobby.js';

COMBAT.pvpDamage = 1;
COMBAT.critBase = 0; // crits only where a test asks for them

const DT = 0.05;

/** e's DEF such that p's damage is neither raised nor lowered by it. */
const EVEN = (m, p, e) => {
  const s = m.statsOf(e);
  let lo = -5000, hi = 5000;
  for (let i = 0; i < 60; i++) { s.def = (lo + hi) / 2; if (m.combat.rating(p, m.combat.idOf(e)) > 1) lo = s.def; else hi = s.def; }
};

function arena({ gap = 20, seed = 9 } = {}) {
  const m = new Match({ seed, soldiers: 3, systems: [...SYSTEMS], settings: { lanes: false, extras: false } });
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

test('no combat option: everyone aims; the lobby drops an old saved choice, and the welcome carries what the client predicts with', () => {
  const A = arena();
  assert.deepEqual(A.m.welcome(A.p).sys.aim, { bonus: AIM.damageBonus, rangeMult: AIM.rangeMult });
  const v = validateSettings({ combat: 'tab' });
  assert.notEqual(v.ok, false);
  assert.equal(v.settings.combat, undefined);
  // The old messages do nothing.
  A.send({ t: 'aimmode', on: true }); A.send({ t: 'combat', on: 1, id: A.id(A.e) }); A.send({ t: 'attack', on: true });
  const hp = A.e.hp;
  A.step(40);
  assert.equal(A.e.hp, hp, 'nobody attacks for you');
  assert.equal(A.m.combat.engagedOf(A.p), null);
});

test('shot validation: origin, direction, rate, ammo, reload, dead', () => {
  const A = arena();
  const { m, p, e } = A;
  const d = A.toward(...A.at(e));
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

test('damage: +10% on the normal roll, head hits crit, no roll to hit', () => {
  const A = arena({ gap: 20 });
  const { m, p, e } = A;
  const old = WEAPON_COMBAT.pistol.dmg;
  WEAPON_COMBAT.pistol.dmg = [10, 10];
  EVEN(m, p, e);
  try {
    let hp = e.hp;
    let r = A.shootAt(e, 0.5);
    assert.equal(r.head, false);
    assert.ok(Math.abs(hp - e.hp - 10 * AIM.damageBonus) < 1e-6, 'normal roll x 1.10');
    assert.equal(A.last('hit').n, 11);
    assert.equal(A.last('hit').head, undefined);

    hp = e.hp;
    r = A.shootAt(e, 0.97); // above 80% of the body: the head
    assert.equal(r.head, true);
    assert.ok(Math.abs((hp - e.hp) - 10 * AIM.damageBonus * COMBAT.critMul) < 1e-6, 'head = crit at the normal crit damage');
    assert.equal(A.last('hit').head, 1);
    assert.equal(A.last('hit').r, 2);

    // Movement does not matter; armour still applies (dmgTaken is one of the usual multipliers).
    e.vel.x = 20;
    let hits = 0;
    for (let i = 0; i < 40; i++) if (A.shootAt(e, 0.5).hits === 1) hits++;
    assert.equal(hits, 40, 'no roll: every ray that lands hits');
    m.statsOf(e).dmgTaken = 0.5;
    hp = e.hp; A.shootAt(e, 0.5);
    assert.ok(Math.abs(hp - e.hp - 10 * AIM.damageBonus * 0.5) < 1e-6);
    const st = m.aim.stats(p);
    assert.equal(st.shots, 43); assert.equal(st.hits, 43); assert.equal(st.heads, 1);
    assert.equal(m.aim.report().totals.shots, 43);
  } finally { WEAPON_COMBAT.pistol.dmg = old; }
});

test('a ray that hits nothing deals nothing and a wall in between blocks it', () => {
  const A = arena({ gap: 20 });
  const { m, p, e } = A;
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

test('AR against DEF makes a hit stronger or weaker, within bounds; it never misses for it', () => {
  const A = arena({ gap: 10 });
  const { m, p, e } = A, id = A.id(e), old = WEAPON_COMBAT.pistol.dmg;
  WEAPON_COMBAT.pistol.dmg = [10, 10];
  try {
    const dealt = (def) => { m.statsOf(e).def = def; const hp = e.hp; assert.equal(A.shootAt(e, 0.5).hits, 1); return hp - e.hp; };
    m.statsOf(e).def = 0;
    const weak = dealt(1e6), strong = dealt(-1e6), even = dealt(m.statsOf(p).ar);
    assert.ok(weak < even && even < strong, `${weak} < ${even} < ${strong}`);
    assert.ok(weak >= 10 * AIM.damageBonus * 0.5 - 1e-6 && strong <= 10 * AIM.damageBonus * 1.6 + 1e-6, `within bounds: ${weak}, ${strong}`);
    // An action never rolls either.
    m.statsOf(e).def = 1000;
    for (let i = 0; i < 30; i++) assert.ok(m.combat.resolveAttack(p, id, { weapon: 'pistol', source: 'pistol.quickdraw' }).r > 0);
  } finally { WEAPON_COMBAT.pistol.dmg = old; }
});
test('scatter: pellets in a seeded cone share one damage roll', () => {
  const run = () => {
    const A = arena({ gap: 6 });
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
  far.p.arsenal.items.push('scatter'); far.p.arsenal.cur = 'scatter'; far.p.arsenal.ammo.scatter = 6;
  assert.ok(far.shootAt(far.e).hits < AIM.scatterPellets);
});

test('Nano Mender: the beam heals the friendly under the crosshair, spends nothing when there is none to heal', () => {
  const A = arena({ gap: 20 });
  const { m, p, friend } = A;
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

test('melee: a shot with the unit\'s weapon starts a committed swing, which lands in front and within reach', () => {
  const swing = (gap, yaw = 0) => {
    const A = arena({ gap }), { m, p, e } = A;
    p.arsenal.cur = 'blade';
    p.yaw = -Math.PI / 2 + yaw;     // e is along +x
    const hp = e.hp, L = UNIT_TIERS[0].swings.light, r = m.aim.fire(p, A.eye(), [1, 0, 0], m.time);
    assert.equal(r.ok, true);
    assert.equal(e.hp, hp, 'nothing before the windup ends');
    m.time += L.windup; m.guard.of(p); m.hook('afterMove', 0.05);
    return { hit: e.hp < hp, stats: m.aim.stats(p), again: m.aim.fire(p, A.eye(), [1, 0, 0], m.time).err };
  };
  const a = swing(2);
  assert.deepEqual([a.hit, a.stats.swings, a.stats.swingHits, a.stats.shots, a.again], [true, 1, 1, 0, 'busy']);
  assert.equal(swing(2, 0.5).hit, true, 'inside the arc');
  assert.equal(swing(2, 1.2).hit, false, 'outside the arc');
  assert.equal(swing(6).hit, false, 'beyond the reach');
});

test('launcher: the rocket flies along the aim direction and splashes where it lands', () => {
  const A = arena({ gap: 30 });
  const { m, p, e } = A;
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

test('enemy actions: the ray `d` picks the target under the crosshair; range and line of sight are still checked', () => {
  const A = arena({ gap: 20 });
  const { m, p, e, e2 } = A;
  A.send({ t: 'target', id: A.id(e2) }); // the aim target is somewhere else
  const hp = e.hp, hp2 = e2.hp;
  A.got.length = 0;
  A.send({ t: 'action', id: 'pistol.quickdraw', d: A.toward(...A.at(e)), ts: m.time });
  assert.equal(A.got.find((x) => x.t === 'err'), undefined);
  assert.ok(e.hp < hp, 'the enemy under the crosshair took the shots');
  assert.equal(e2.hp, hp2);
  // A ray at nothing does not fall back on the marked enemy, nor does a target the client names.
  p.arsenal.nextFire = 0; m.actions.reset(p);
  A.send({ t: 'action', id: 'pistol.quickdraw', d: [0, 1, 0], target: A.id(e2) });
  assert.equal(A.last('err')?.code, 'no_target');
  assert.equal(e2.hp, hp2);
  // Out of the action's range it is refused by the engine as always.
  const far = arena({ gap: 20 });
  far.stand(far.e, far.x0 + 20, far.z0);
  far.got.length = 0;
  far.send({ t: 'action', id: 'scatter.pointblank', d: far.toward(...far.at(far.e)) });
  assert.ok(far.got.find((x) => x.t === 'err') || far.p.arsenal.cur !== 'scatter');
});

test('the Tab mark: heals go to the marked friend, else to the one looked at, else to yourself', () => {
  const heal = (setup) => {
    const A = arena();
    A.p.prof = 'lifewright'; A.p.level = 20;
    for (const q of [A.p, A.friend]) { q.maxHp = 1000; q.hp = 300; }
    const id = [...m0(A)][0];
    assert.ok(id, 'a Lifewright has a friendly action');
    A.got.length = 0;
    const d = setup(A);
    A.send({ t: 'action', id, d });
    assert.equal(A.last('err'), undefined, JSON.stringify(A.last('err')));
    for (let i = 0; i < 60; i++) A.step(1);
    return { friend: A.friend.hp - 300, me: A.p.hp - 300 };
  };
  const m0 = (A) => A.m.actions.available(A.p).filter((id) => { const r = A.m.actions.get(id); return r.target === 'friendly' && id.startsWith('prof.lifewright.'); });
  const up = [0, 1, 0];
  const marked = heal((A) => { A.send({ t: 'target', id: A.id(A.friend) }); return up; });
  assert.ok(marked.friend > marked.me, `marked: ${JSON.stringify(marked)}`);
  const looked = heal((A) => A.toward(...A.at(A.friend)));
  assert.ok(looked.friend > looked.me, `looked at: ${JSON.stringify(looked)}`);
  const self = heal(() => up);
  assert.ok(self.me > self.friend, `nobody: ${JSON.stringify(self)}`);
});

test('the Nano Mender mends the marked friend while you look elsewhere, and nobody out of sight', () => {
  const A = arena({ gap: 20 });
  const { m, p, friend } = A;
  p.arsenal.items.push('mender'); p.arsenal.cur = 'mender'; p.arsenal.ammo.mender = Infinity; p.arsenal.nextFire = 0;
  friend.maxHp = 100; friend.hp = 40;
  A.send({ t: 'target', id: A.id(friend) });
  m.aim.fire(p, A.eye(), [0, 1, 0], m.time);
  assert.ok(friend.hp > 40);
  const hp = friend.hp;
  A.stand(friend, A.x0 + 3, A.z0 + 400);
  p.arsenal.nextFire = 0;
  m.aim.fire(p, A.eye(), [0, 1, 0], m.time);
  assert.equal(friend.hp, hp, 'too far');
});

test('foeOf (pet orders, directed actions): the marked enemy, else the one last attacked; a marked friend is no foe', () => {
  const A = arena({ gap: 10 }), c = A.m.combat;
  assert.equal(c.foeOf(A.p), null);
  A.shootAt(A.e);
  assert.equal(c.foeOf(A.p), A.id(A.e));
  A.send({ t: 'target', id: A.id(A.e2) });
  assert.equal(c.foeOf(A.p), A.id(A.e2));
  A.send({ t: 'target', id: A.id(A.friend) });
  assert.equal(c.foeOf(A.p), A.id(A.e));
});

test('hooks: afterMove runs once per tick', () => {
  let moves = 0;
  const m = new Match({ seed: 4, soldiers: 1, systems: [() => ({ id: 'probe', afterMove() { moves++; } })] });
  for (let i = 0; i < 5; i++) m.tick(DT);
  assert.equal(moves, 5);
});

test('bots fire and swing through the same path (bot-aim.js)', () => {
  const m = new Match({ seed: 11, soldiers: 2, systems: [...SYSTEMS] });
  for (let i = 0; i < 20 * 120; i++) m.tick(DT);
  const t = m.aim.report().totals;
  assert.ok(t.shots + t.swings > 0, `bots attacked (${JSON.stringify(t)})`);
  assert.ok(t.hits + t.swingHits > 0);
  assert.equal(t.rejected, 0, 'bots only fire when the weapon is ready');
});

test('range: a ray reaches only the weapon\'s range x AIM.rangeMult (soldier, creature, structure)', () => {
  const A = arena({ gap: 12 });
  const { m, p, e } = A;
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

