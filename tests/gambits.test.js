// The four gambits (DESIGN §17.26 to §17.29): lodestones, feints with Echoes, wiretaps and the Last Stand, and the rule that artillery and falling stars
// never finish a stronghold (§7.4).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { STRUCTURES, POWERS } from '../shared/game/data.js';
import { ESCALATION } from '../shared/game/escalation-data.js';
import { NO_ELITE, TOP_TIER, unitUnlocked } from '../shared/game/units-data.js';
import { LODESTONE, LODE_TAKE, LODE_THROW } from '../shared/game/lodestone-data.js';
import { STARFALL } from '../shared/game/starfall-data.js';
import { FEINT, FEINT_TEXT } from '../shared/game/feint-data.js';
import { MUSTER, ASSAULT_TEXT } from '../shared/game/assault-data.js';
import { WIRETAP, TAP_PLANT, TAP_PULL, TAP_TEXT, BOT_TAP } from '../shared/game/wiretap-data.js';
import { thinkErrand } from '../shared/game/bot-errands.js';
import { LAST_STAND, STAND_IDS, STAND_TEXT } from '../shared/game/laststand-data.js';

const secs = (m, s) => { for (let i = 0, n = Math.ceil(s * 20) + 1; i < n && !m.over; i++) m.tick(0.05); };
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Every system, two human commanders and one human soldier a side; no bots and no creatures. */
function setup({ seed = 5, settings, systems = SYSTEMS } = {}) {
  const m = new Match({ seed, soldiers: 0, settings: { lanes: false, outposts: false, starfall: false, vision: true, fields: false, ...settings }, systems });
  if (m.aliens) m.aliens.spawn = () => null;
  const got = { c: [[], []], s: [[], []] };
  const cmd = [0, 1].map((team) => { const h = m.addClient((x) => got.c[team].push(x)); m.message(h, { t: 'join', name: `C${team}`, team, role: 'commander' }); return h; });
  const sol = [0, 1].map((team) => { const h = m.addClient((x) => got.s[team].push(x)); m.message(h, { t: 'join', name: `S${team}`, team, role: 'soldier' }); m.spawn(h.player); return h; });
  m.teams[0].flux = m.teams[1].flux = 5000;
  return { m, cmd, sol, got, p: sol.map((h) => h.player) };
}
/** A finished structure `dist` m from team's stronghold toward the enemy. */
function put(m, team, type, dist = 40, side = 0) {
  const b = m.teams[team].stronghold, e = m.teams[1 - team].stronghold, l = flat(b, e), ux = (e.x - b.x) / l, uz = (e.z - b.z) / l;
  const s = m.addStructure(team, type, b.x + ux * dist - uz * side, b.z + uz * dist + ux * side, 0, 1);
  m.refreshTech(team);
  return s;
}
const at = (m, p, x, z) => { p.pos.x = x; p.pos.z = z; p.pos.y = m.terrain.heightAt(x, z); };
const texts = (g, t) => g.filter((x) => x.t === t).map((x) => x.m);

// ---------------------------------------------------------------- §7.4

test('the Orbital Lance and falling stars wear a stronghold down but never finish it, however late', () => {
  const { m } = setup({ systems: SYSTEMS.filter((s) => s.name !== 'laststand') });
  const hold = m.teams[1].stronghold, wall = put(m, 1, 'sentry', 80), floor = hold.maxHp * ESCALATION.siege.floor;
  const before = hold.hp;
  m.damageStructure(hold, 400, null, 'strike');
  assert.ok(Math.abs(before - hold.hp - 400) < 1e-6);
  m.time = 3000; for (let i = 0; i < 40; i++) m.tick(0.05);
  assert.ok(m.escalation.surged);
  const h2 = hold.hp;
  m.damageStructure(hold, 400, null, 'strike');
  assert.ok(h2 - hold.hp <= 400 + 1e-6, 'no surge multiplier');
  for (let i = 0; i < 30; i++) for (const src of ['strike', 'star']) m.damageStructure(hold, POWERS.strike.structDmg, null, src);
  assert.ok(Math.abs(hold.hp - floor) < 1e-6, `stops at the floor: ${hold.hp}`);
  assert.equal(m.over, null);
  m.damageStructure(wall, 1100, null, 'strike');
  assert.ok(!m.structures.has(wall.id), 'other buildings fall to it as before');
  m.damageStructure(hold, floor + 1e4, m.players.values().next().value);
  assert.equal(m.over?.winner, 0, 'a soldier finishes it');
});

