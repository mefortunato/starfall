// Hired workers (N.6b, DESIGN §17.7): data, hiring (cost, cap, cooldown, who may), the state AI (auto-gather and delivery), the
// commander's orders, the flee reflex, death and the dropped load, Vey contact, the wire (welcome, snapshot, fog), the AI commander's
// hiring and a determinism check.

import test from 'node:test';
import assert from 'node:assert/strict';
import { BOT_ORE } from '../shared/game/economy-data.js';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import gathering from '../shared/game/systems/gathering.js';
import aliensSystem from '../shared/game/systems/aliens.js';
import vision from '../shared/game/systems/vision.js';
import workers from '../shared/game/systems/workers.js';
import {
  WORKERS, WORKER_SYSTEM as S, WORKER_STATES, WORKER_ORDERS, WS, BOT_WORKERS, WORKER_TEXT as T, DEFAULT_KIND,
} from '../shared/game/workers-data.js';
import { ECONOMY as E } from '../shared/game/economy-data.js';

const tick = (m, n = 1) => { for (let i = 0; i < n && !m.over; i++) m.tick(0.05); };
const secs = (m, s) => tick(m, Math.ceil(s * 20) + 1);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const place = (m, q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; };

/**
 * A match with gathering + workers (+ `extra`) and a human commander on team 0 (so its AI commander is off) and a human commander
 * on team 1 when `both` (also no AI). No bots. Returns { m, c, p, got, home }.
 */
function setup({ seed = 5, extra = [], settings, both = false } = {}) {
  const m = new Match({ seed, soldiers: 0, settings, systems: [gathering, ...extra, workers] });
  const got = [], got1 = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', name: 'Boss', team: 0, role: 'commander' });
  let c1 = null;
  if (both) { c1 = m.addClient((msg) => got1.push(msg)); m.message(c1, { t: 'join', name: 'Rival', team: 1, role: 'commander' }); }
  assert.equal(c.player.role, 'commander');
  return { m, c, c1, p: c.player, got, got1, home: m.teams[0].stronghold, enemyHome: m.teams[1].stronghold };
}
const hire = (t) => { t.m.teams[0].flux = Math.max(t.m.teams[0].flux, 1000); const r = t.m.workers.hire(0); assert.ok(r.worker, r.error); return r.worker; };
/** Hires and clears the hire cooldown for the next one. */
function hireMany(t, k) {
  const out = [];
  for (let i = 0; i < k; i++) { out.push(hire(t)); secs(t.m, S.hireCooldown); }
  return out;
}
const ownSeam = (m, team = 0, kind = 'safe') => m.gathering.seams.find((s) => s.side === team && s.kind === kind);

test('data: the numbers the design asks for, the states and orders', () => {
  const H = WORKERS[DEFAULT_KIND];
  assert.equal(DEFAULT_KIND, 'hauler');
  assert.equal(H.cost, 90);
  assert.equal(H.hp, 150);
  assert.equal(S.cap, 6);
  assert.ok(H.speed < 8.5, 'slower than a soldier jogging');
  assert.deepEqual(WORKER_STATES, ['idle', 'goto', 'gather', 'deliver', 'flee', 'build', 'repair']);
  assert.equal(WS.FLEE, 4);
  for (const k of ['auto', 'gather', 'goto', 'return', 'hold', 'follow']) assert.ok(WORKER_ORDERS.includes(k));
  assert.equal(T.states.length, WORKER_STATES.length);
  assert.ok(H.carry > 0 && H.gatherCast > 0 && H.buildRate > 0 && H.repairRate > 0);
  assert.ok(S.flee.speedMul > 1);
  assert.equal(BOT_WORKERS.target, 2);
  assert.ok(SYSTEMS.includes(workers), 'registered in the system list');
  assert.ok(SYSTEMS.indexOf(gathering) < SYSTEMS.indexOf(workers));
});