// ---------------------------------------------------------------- §17.26

function star(m, spot, inS = LODESTONE.lock + 6) {
  // Drives the real starfall system: the next shower is announced now, one star of it over `spot`.
  const sf = m.starfall;
  while (!sf.next) m.tick(0.05);
  Object.assign(sf.next.spots[0], spot);
  Object.assign(sf.next.spots[1], { x: -spot.x, z: -spot.z });
  sf.next.at = m.time + inS;
  return sf.next;
}

test('a lodestone: take it, the star follows you, it breaches what stands there and leaves its ore', () => {
  const { m, p, got } = setup({ settings: { starfall: true } });
  const target = put(m, 1, 'sentry', 90), from = { x: target.x * 0.8, z: target.z * 0.8 };
  star(m, from, 20);
  at(m, p[0], target.x + 4, target.z);
  const s = m.lodestone.add(target.x + 4, target.z);
  assert.ok(m.actions.available(p[0]).includes(LODE_TAKE));
  assert.equal(m.actions.use(p[0], LODE_TAKE), null);
  secs(m, LODESTONE.take.cast + 0.2);
  assert.equal(m.lodestone.carrying(p[0]), s);
  assert.ok(m.statsOf(p[0]).speed < 1);
  assert.equal(m.reduce('canSprint', true, p[0]), false);
  m.tick(0.05);
  assert.equal(m.lodestone.catching(s), 0, 'the nearest star is caught');
  const d0 = flat(m.starfall.next.spots[0], target);
  secs(m, 2);
  const d1 = flat(m.starfall.next.spots[0], target);
  assert.ok(d0 - d1 > LODESTONE.pull * 1.5 || d1 < 6, `it moves at its pace: ${d0} -> ${d1}`);
  assert.ok(got.s[1].some((x) => x.t === 'lode' && x.k === 'st' && x.l.some((r) => r[4] === p[0].id)), 'while a star is coming the enemy sees the carrier');
  assert.ok(texts(got.c[1], 'alert').some((t) => /lodestone/i.test(t)), 'and is warned');
  // Throw it and run.
  p[0].yaw = 0;
  assert.equal(m.actions.use(p[0], LODE_THROW), null);
  assert.equal(m.lodestone.carrying(p[0]), null);
  Object.assign(s, { x: target.x + 3, z: target.z });
  at(m, p[0], target.x + 60, target.z);
  const rocks = m.starfall.rocks().length;
  while (m.starfall.next) m.tick(0.05);
  assert.ok(!m.structures.has(target.id), 'the turret is gone');
  assert.ok(m.starfall.rocks().length > rocks && m.starfall.rocks().some((r) => flat(r, target) < LODESTONE.blast.radius), 'ore lies where it stood');
  assert.ok(!m.lodestone.stones().includes(s), 'the stone burnt up with it');
  assert.ok(m.lodestone.stones().length >= 1, 'and the shower left new ones');
  assert.equal(m.lodestone.stats.hits[0], 1);
});

test('a lodestone falls with its carrier, the other side can carry it back, and it hurts both sides alike', () => {
  const { m, p } = setup({ settings: { starfall: true } });
  const target = put(m, 1, 'sentry', 90), own = put(m, 0, 'sentry', 90);
  star(m, { x: target.x, z: target.z }, 60);
  at(m, p[0], target.x + 4, target.z);
  const s = m.lodestone.add(target.x + 4, target.z);
  m.lodestone.take(p[0]);
  m.damagePlayer(p[0], 1e5, p[1], 'blade');
  assert.equal(s.held, null);
  assert.ok(s.live && flat(s, target) < 8, 'it lies where they fell and still pulls');
  at(m, p[1], s.x, s.z);
  assert.equal(m.lodestone.take(p[1]), null);
  assert.equal(m.lodestone.stats.returned[1], 1);
  assert.equal(s.team, 1);
  // Carried onto team 0's turret instead.
  at(m, p[1], own.x + 3, own.z);
  m.starfall.next.at = m.time + 1e3;
  secs(m, 1);
  while (flat(m.starfall.next.spots[0], own) > 6 && flat(m.starfall.next.spots[1], own) > 6 && m.time < 900) m.tick(0.05);
  m.starfall.next.at = m.time + 1;
  while (m.starfall.next) m.tick(0.05);
  assert.ok(!m.structures.has(own.id));
  assert.ok(m.structures.has(target.id));
});

test('a star nobody drags lands as it always did, and a carried stone with no star goes dead on the ground', () => {
  const { m, p } = setup({ settings: { starfall: true } });
  const t = put(m, 1, 'sentry', 90);
  star(m, { x: t.x, z: t.z }, 3);
  while (m.starfall.next) m.tick(0.05);
  assert.ok(m.structures.has(t.id), 'no blast without a stone');
  const s = m.lodestone.stones()[0];
  at(m, p[0], s.x, s.z);
  m.lodestone.take(p[0]); m.lodestone.toss(p[0]);
  assert.ok(m.starfall.nextAt - m.time > LODESTONE.fizzle + STARFALL.warn);
  secs(m, LODESTONE.fizzle + 0.5);
  assert.ok(!m.lodestone.stones().includes(s));
});

test('a strike by a star on a stronghold is weak and never the last blow', () => {
  const { m, p } = setup({ settings: { starfall: true } });
  const hold = m.teams[1].stronghold, near = { x: hold.x * 0.96, z: hold.z * 0.96 };
  star(m, near, 5);
  const s = m.lodestone.add(near.x, near.z);
  s.live = true; s.team = 0; void p;
  const hp = hold.hp;
  while (m.starfall.next) m.tick(0.05);
  assert.ok(hold.hp < hp && hp - hold.hp <= LODESTONE.blast.structDmg * LODESTONE.blast.stronghold + 1, `${hp - hold.hp}`);
});

// ---------------------------------------------------------------- §17.27

const run = (m, team, n = 40, side = 0) => {
  const b = m.teams[team].stronghold, e = m.teams[1 - team].stronghold, l = flat(b, e), ux = (e.x - b.x) / l, uz = (e.z - b.z) / l, pts = [];
  for (let i = 0; i < n; i++) { const d = l - 230 + i * 3.5; pts.push([b.x + ux * d - uz * side, b.z + uz * d + ux * side, 0]); }
  return { pts, race: 'terran', unit: 1, pid: 1, weapon: 'blade' };
};

test('a real run at the enemy is recorded; a feint needs a few of them, and the flux', () => {
  const { m, p } = setup();
  put(m, 1, 'sentry', 60);
  const b = m.teams[0].stronghold, e = m.teams[1].stronghold, l = flat(b, e);
  assert.equal(m.feint.call(0).error, FEINT_TEXT.tracks(0, FEINT.rec.minTracks));
  p[0].hp = p[0].maxHp = 1e6;
  for (let d = 80; d < l - 75; d += 0.4) { at(m, p[0], b.x + (e.x - b.x) / l * d, b.z + (e.z - b.z) / l * d); m.tick(0.05); }
  secs(m, FEINT.rec.tail + 1);
  assert.equal(m.feint.tracks(0).length, 1, 'one run kept');
  const t = m.feint.tracks(0)[0];
  assert.ok(t.pts.length > 40 && t.pid === p[0].id);
  for (let i = 0; i < 3; i++) m.feint.record(0, run(m, 0, 40, i * 5));
  m.teams[0].flux = FEINT.cost - 1;
  assert.equal(m.feint.call(0).error, FEINT_TEXT.poor(FEINT.cost));
  m.teams[0].flux = 1000;
  assert.ok(m.feint.call(0).ok);
  assert.equal(m.feint.call(0).error, FEINT_TEXT.running);
});

test('a feint sounds like an assault, and its Echoes walk the recorded runs without a shot', () => {
  const { m, cmd, got } = setup();
  const runs = [0, 1, 2, 3].map((i) => run(m, 0, 40, i * 5));
  runs.forEach((r) => m.feint.record(0, r));
  m.message(cmd[1], { t: 'feint' }); // the other commander has nothing to replay
  assert.ok(texts(got.c[1], 'err').length === 1);
  m.message(cmd[0], { t: 'feint' });
  secs(m, FEINT.rise - 0.5);
  assert.ok(!texts(got.c[1], 'alert').includes(ASSAULT_TEXT.warn));
  secs(m, 1);
  assert.ok(texts(got.c[1], 'alert').includes(ASSAULT_TEXT.warn), 'the same horns');
  secs(m, 6);
  const e = m.feint.echoes(0);
  assert.equal(e.length, 4);
  assert.ok(e.some((x) => runs.some((r) => r.pts.some(([px, pz]) => Math.hypot(px - x.pos.x, pz - x.pos.z) < 2.5))));
  const own = m.systemData('snapshot', cmd[0].player).feint, foe = m.systemData('snapshot', cmd[1].player).feint;
  assert.equal(own.length, 4);
  assert.equal(foe, undefined, 'the enemy sees them only where it can see');
  // One good hit bursts one; its own side cannot.
  m.damageEntity(e[0], 50, cmd[1].player);
  assert.equal(m.feint.echoes(0).length, 3);
  const h0 = m.feint.stats.called[0];
  secs(m, 25);
  assert.equal(m.feint.of(0), null, 'they fade at the end of their run');
  assert.equal(h0, 1);
});