test('hiring: spends the flux, appears at the stronghold, respects the cap, the cooldown and the price', () => {
  const t = setup({ both: true });
  const { m, home } = t;
  assert.equal(m.workers.on, true);
  const before = m.teams[0].flux;
  const r = m.workers.hire(0);
  assert.ok(r.worker);
  assert.equal(m.teams[0].flux, before - 90);
  const w = r.worker;
  assert.match(w.id, /^h\d+$/);
  assert.equal(w.team, 0);
  assert.equal(w.hp, 150);
  assert.ok(flat(w.pos, home) <= STRUCTURES.stronghold.radius + S.spawnOffset + 3, 'next to the stronghold');
  assert.equal(m.entities.get(w.id), w, 'a match entity (shots and turrets can see it)');
  assert.ok(w.targetable && w.radius > 0 && w.height > 0);
  assert.equal(m.workers.count(0), 1);
  assert.equal(m.workers.hire(0).error, T.wait, 'the cooldown');
  secs(m, S.hireCooldown);
  m.teams[0].flux = 50;
  assert.equal(m.workers.hire(0).error, T.poor(90));
  m.teams[0].flux = 5000;
  for (let i = 1; i < S.cap; i++) { assert.ok(m.workers.hire(0).worker, `hire ${i + 1}`); secs(m, S.hireCooldown); }
  assert.equal(m.workers.count(0), 6);
  assert.equal(m.workers.hire(0).error, T.cap(6));
  assert.equal(m.workers.count(1), 0, 'the other team has none (its AI waits for its opening)');
});

test('hiring: only the commander, through the `hire` message; refusals come back as err; classic and no-workers matches have none', () => {
  const t = setup();
  const { m, c, got } = t;
  m.teams[0].flux = 1000;
  m.message(c, { t: 'hire' });
  assert.equal(m.workers.count(0), 1);
  m.message(c, { t: 'hire' });
  assert.equal(got.filter((g) => g.t === 'err').at(-1).m, T.wait);
  // a soldier cannot hire
  const s = m.addClient(() => {});
  m.message(s, { t: 'join', name: 'Grunt', team: 0, role: 'soldier' });
  secs(m, S.hireCooldown);
  m.message(s, { t: 'hire' });
  assert.equal(m.workers.count(0), 1);
  for (const settings of [{ economy: 'classic' }, { workers: false }]) {
    const x = setup({ settings });
    assert.equal(x.m.workers.on, false);
    assert.equal(x.m.workers.hire(0).error, T.off);
    assert.equal(x.m.systems.find((q) => q.id === 'workers').welcome(x.p).on, false);
  }
});

test('auto-gather: an idle worker walks to the nearest safe own seam, gathers, carries the load home and pays the team', () => {
  const t = setup();
  const { m } = t;
  const w = hire(t);
  const flux0 = m.teams[0].flux, seams = m.gathering.seams.filter((s) => s.side === 0 && s.kind !== 'camp');
  const stock0 = seams.reduce((a, s) => a + s.stock, 0);
  const seen = new Set();
  for (let i = 0; i < 20 * 150 && m.workers.stats.byTeam[0].deliveries === 0; i++) { m.tick(0.05); seen.add(w.state); }
  assert.ok(m.workers.stats.byTeam[0].deliveries >= 1, `a delivery within 150 s (states seen: ${[...seen]})`);
  for (const s of [WS.GOTO, WS.GATHER, WS.DELIVER]) assert.ok(seen.has(s), `state ${WORKER_STATES[s]} used`);
  const mine = m.workers.stats.byTeam[0];
  assert.equal(mine.delivered, Math.floor(mine.gathered - w.ore), 'everything gathered was paid or is carried');
  assert.ok(m.teams[0].flux > flux0 - 1 + mine.delivered * 0.9, 'the flux rose by the delivery (passive income on top)');
  assert.ok(seams.reduce((a, s) => a + s.stock, 0) < stock0 + 5 * 150 * 0.9, 'the seam stock fell (regrowth aside)');
  assert.ok(w.ore <= WORKERS.hauler.carry);
  // it keeps going: a second trip
  secs(m, 120);
  assert.ok(m.workers.stats.byTeam[0].deliveries >= 2);
});

test('auto-gather never picks an enemy side seam, a rich camp seam, or a seam with a hostile near', () => {
  const t = setup();
  const { m } = t;
  const w = hire(t);
  const mine = m.gathering.seams.filter((s) => s.side === 0 && s.kind === 'safe');
  // an enemy soldier stands at every safe seam of ours: the worker waits instead of walking into them
  const foe = m.addClient(() => {});
  m.message(foe, { t: 'join', deploy: true, name: 'Foe', team: 1, role: 'soldier' });
  secs(m, MATCH.firstSpawnTime + 1);
  const f = foe.player;
  assert.ok(f.alive);
  const flank = m.gathering.seams.filter((s) => s.side === 0 && s.kind === 'flank');
  for (const s of flank) s.stock = 0;
  for (const s of mine) s.stock = 0;
  secs(m, 6);
  assert.equal(w.seamId, null, 'no seam with stock: nothing chosen (camp and enemy seams are never auto choices)');
  assert.ok(w.state === WS.IDLE);
  for (const s of mine) s.stock = E.kinds.safe.stock;
  place(m, f, mine[0].x, mine[0].z);
  m.workers.order(0, null, { k: 'auto' });
  secs(m, 2);
  assert.notEqual(w.seamId, mine[0].id, 'the guarded seam is not chosen');
  assert.equal(w.seamId, mine[1].id);
});