test('turrets do not fire at Echoes, and a soldier who gets close sees through them all', () => {
  const { m, p, got } = setup();
  for (let i = 0; i < 4; i++) m.feint.record(0, run(m, 0, 40, i * 5));
  const e0 = run(m, 0).pts[20], gun = m.addStructure(1, 'sentry', e0[0] + 12, e0[1] + 12, 0, 1);
  m.feint.call(0);
  secs(m, FEINT.rise + 9);
  assert.equal(m.feint.echoes(0).length, 4);
  assert.equal(gun.target ?? null, null, 'the turret stays silent');
  assert.ok(m.abilities.decoys().filter((d) => d.id[0] === 'h').length === 4, 'bots take them for soldiers');
  for (let i = 0; i < 40 && !m.feint.of(0)?.exposed; i++) { const e = m.feint.echoes(0)[0]; at(m, p[1], e.pos.x + 5, e.pos.z); m.tick(0.05); }
  assert.ok(m.feint.of(0).exposed);
  assert.ok(texts(got.c[1], 'alert').includes(FEINT_TEXT.exposed));
  assert.equal(m.abilities.decoys().filter((d) => d.id[0] === 'h').length, 0);
  secs(m, FEINT.exposedFor + 0.3);
  assert.equal(m.feint.echoes(0).length, 0);
});

// ---------------------------------------------------------------- §17.28

function tapped() {
  const k = setup(), { m, p } = k;
  const relay = put(m, 1, 'beacon', 180);
  at(m, p[0], relay.x + STRUCTURES.beacon.radius + 2, relay.z);
  return { ...k, relay };
}

test('a wiretap tells the enemy commander\'s orders and building, late, to the listener alone', () => {
  const { m, p, cmd, got, relay } = tapped();
  assert.ok(m.actions.available(p[0]).includes(TAP_PLANT));
  assert.equal(m.actions.use(p[0], TAP_PLANT), null);
  secs(m, WIRETAP.plant.cast + 0.2);
  assert.equal(m.wiretap.on(relay.id)?.team, 0);
  assert.ok(!m.actions.available(p[0]).includes(TAP_PLANT), 'one tap a relay');
  got.c[0].length = got.c[1].length = 0;
  m.message(cmd[1], { t: 'order', kind: 'attack', x: 12, z: 34 });
  const lines = (g) => g.filter((x) => x.t === 'tap' && x.k === 'line').map((x) => x.l);
  secs(m, WIRETAP.delay - 1);
  assert.equal(lines(got.c[0]).length, 0, 'not yet');
  secs(m, 1.5);
  assert.deepEqual(lines(got.c[0]).map(({ k, kind, x, z }) => [k, kind, x, z]), [['order', 'attack', 12, 34]]);
  assert.equal(lines(got.c[1]).length, 0);
  const b = m.teams[1].stronghold;
  for (let r = 25; r < 70; r += 5) if (typeof m.build(1, 'extractor', b.x + r, b.z) !== 'string') break;
  for (let r = 20; r < 45; r += 4) if (typeof m.build(1, 'armory', b.x * 0.9 + r, b.z * 0.9) !== 'string') break;
  secs(m, WIRETAP.delay + 1);
  assert.ok(lines(got.c[0]).some((l) => l.k === 'build'));
  m.destroyStructure(relay, null);
  secs(m, 0.1);
  assert.equal(m.wiretap.taps().length, 0, 'gone with the relay');
});

test('the owners find a tap by walking past; they cut it, or feed it a false order that hides the real ones', () => {
  const { m, p, cmd, got, relay } = tapped();
  assert.equal(m.wiretap.plant(p[0]), null);
  at(m, p[0], relay.x + 90, relay.z);
  m.message(cmd[1], { t: 'tap', op: 'lie', x: 5, z: 5 });
  assert.deepEqual(texts(got.c[1], 'err'), [TAP_TEXT.nolie], 'not while nobody knows of it');
  at(m, p[1], relay.x + 30, relay.z);
  secs(m, 2);
  assert.equal(m.wiretap.on(relay.id).known, false);
  at(m, p[1], relay.x + STRUCTURES.beacon.radius + 1.5, relay.z);
  secs(m, WIRETAP.notice.seconds + 0.2);
  assert.equal(m.wiretap.on(relay.id).known, true);
  got.c[0].length = 0;
  m.message(cmd[1], { t: 'tap', op: 'lie', x: 55, z: -44 });
  m.message(cmd[1], { t: 'order', kind: 'attack', x: 1, z: 2 });
  secs(m, WIRETAP.delay + 0.5);
  const heard = got.c[0].filter((x) => x.t === 'tap' && x.k === 'line').map((x) => [x.l.x, x.l.z]);
  assert.deepEqual(heard, [[55, -44]]);
  assert.equal(m.teams[1].order.x, 1, 'its own soldiers have the real one');
  assert.ok(m.actions.available(p[1]).includes(TAP_PULL));
  assert.equal(m.actions.use(p[1], TAP_PULL), null);
  secs(m, WIRETAP.pull.cast + 0.2);
  assert.equal(m.wiretap.on(relay.id), null);
  assert.ok(got.c[0].some((x) => x.t === 'tap' && x.k === 'off'));
});

test('bots leave a found tap to a commander who is a person for a while, then cut it', () => {
  const { m, p, relay } = tapped();
  m.wiretap.plant(p[0]);
  at(m, p[0], relay.x + 200, relay.z);
  at(m, p[1], relay.x + STRUCTURES.beacon.radius + 1.5, relay.z);
  secs(m, WIRETAP.notice.seconds + 0.2);
  const tap = m.wiretap.on(relay.id), q = m.addBot(1);
  assert.ok(tap.known && !tap.leave);
  m.spawn(q);
  at(m, q, relay.x + 30, relay.z);
  Object.assign(q.bot, { trip: null, guard: null, cmd: null, equipAt: 0, hunt: null, threats: 0, errand: null });
  thinkErrand(q.bot);
  assert.notEqual(q.bot.errand?.k, 'cut');
  tap.foundAt = m.time - BOT_TAP.wait - 1;
  thinkErrand(q.bot);
  assert.equal(q.bot.errand?.k, 'cut');
});

test('on a wiretap a feint and an assault sound the same', () => {
  const { m, p, got } = tapped();
  m.wiretap.plant(p[0]);
  for (let i = 0; i < 3; i++) m.feint.record(1, run(m, 1, 40, i * 5));
  got.c[0].length = 0;
  m.feint.call(1);
  secs(m, WIRETAP.delay + 0.5);
  m.assault.call(1, m.assault.anchors(1)[0].id);
  secs(m, WIRETAP.delay + 0.5);
  const l = got.c[0].filter((x) => x.t === 'tap' && x.k === 'line' && x.l.k === 'muster').map((x) => Object.keys(x.l).sort().join());
  assert.equal(l.length, 2);
  assert.equal(l[0], l[1]);
  assert.ok(MUSTER.cost > FEINT.cost);
});

// ---------------------------------------------------------------- §17.29