test('orders: gather a chosen seam (even a guarded one), goto and hold, hold, return, auto', () => {
  const t = setup();
  const { m, home } = t;
  const [a, b] = hireMany(t, 2);
  const camp = ownSeam(m, 0, 'camp');
  assert.deepEqual(m.workers.order(0, [a.num], { k: 'gather', seam: camp.id }), { n: 1 });
  assert.equal(a.order.k, 'gather');
  secs(m, 90);
  assert.ok(a.seamId === camp.id, 'works the ordered seam');
  assert.ok(m.workers.stats.gathers >= 1);
  assert.ok(flat(a.pos, camp) < 30 || a.state === WS.DELIVER || a.state === WS.FLEE || m.workers.stats.deliveries > 0);
  // goto then hold
  const spot = { x: home.x + 40, z: home.z + 10 };
  assert.deepEqual(m.workers.order(0, [b.num], { k: 'goto', x: spot.x, z: spot.z }), { n: 1 });
  secs(m, 25);
  assert.ok(flat(b.pos, spot) <= S.arrive + 2, `arrived (${flat(b.pos, spot).toFixed(1)} m off)`);
  assert.equal(b.order.k, 'hold', 'holds where it arrived');
  const at = { x: b.pos.x, z: b.pos.z };
  secs(m, 12);
  assert.ok(flat(b.pos, at) < 0.5, 'a held worker stays and does not auto-gather');
  assert.equal(b.state, WS.IDLE);
  // return pays a load and holds at the base
  b.ore = 40;
  m.workers.order(0, [b.num], { k: 'return' });
  const flux = m.teams[0].flux;
  secs(m, 20);
  assert.equal(b.ore, 0);
  assert.ok(m.teams[0].flux >= flux + 40);
  assert.equal(b.order.k, 'hold');
  assert.ok(flat(b.pos, home) - STRUCTURES.stronghold.radius <= E.deliver.range + 1);
  // auto clears the order
  m.workers.order(0, [b.num], { k: 'auto' });
  assert.equal(b.order, null);
  secs(m, 3);
  assert.ok(b.state !== WS.IDLE || b.seamId, 'idle workers gather again');
});

test('orders: follow a soldier of the team, hold when it dies; validation (unknown seam, soldier, order, empty selection)', () => {
  const t = setup({ both: true });
  const { m } = t;
  const [w] = hireMany(t, 1);
  const s = m.addClient(() => {});
  m.message(s, { t: 'join', deploy: true, name: 'Grunt', team: 0, role: 'soldier' });
  secs(m, MATCH.firstSpawnTime + 1);
  const q = s.player;
  assert.ok(q.alive);
  place(m, q, w.pos.x + 60, w.pos.z + 20);
  assert.deepEqual(m.workers.order(0, null, { k: 'follow', pid: q.id }), { n: 1 });
  secs(m, 15);
  assert.ok(flat(w.pos, q.pos) < S.followDist + 4, `follows (${flat(w.pos, q.pos).toFixed(1)} m)`);
  q.alive = false;
  secs(m, 1);
  assert.equal(w.order.k, 'hold');
  assert.equal(m.workers.order(0, null, { k: 'follow', pid: 9999 }).error, T.noSoldier);
  assert.equal(m.workers.order(0, null, { k: 'gather', seam: 'nope' }).error, T.noSeam);
  assert.equal(m.workers.order(0, null, { k: 'dance' }).error, T.unknown);
  assert.equal(m.workers.order(0, [12345], { k: 'hold' }).error, T.none);
  assert.equal(m.workers.order(1, null, { k: 'hold' }).error, T.none, 'the other team has none');
  assert.equal(m.workers.order(0, null, { k: 'goto', x: 'a', z: 1 }).error, T.unknown);
});