test('a worn stronghold asks its commander; what is given up is gone, and the shield holds', () => {
  const { m, cmd, got } = setup();
  const hold = m.teams[0].stronghold, guns = [put(m, 0, 'sentry', 30), put(m, 0, 'sentry', 34, 9)];
  secs(m, 1);
  assert.equal(m.laststand.open(0), null);
  hold.hp = hold.maxHp * 0.6;
  secs(m, 0.1);
  assert.ok(m.laststand.open(0));
  assert.ok(got.c[0].some((x) => x.t === 'stand' && x.k === 'ask') && !got.c[1].some((x) => x.k === 'ask'), 'only the owner is asked');
  assert.ok(m.laststand.shielded(0) && got.c[1].some((x) => x.t === 'stand' && x.k === 'up'), 'the shield is up at once and everybody sees it');
  m.message(cmd[1], { t: 'stand', id: 'guns' });
  m.message(cmd[0], { t: 'stand', id: 'elite' }); // no top unit yet
  assert.deepEqual(texts(got.c[0], 'err'), [STAND_TEXT.locked.elite]);
  m.message(cmd[0], { t: 'stand', id: 'guns' });
  assert.ok(m.laststand.given(0).has('guns') && m.laststand.shielded(0));
  assert.ok(got.c[1].some((x) => x.t === 'stand' && x.k === 'raise' && x.id === 'guns'), 'the enemy hears what it cost');
  assert.ok(m.assault.readyAt(1) <= m.time, 'and may assault again at once');
  assert.equal(m.reduce('turretActive', true, guns[0]), false);
  const hp = hold.hp;
  m.damageStructure(hold, 100, null);
  assert.ok(Math.abs(hp - hold.hp - 100 * LAST_STAND.shield.taken) < 1e-6);
  secs(m, LAST_STAND.shield.seconds + 0.2);
  assert.equal(m.laststand.shielded(0), 0);
  assert.equal(m.laststand.open(0), null, 'the same stage asks once');
});

test('the second stage, a commander who does not answer, and each price', () => {
  const { m, p } = setup();
  const hold = m.teams[0].stronghold;
  put(m, 0, 'armory', 34, 12); put(m, 0, 'nanolab', 34, -14);
  m.production.grant(0, 'hold2'); m.production.grant(0, 'hold3');
  assert.ok(unitUnlocked(TOP_TIER, m.teams[0].tech));
  const wait = m.reduce('respawnDelay', 5, p[0]);
  hold.hp = hold.maxHp * 0.6;
  secs(m, LAST_STAND.decide + 0.3);
  assert.equal(m.laststand.given(0).size, 1, 'the match chose');
  secs(m, LAST_STAND.shield.seconds);
  hold.hp = hold.maxHp * 0.3;
  secs(m, LAST_STAND.decide + 0.3);
  assert.deepEqual([...m.laststand.given(0)].sort(), ['elite', 'reserves'], 'there are no turrets to give up');
  assert.ok(m.teams[0].tech.has(NO_ELITE) && !unitUnlocked(TOP_TIER, m.teams[0].tech) && unitUnlocked(TOP_TIER - 1, m.teams[0].tech));
  assert.equal(m.reduce('respawnDelay', 5, p[0]), wait + LAST_STAND.respawnAdd);
  assert.equal(m.reduce('respawnDelay', 5, p[1]), wait, 'the enemy pays nothing');
  assert.equal(LAST_STAND.stages.length, 2);
  assert.ok(STAND_IDS.length > LAST_STAND.stages.length, 'there is always a choice');
});

test('no blow carries past a stage while there is something left to give', () => {
  const { m } = setup();
  const hold = m.teams[0].stronghold, [a, b] = LAST_STAND.stages;
  m.damageStructure(hold, 1e6, null);
  assert.ok(Math.abs(hold.hp - hold.maxHp * a) < 1e-6);
  hold.hp += 5; // self-repair gets in before the next tick: the choice opens all the same
  secs(m, LAST_STAND.shield.seconds + 1);
  assert.equal(m.laststand.given(0).size, 1);
  m.damageStructure(hold, 1e6, null);
  // Without turrets or a top unit the reserves were all it had: this time the blow lands.
  assert.ok(hold.hp <= 0 && m.over?.winner === 1);
  const k = setup();
  for (const [t, d, s] of [['armory', 34, 12], ['nanolab', 34, -14]]) put(k.m, 0, t, d, s);
  k.m.production.grant(0, 'hold2'); k.m.production.grant(0, 'hold3');
  const h = k.m.teams[0].stronghold;
  k.m.damageStructure(h, 1e6, null); secs(k.m, LAST_STAND.shield.seconds + 1);
  k.m.damageStructure(h, 1e6, null);
  assert.ok(Math.abs(h.hp - h.maxHp * b) < 1e-6);
  secs(k.m, LAST_STAND.shield.seconds + 1);
  k.m.damageStructure(h, 1e6, null);
  assert.equal(k.m.over?.winner, 1, 'after the second stage it falls');
});

// ---------------------------------------------------------------- §7.4 the Breach, §17.30 the brood's scent

const vey = (m, team) => { const s = m.teams[team].stronghold, b = s.hp; m.damageStructure(s, 100, null, 'vey'); return b - s.hp; };
/** A raid at once; returns { r, list } with the creatures it spawned. */
function raidNow(m, threat = 6) {
  const list = [];
  m.aliens.spawn = (type, x, z, o) => { const a = { id: `f${list.length}`, type, alive: true, ...o }; list.push(a); return a; };
  m.threat = threat;
  return { r: m.escalation.raid(), list };
}

test('the Vey neither harm nor march at a stronghold before the Breach; after it they do, harder and harder', () => {
  const { m, p } = setup({ settings: { bulwark: false }, systems: SYSTEMS.filter((s) => s.name !== 'laststand') });
  assert.equal(m.escalation.breachAt, 1800);
  assert.equal(vey(m, 1), 0);
  const gun = put(m, 1, 'sentry', 60), hp = gun.hp;
  m.damageStructure(gun, 50, null, 'vey');
  assert.ok(gun.hp < hp, 'other buildings are fair game');
  const s = m.teams[1].stronghold, b = s.hp;
  m.damageStructure(s, 100, p[0]);
  assert.ok(s.hp < b, 'soldiers may at any time');
  m.time = 1801; m.tick(0.05);
  assert.ok(m.escalation.breached);
  const first = vey(m, 1);
  assert.ok(first > 0);
  m.time += ESCALATION.breach.stepSeconds; m.tick(0.05);
  assert.ok(vey(m, 1) > first);
  const { r } = raidNow(m), home = m.teams[r.team].stronghold;
  assert.ok(flat(r.goal, home) < 1, 'raids go for the stronghold itself');
});

test('after the Breach the side with fewer Control Fields is raided', () => {
  const { m } = setup();
  m.time = 1801; m.tick(0.05);
  m.fields = { owned: (t) => (t === 0 ? 3 : 1) };
  m.aliens.spawn = () => null;
  assert.deepEqual([m.escalation.raid().team, m.escalation.raid().team, m.escalation.raid().team], [1, 1, 0], 'and now and then the other');
});

test('from the Hive Surge on the fallen are gone for longer and longer', () => {
  const { m, p } = setup();
  const wait = () => m.reduce('respawnDelay', 8, p[0]);
  const before = wait();
  m.time = 1080; m.tick(0.05);
  const at = wait();
  m.time = 1500; m.tick(0.05);
  assert.ok(before < at && at < wait());
  m.time = 9000; m.tick(0.05);
  assert.ok(wait() <= before + ESCALATION.fallen.max + 1e-6);
});

test('a gland smeared on an enemy building draws the next raid there, bigger, and it spares the side that laid it', () => {
  const { m, p, got } = setup();
  const gun = put(m, 1, 'sentry', 60), plain = raidNow(m).list.length;
  at(m, p[0], 0, 0); at(m, p[1], 0, 300);
  assert.ok(m.scent.take(p[0]), 'nothing there');
  m.scent.add(p[0].pos.x + 1, p[0].pos.z);
  assert.equal(m.scent.take(p[0]), null);
  assert.ok(m.scent.smear(p[0]), 'only at an enemy building');
  at(m, p[0], gun.x + STRUCTURES.sentry.radius + 1, gun.z);
  assert.equal(m.scent.smear(p[0]), null);
  assert.equal(m.scent.carrying(p[0]), null);
  secs(m, 1);
  const last = (g) => g.filter((x) => x.t === 'scent' && x.k === 'st').at(-1);
  assert.equal(last(got.s[0]).m.length, 1);
  assert.equal(last(got.s[1]).m.length, 0, 'they do not know');
  const { r, list } = raidNow(m);
  assert.ok(r.scent && r.team === 1 && list.length > plain);
  assert.ok(list.every((a) => a.spare === 0 && flat(a.march, gun) < 1));
  assert.equal(m.scent.marks().length, 0, 'used up');
});

test('the owners smell the scent when they come near, or when the raid is announced, and can scrub it off', () => {
  const { m, p, got } = setup();
  const gun = put(m, 1, 'sentry', 60), lay = () => { m.scent.add(p[0].pos.x, p[0].pos.z); assert.equal(m.scent.take(p[0]), null); assert.equal(m.scent.smear(p[0]), null); };
  at(m, p[0], gun.x + STRUCTURES.sentry.radius + 1, gun.z); at(m, p[1], 0, 300);
  lay();
  assert.ok(m.scent.scrub(p[1]), 'too far');
  p[0].pos.x += 200; at(m, p[1], gun.x - STRUCTURES.sentry.radius - 1, gun.z);
  secs(m, 0.2);
  assert.ok(m.scent.marks()[0].known);
  assert.equal(m.scent.scrub(p[1]), null);
  assert.equal(m.scent.marks().length, 0);
  at(m, p[1], 0, 300); at(m, p[0], gun.x + STRUCTURES.sentry.radius + 1, gun.z);
  lay();
  m.time = 720; m.tick(0.05); m.time = m.escalation.raidAt - 29; got.s[1].length = 0; m.tick(0.05);
  assert.ok(m.scent.marks()[0].known);
  const word = got.s[1].find((x) => x.t === 'scent' && x.k === 'raid');
  assert.deepEqual(word.to, [0, 1]);
});