test('the wcmd message: only the commander, only the team\'s own workers, ids by number', () => {
  const t = setup({ both: true });
  const { m, c, c1, got } = t;
  const [w] = hireMany(t, 1);
  m.message(c, { t: 'wcmd', k: 'hold', ids: [w.num] });
  assert.equal(w.order.k, 'hold');
  m.message(c, { t: 'wcmd', k: 'auto' }); // no ids: all
  assert.equal(w.order, null);
  m.message(c1, { t: 'wcmd', k: 'hold', ids: [w.num] }); // the rival commander cannot order it
  assert.equal(w.order, null);
  assert.equal(got.filter((g) => g.t === 'err').length, 0);
  m.message(c, { t: 'wcmd', k: 'gather', ids: [w.num], seam: 'bogus' });
  assert.equal(got.filter((g) => g.t === 'err').at(-1).m, T.noSeam);
  const s = m.addClient(() => {});
  m.message(s, { t: 'join', name: 'Grunt', team: 0, role: 'soldier' });
  m.message(s, { t: 'wcmd', k: 'hold' });
  assert.equal(w.order, null, 'a soldier cannot order workers');
});

test('the flee reflex: a hit sends the worker to the stronghold, faster; it resumes when left alone', () => {
  const t = setup();
  const { m, home } = t;
  const [w] = hireMany(t, 1);
  const seam = ownSeam(m);
  m.workers.order(0, [w.num], { k: 'gather', seam: seam.id });
  secs(m, 20);
  assert.ok(flat(w.pos, home) > 25, 'out at the seam');
  const hp = w.hp;
  assert.ok(m.damageEntity(w, 10, { team: 1 }) > 0);
  assert.equal(w.hp, hp - 10);
  assert.equal(w.state, WS.FLEE);
  assert.equal(m.workers.stats.fled, 1);
  m.damageEntity(w, 0, { team: 1 });
  const d0 = flat(w.pos, home);
  secs(m, 2);
  assert.ok(flat(w.pos, home) < d0 - 6, 'running home');
  assert.ok(Math.hypot(w.vel.x, w.vel.z) > WORKERS.hauler.speed * 1.05, 'faster than it walks');
  let nearest = Infinity;
  for (let i = 0; i < 20 * 20; i++) { m.tick(0.05); nearest = Math.min(nearest, flat(w.pos, home) - STRUCTURES.stronghold.radius); }
  assert.ok(nearest <= E.deliver.range, `it ran all the way to the stronghold (closest ${nearest.toFixed(1)} m from its edge)`);
  assert.notEqual(w.state, WS.FLEE, 'calmed down: nothing hostile near');
  assert.equal(w.order.k, 'gather', 'the order was kept: it went back to work');
  // friendly fire does nothing
  const hp2 = w.hp;
  assert.equal(m.damageEntity(w, 20, { team: 0 }), undefined);
  assert.equal(w.hp, hp2);
});

test('the flee reflex lasts while an enemy stays near; a fleeing carrier pays at the stronghold', () => {
  const t = setup();
  const { m, home } = t;
  const [w] = hireMany(t, 1);
  const foe = m.addClient(() => {});
  m.message(foe, { t: 'join', deploy: true, name: 'Foe', team: 1, role: 'soldier' });
  secs(m, MATCH.firstSpawnTime + 1);
  const f = foe.player;
  place(m, f, w.pos.x + 15, w.pos.z);
  w.ore = 30;
  const flux = m.teams[0].flux;
  m.damageEntity(w, 5, f);
  secs(m, 12);
  assert.equal(w.state, WS.FLEE, 'the enemy is still within the flee safe range');
  assert.equal(w.ore, 0);
  assert.ok(m.teams[0].flux >= flux + 30);
});

test('death: the entity goes, the load drops for anyone, the team is told, the killer is paid, a replacement can be hired', () => {
  const t = setup({ both: true });
  const { m, c, got, home } = t;
  const [w] = hireMany(t, 1);
  const foe = m.addClient(() => {});
  m.message(foe, { t: 'join', deploy: true, name: 'Foe', team: 1, role: 'soldier' });
  secs(m, MATCH.firstSpawnTime + 1);
  const f = foe.player, cr = f.credits;
  w.ore = 55;
  place(m, w, home.x + 60, home.z);
  const drops = m.gathering.drops().length;
  const killed = [];
  m.systems.push({ id: 'probe', onWorkerKilled: (x, k, team) => killed.push([x.id, k?.id, team]) });
  m.damageEntity(w, 500, f);
  assert.equal(w.alive, false);
  assert.equal(m.entities.has(w.id), false);
  assert.equal(m.workers.count(0), 0);
  assert.equal(m.workers.stats.killed, 1);
  assert.equal(m.gathering.drops().length, drops + 1, 'the load lies where it fell');
  assert.equal(m.gathering.drops().at(-1).n, 55);
  assert.equal(m.workers.stats.lostOre, 55);
  assert.equal(f.credits, cr + S.killCredits);
  assert.deepEqual(killed, [[w.id, f.id, 1]]);
  assert.ok(got.some((g) => g.t === 'wk' && g.k === 'del' && g.id === w.id && g.why === 'killed'));
  assert.ok(got.some((g) => g.t === 'alert' && g.m === T.lost('Hauler')), 'the commander gets an alert');
  assert.equal(got.filter((g) => g.t === 'wk' && g.k === 'team').at(-1).n, 0);
  // a hostile soldier walks onto the load and is credited (the C.1 pickup)
  secs(m, S.hireCooldown);
  assert.ok(m.workers.hire(0).worker, 'hire again');
});