test('scents of both sides split the raid', () => {
  const { m, p } = setup();
  for (const t of [0, 1]) { const s = put(m, 1 - t, 'sentry', 60); at(m, p[t], s.x + STRUCTURES.sentry.radius + 1, s.z); m.scent.add(p[t].pos.x, p[t].pos.z); m.scent.take(p[t]); assert.equal(m.scent.smear(p[t]), null); }
  const { list } = raidNow(m);
  assert.ok(list.some((a) => a.spare === 0) && list.some((a) => a.spare === 1));
});

test('the last creature of a raid and a late Broodmother leave a gland; a fallen carrier drops it', () => {
  const { m, p } = setup();
  const a = [1, 2].map((i) => ({ id: `r${i}`, type: 'skitter', alive: true, pos: { x: i, z: 5 } }));
  m.scent.pack(a, null);
  a[0].alive = false; m.hook('onAlienKilled', a[0], p[0], 0);
  assert.equal(m.scent.glands().length, 0);
  a[1].alive = false; m.hook('onAlienKilled', a[1], p[0], 0);
  assert.equal(m.scent.glands().length, 1);
  const mother = { id: 'b', type: 'broodmother', nest: 'n1', alive: false, pos: { x: 40, z: 5 } };
  m.threat = 1; m.hook('onAlienKilled', mother, p[0], 0);
  assert.equal(m.scent.glands().length, 1, 'too early');
  m.threat = 4; m.hook('onAlienKilled', mother, p[0], 0);
  assert.equal(m.scent.glands().length, 2);
  at(m, p[0], 40, 5); assert.equal(m.scent.take(p[0]), null);
  at(m, p[0], 60, 5); m.hook('onKill', p[0], null);
  assert.ok(m.scent.glands().some((g) => !g.held && Math.abs(g.x - 60) < 0.2));
});

test('a real raid that follows a scent walks past the side that laid it, until it is shot', () => {
  const m = new Match({ seed: 5, soldiers: 0, settings: { lanes: false, outposts: false, starfall: false, fields: false } });
  const p = [0, 1].map((team) => { const h = m.addClient(() => {}); m.message(h, { t: 'join', name: `S${team}`, team, role: 'soldier' }); m.spawn(h.player); return h.player; });
  at(m, p[0], 0, 60); at(m, p[1], 0, 300);
  const mk = (x) => m.aliens.spawn('skitter', x, 60, { threat: 1, spare: 0, march: { x: 0, z: 200 } });
  const a = mk(9);
  for (let i = 0; i < 20; i++) { at(m, p[0], 0, 60); m.tick(0.05); }
  assert.notEqual(a.ai.tp, p[0]);
  a.damage(1, p[0], 'carbine');
  assert.equal(a.spare, null);
  assert.equal(a.ai.tp, p[0]);
});

test('late in the match an AI team with two more soldiers standing goes straight in; earlier it does not', () => {
  const m = new Match({ seed: 5, soldiers: 4, settings: { fields: false } });
  const dead = [...m.players.values()].filter((p) => p.team === 1 && p.role === 'soldier').slice(0, 2);
  const fell = () => { for (const p of dead) { p.alive = false; p.respawnAt = m.time + 60; } };
  secs(m, 1);
  const ai = m.teams[0].ai;
  ai.endAssault(); ai.assaultAt = m.time; m.time = 500; ai.assaultAt = 499;
  fell(); ai.giveOrders();
  assert.equal(ai.assault ?? null, null);
  m.time = 1081; m.tick(0.05); ai.endAssault(); ai.assaultAt = m.time; ai.alarmUntil = -1;
  fell(); ai.giveOrders();
  assert.ok(ai.assault);
  assert.equal(ai.wave.phase, 'push');
});