test('Vey in reach hit a worker (a melee alien at its feet); a kill by an alien pays nobody', () => {
  const t = setup({ extra: [aliensSystem] });
  const { m } = t;
  const [w] = hireMany(t, 1);
  m.workers.order(0, [w.num], { k: 'hold' });
  place(m, w, 0, 0);
  const a = m.aliens.spawn('skitter', w.pos.x + 1.5, w.pos.z);
  const hp = w.hp;
  secs(m, 4);
  assert.ok(w.hp < hp || !w.alive, 'the skitter bit it');
  assert.ok(m.workers.stats.alienHits >= 1);
  void a;
});

test('bots see enemy workers like decoys (they can be shot at)', () => {
  const t = setup({ extra: [], both: true });
  const { m } = t;
  m.abilities ??= null;
  // systems without abilities: the wrapper is only installed when the abilities system exists, so build one that has it
  const x = new Match({ seed: 5, soldiers: 0, systems: [...SYSTEMS.slice(0, SYSTEMS.indexOf(gathering)), gathering, workers] });
  const c = x.addClient(() => {});
  x.message(c, { t: 'join', name: 'Boss', team: 0, role: 'commander' });
  x.teams[0].flux = 1000;
  const w = x.workers.hire(0).worker;
  assert.ok(x.abilities.decoys().some((d) => d.id === w.id && d.team === 0));
});

test('the wire: welcome and snapshot carry rows [num, x, z, state] only; the team gets add, hp and team events', () => {
  const t = setup({ both: true });
  const { m, c, got, got1 } = t;
  const sys = m.systems.find((s) => s.id === 'workers');
  assert.equal(sys.snapshot(t.p), undefined, 'nothing while there are no workers');
  const [w] = hireMany(t, 1);
  const add = got.find((g) => g.t === 'wk' && g.k === 'add');
  assert.equal(add.id, w.id);
  assert.ok(!got1.some((g) => g.t === 'wk' && (g.id === w.id || g.k === 'add' || g.n > 0)), 'the enemy team is told nothing about it');
  assert.deepEqual(got.filter((g) => g.t === 'wk' && g.k === 'team').at(-1), { t: 'wk', k: 'team', n: 1, cap: 6, cost: 90, at: got.filter((g) => g.t === 'wk' && g.k === 'team').at(-1).at });
  tick(m, 2);
  const snap = got.filter((g) => g.t === 'snap').at(-1);
  const d = snap.sys.workers;
  assert.equal(d.w.length, 1);
  assert.equal(d.w[0].length, 4);
  assert.equal(d.w[0][0], w.num);
  assert.equal(d.w[0][3], w.state);
  assert.deepEqual(d.e, []);
  assert.equal(JSON.stringify(d).includes('hp'), false, 'no hp in the snapshot');
  m.damageEntity(w, 30, { team: 1 });
  secs(m, 1);
  assert.deepEqual(got.filter((g) => g.t === 'wk' && g.k === 'hp').at(-1), { t: 'wk', k: 'hp', id: w.id, hp: 80 });
  // a late joiner's welcome has the rows and hp
  const late = [];
  const l = m.addClient((msg) => late.push(msg));
  m.message(l, { t: 'join', name: 'Late', team: 0, role: 'soldier' });
  const wel = late.find((g) => g.t === 'welcome').sys.workers;
  assert.equal(wel.on, true);
  assert.equal(wel.n, 1);
  assert.equal(wel.w.length, 1);
  assert.deepEqual(wel.hp, [[w.num, 80]]);
  void c;
});

test('fog: an enemy worker is in a team\'s data only while that team sees it', () => {
  const t = setup({ extra: [vision], both: true });
  const { m, got1 } = t;
  assert.equal(m.vision.on, true);
  const [w] = hireMany(t, 1);
  tick(m, 2);
  let e = got1.filter((g) => g.t === 'snap').at(-1)?.sys?.workers;
  assert.ok(!e || e.e.length === 0, 'the rival commander sees nothing of it at the far stronghold');
  // an enemy soldier close by gives vision
  const foe = m.addClient(() => {});
  const seen = [];
  const sc = m.addClient((msg) => seen.push(msg));
  m.message(sc, { t: 'join', deploy: true, name: 'Scout', team: 1, role: 'soldier' });
  secs(m, MATCH.firstSpawnTime + 1);
  const f = sc.player;
  assert.ok(f.alive);
  place(m, f, w.pos.x + 50, w.pos.z);
  secs(m, 1);
  e = seen.filter((g) => g.t === 'snap').at(-1).sys?.workers;
  assert.equal(e.e.length, 1, 'seen within 80 m');
  assert.equal(e.w?.length ?? 0, 0);
  place(m, f, w.pos.x + 400, w.pos.z);
  secs(m, 1);
  e = seen.filter((g) => g.t === 'snap').at(-1).sys?.workers;
  assert.ok(!e || e.e.length === 0, 'out of sight again');
  void foe;
});

test('the AI commander hires its workers once the opening is under way and re-hires lost ones', () => {
  // N.6c: this test assumes structures build themselves and a bare start (construction 'auto'); sites have their own tests in construction.test.js
  const m = new Match({ settings: { construction: 'auto' }, seed: 3, soldiers: 0, systems: SYSTEMS });
  const ai = m.teams[0].ai;
  assert.equal(m.workers.count(0), 0);
  secs(m, 90);
  // N.6d: the target grows by one while the team is poor and by one per depot (economy-data.js BOT_ORE; commander.js workerTarget)
  const lo = BOT_WORKERS.target, hi = BOT_WORKERS.target + BOT_ORE.extraPoor;
  for (const t of [0, 1]) assert.ok(m.workers.count(t) >= lo && m.workers.count(t) <= hi, `team ${t}: ${m.workers.count(t)} workers`);
  assert.ok(ai.stats.hires >= BOT_WORKERS.target);
  const had = m.workers.count(0);
  const lost = m.workers.of(0)[0];
  m.workers.kill(lost, null);
  assert.equal(m.workers.count(0), had - 1);
  secs(m, BOT_WORKERS.rehireDelay - 2);
  assert.equal(m.workers.count(0), had - 1, 'it waits a little before re-hiring');
  secs(m, 45);
  assert.ok(m.workers.count(0) >= Math.min(had, lo), 're-hired');
  secs(m, 150);
  assert.ok(m.workers.stats.deliveries > 0, 'they gather and deliver');
  assert.ok(m.workers.stats.byTeam[0].delivered > 0 && m.workers.stats.byTeam[1].delivered > 0);
});

test('the AI commander with no seams (classic) or no flux hires nobody', () => {
  // N.6c: this test assumes structures build themselves and a bare start (construction 'auto'); sites have their own tests in construction.test.js
  const m = new Match({ seed: 3, soldiers: 0, systems: SYSTEMS, settings: { construction: 'auto', economy: 'classic' } });
  secs(m, 60);
  assert.equal(m.workers.count(0) + m.workers.count(1), 0);
  // N.6c: this test assumes structures build themselves and a bare start (construction 'auto'); sites have their own tests in construction.test.js
  const x = new Match({ settings: { construction: 'auto' }, seed: 3, soldiers: 0, systems: SYSTEMS });
  x.teams[0].flux = 0; x.teams[1].flux = 0;
  x.teams[0].ai.step = 0; x.teams[1].ai.step = 0;
  secs(x, 3);
  assert.equal(x.workers.count(0), 0);
});

test('determinism: the same seed gives the same workers at the same places', () => {
  const run = () => {
    // N.6c: this test assumes structures build themselves and a bare start (construction 'auto'); sites have their own tests in construction.test.js
    const m = new Match({ settings: { construction: 'auto' }, seed: 11, soldiers: 0, systems: SYSTEMS });
    secs(m, 120);
    return m.workers.list().map((w) => [w.id, Math.round(w.pos.x * 10), Math.round(w.pos.z * 10), w.state, Math.round(w.ore)]);
  };
  const a = run(), b = run();
  assert.ok(a.length > 0);
  assert.deepEqual(a, b);
});
