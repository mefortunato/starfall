// Vision and the fog of war, and the Scout Beacon (B.1, DESIGN §17.13): the maths, the per-team filter of snapshots, events
// and welcomes, known structures and aliens, deferred events, the beacon item (buy, plant, channel, limits, detection,
// destroy, expiry), the commander filter, leaving, the disabled flag and the bots' default placement.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { VISION, SCOUT, SCOUT_ID } from '../shared/game/vision-data.js';
import {
  structureRadius, sourcesOf, pointVisible, beaconSeen, placementError, affordable, botBuys, botOnApproach,
} from '../shared/game/vision.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };
const snaps = (got) => got.filter((g) => g.t === 'snap');
const lastSnap = (got) => snaps(got).at(-1);
const has = (snap, id) => snap.ps.some((r) => r[0] === id);

/** Two people, one per team, spawned (no bots); A and B are far from each other and from both strongholds. */
function duel(settings = {}) {
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ seed: 5, soldiers: 0, settings: { opening: false, ...settings } });
  const got = [[], []], c = [];
  for (const team of [0, 1]) {
    c[team] = m.addClient((msg) => got[team].push(msg));
    m.message(c[team], { t: 'join', deploy: true, name: `T${team}`, team, role: 'soldier', loadout: { primary: 'carbine', mender: false, grenades: false } });
  }
  run(m, MATCH.firstSpawnTime + 0.5);
  const p = c.map((x) => x.player);
  assert.ok(p[0].alive && p[1].alive);
  const b = m.map.bases[0], L = Math.hypot(b.x, b.z);
  const u = { x: -b.z / L, z: b.x / L }; // across the map, square to the line between the bases
  const spot = (k) => ({ x: u.x * k, z: u.z * k });
  const put = (q, { x, z }) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z); };
  put(p[0], spot(150));
  put(p[1], spot(-150));
  return { m, c, p, got, spot, put };
}

// ---------------------------------------------------------------- pure maths

test('the maths: radii, sources, points, placement, detection, buying', () => {
  assert.equal(structureRadius('stronghold'), VISION.radius.stronghold);
  assert.equal(structureRadius('beacon'), VISION.radius.relay);
  assert.equal(structureRadius('cannon'), Math.max(VISION.radius.structure, STRUCTURES.cannon.turret.range + VISION.radius.turretMargin));
  assert.equal(structureRadius('armory'), VISION.radius.structure);
  assert.ok(VISION.radius.stronghold > STRUCTURES.stronghold.territory, 'the base is never blind');

  const src = sourcesOf({ soldiers: [{ pos: { x: 0, z: 0 } }], structures: [{ x: 500, z: 0, type: 'stronghold' }], beacons: [{ pos: { x: 0, z: 300 } }], pets: [{ pos: { x: -300, z: 0 } }] });
  assert.equal(src.length, 4);
  assert.ok(pointVisible(src, VISION.radius.soldier - 1, 0));
  assert.ok(!pointVisible(src, VISION.radius.soldier + 1, 0));
  assert.ok(pointVisible(src, VISION.radius.soldier + 1, 0, 2), 'a pad widens it');
  assert.ok(pointVisible(src, 0, 300 + SCOUT.reveal - 1));
  assert.ok(pointVisible(src, -300 + VISION.radius.pet - 1, 0));
  assert.ok(!pointVisible([], 0, 0));

  const ok = { x: 0, z: 0, y: 5, sea: -4, radius: 520, blocked: false };
  assert.equal(placementError(ok), null);
  assert.equal(placementError({ ...ok, y: -10 }), 'water');
  assert.equal(placementError({ ...ok, x: 500 }), 'edge');
  assert.equal(placementError({ ...ok, blocked: true }), 'blocked');
  assert.equal(placementError({ ...ok, teamCount: SCOUT.perTeam }), 'team');
  assert.equal(placementError({ ...ok, own: [{ x: SCOUT.spacing - 1, z: 0 }] }), 'spacing');
  assert.equal(placementError({ ...ok, own: [{ x: SCOUT.spacing + 1, z: 0 }] }), null);

  const b = { pos: { x: 0, y: 0, z: 0 } };
  const clear = () => true, wall = () => false;
  assert.ok(beaconSeen(b, [{ pos: { x: SCOUT.detect.near - 1, y: 0, z: 0 } }], [], wall), 'up close: always');
  assert.ok(beaconSeen(b, [{ pos: { x: SCOUT.detect.sight - 1, y: 0, z: 0 } }], [], clear), 'in plain sight');
  assert.ok(!beaconSeen(b, [{ pos: { x: SCOUT.detect.sight - 1, y: 0, z: 0 } }], [], wall), 'hidden behind something');
  assert.ok(!beaconSeen(b, [{ pos: { x: SCOUT.detect.sight + 1, y: 0, z: 0 } }], [], clear), 'too far');
  assert.ok(beaconSeen(b, [], [{ x: 30, y: 0, z: 0, range: 40, muzzle: 3 }], clear), 'a turret in range');
  assert.ok(!beaconSeen(b, [], [{ x: 50, y: 0, z: 0, range: 40, muzzle: 3 }], clear));

  assert.equal(affordable(SCOUT.cost * 1.5, 2), 1);
  assert.equal(affordable(0, 2), 0);
  assert.equal(botBuys(SCOUT.bot.reserve + SCOUT.cost), SCOUT.bot.buy);
  assert.equal(botBuys(SCOUT.bot.reserve), 0);
  assert.ok(botOnApproach(SCOUT.bot.min + 1, 100, 330));
  assert.ok(!botOnApproach(SCOUT.bot.min - 1, 100, 330));
  assert.ok(!botOnApproach(SCOUT.bot.min + 1, 400, 330), 'behind the base is not the approach');
});

// ---------------------------------------------------------------- the filter

test('snapshots leave out enemy soldiers the team does not see; walking close shows them', () => {
  const { m, p, got, put, spot } = duel();
  run(m, 0.3);
  assert.ok(!has(lastSnap(got[0]), p[1].id), 'enemy far away: not in my snapshot');
  assert.ok(has(lastSnap(got[0]), p[0].id), 'myself: always');
  assert.ok(m.vision.stats.rowsCut > 0);
  put(p[1], spot(150 - VISION.radius.soldier + 5));
  run(m, 0.1);
  assert.ok(has(lastSnap(got[0]), p[1].id), 'within my vision');
  assert.ok(has(lastSnap(got[1]), p[0].id), 'and I am in theirs');
});

test('a fight reveals the attacker for a few seconds, wherever it is', () => {
  const { m, p, got } = duel();
  run(m, 0.3);
  assert.ok(!m.vision.canSee(0, p[1]));
  m.damagePlayer(p[0], 1, p[1], 'rail');
  assert.ok(m.vision.canSee(0, p[1]), 'the sniper is shown');
  assert.ok(m.vision.canSee(1, p[0]), 'and its victim to the sniper');
  run(m, 0.1);
  assert.ok(has(lastSnap(got[0]), p[1].id));
  run(m, VISION.revealOnAttack + 0.5);
  assert.ok(!m.vision.canSee(0, p[1]), 'hidden again');
});

test('events about unseen places are dropped or trimmed; global ones pass', () => {
  const { m, p, got } = duel();
  run(m, 0.3);
  got[0].length = 0;
  const far = p[1].pos;
  m.broadcast({ t: 'shot', a: `p${p[1].id}`, v: `p${p[1].id}`, w: 'carbine', r: 1 });
  m.broadcast({ t: 'boom', kind: 'grenade', pos: [far.x, far.y, far.z] });
  m.broadcast({ t: 'power', kind: 'strike', team: 1, x: far.x, y: 0, z: far.z, delay: 1 });
  m.broadcast({ t: 'spawn', id: p[1].id, pos: [far.x, far.y, far.z], yaw: 0, items: [], hp: 100, credits: 0 });
  m.broadcast({ t: 'note', m: 'global' });
  m.sendTeam(1);
  assert.ok(!got[0].some((g) => ['shot', 'boom', 'power', 'spawn'].includes(g.t)), JSON.stringify(got[0].map((g) => g.t)));
  assert.ok(got[0].some((g) => g.t === 'note'));
  m.setOrder(1, { kind: 'attack', x: 10, z: 20 });
  const tm = got[0].filter((g) => g.t === 'team' && g.team === 1).at(-1);
  assert.equal(tm.order, null, 'the enemy order is not told');
  assert.ok(got[1].filter((g) => g.t === 'team' && g.team === 1).at(-1).order, 'own order is');
  // A death out of sight: told (scores are global) without the weapon.
  m.kill(p[1], null, 'rail');
  const die = got[0].find((g) => g.t === 'die');
  assert.equal(die.hid, 1);
  assert.equal(die.w, null);
  assert.equal(got[1].find((g) => g.t === 'die').w, 'rail');
});

test('enemy structures: unknown until seen (sadd then), removal told when the spot is seen again', () => {
  const { m, p, got, put } = duel();
  const s = m.addStructure(1, 'armory', p[1].pos.x + 20, p[1].pos.z, 0, 1);
  assert.ok(!got[0].some((g) => g.t === 'sadd' && g.s.id === s.id), 'built out of sight');
  assert.ok(got[1].some((g) => g.t === 'sadd' && g.s.id === s.id));
  run(m, 0.3);
  assert.ok(!snaps(got[0]).some((sn) => sn.st.some((r) => r[0] === s.id)));
  put(p[0], { x: s.x + 30, z: s.z });
  run(m, 0.3);
  assert.ok(got[0].some((g) => g.t === 'sadd' && g.s.id === s.id), 'seen: added');
  put(p[0], { x: 0, z: 0 });
  run(m, 0.3);
  got[0].length = 0;
  m.destroyStructure(s, null);
  assert.ok(!got[0].some((g) => g.t === 'sdel'), 'destroyed out of sight: still a ghost');
  put(p[0], { x: s.x + 30, z: s.z });
  run(m, 0.3);
  const del = got[0].find((g) => g.t === 'sdel' && g.id === s.id);
  assert.ok(del && del.boom === false, 'the ghost goes once the spot is seen');
  // Own structures always pass; the enemy stronghold is a location like the others (U.4): known once seen.
  const own = m.addStructure(0, 'armory', 0, 0, 0, 1);
  assert.ok(got[0].some((g) => g.t === 'sadd' && g.s.id === own.id));
  const strong = m.teams[1].stronghold;
  assert.ok(!m.welcome(p[0]).structures.some((e) => e.id === strong.id), 'U.4: the enemy stronghold is not known at the start');
  put(p[0], { x: strong.x + 60, z: strong.z });
  run(m, 0.3);
  assert.ok(got[0].some((g) => g.t === 'sadd' && g.s.id === strong.id), 'seen: the stronghold is added');
  assert.ok(m.welcome(p[0]).structures.some((e) => e.id === strong.id), 'and stays known');
});

test('aliens: added when first seen, out of snapshots unseen; camp and nest news waits for sight', () => {
  const { m, p, got, put } = duel();
  run(m, 0.3);
  const far = m.aliens.list().find((a) => !m.vision.canSee(0, a) && Math.hypot(a.pos.x - p[0].pos.x, a.pos.z - p[0].pos.z) < 240);
  assert.ok(far, 'an alien out of sight');
  const sn = lastSnap(got[0]);
  assert.ok(!(sn.sys?.aliens?.a ?? []).some((r) => `a${r[0]}` === far.id));
  put(p[0], { x: far.pos.x + 30, z: far.pos.z });
  run(m, 0.3);
  assert.ok(got[0].some((g) => g.t === 'alienadd' && g.id === far.id), 'first sight: alienadd');
  assert.ok((lastSnap(got[0]).sys?.aliens?.a ?? []).some((r) => `a${r[0]}` === far.id));
  // A camp's news out of sight is deferred and told once the camp is seen.
  const camp = m.camps.list().find((cp) => !m.vision.visibleTo(1, cp.x, cp.z, 10));
  put(p[1], { x: camp.x + 10, z: camp.z }); // discover it (U.4: an undiscovered camp is never told), then leave
  run(m, 0.3);
  assert.ok(m.vision.knows(1, 'camp', camp.id));
  put(p[1], { x: -camp.x, z: -camp.z });
  run(m, 0.3);
  got[1].length = 0;
  m.broadcast({ t: 'camp', id: camp.id, n: 3, a: 1, b: 0, r: null });
  assert.ok(!got[1].some((g) => g.t === 'camp'));
  put(p[1], { x: camp.x + 10, z: camp.z });
  run(m, 0.3);
  assert.ok(got[1].some((g) => g.t === 'camp' && g.id === camp.id && g.a === 1));
});

test('the commander sees only what the team sees (no sources of its own)', () => {
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ settings: { opening: false }, seed: 5, soldiers: 0 });
  const gotC = [], gotE = [];
  const cc = m.addClient((msg) => gotC.push(msg));
  m.message(cc, { t: 'join', name: 'Boss', team: 0, role: 'commander' });
  const ce = m.addClient((msg) => gotE.push(msg));
  m.message(ce, { t: 'join', deploy: true, name: 'E', team: 1, role: 'soldier' });
  run(m, MATCH.firstSpawnTime + 0.5);
  const e = ce.player;
  e.pos.x = 0; e.pos.z = 0; e.pos.y = m.terrain.heightAt(0, 0);
  run(m, 0.2);
  assert.equal(cc.player.role, 'commander');
  assert.ok(!has(lastSnap(gotC), e.id), 'an empty map centre');
  // Plant a beacon of team 0 there (a fake team-0 soldier carrying one).
  const s = m.addPlayer({ name: 'S', race: 'terran', team: 0, bot: null, role: 'soldier' });
  m.spawn(s);
  s.pos.x = 20; s.pos.z = 0; s.pos.y = m.terrain.heightAt(20, 0);
  s.credits = 500;
  m.vision.buy(s, 1);
  const b = m.vision.plant(s, 20, 0);
  assert.equal(typeof b, 'object');
  m.kill(s, null, null, true);
  run(m, 0.2);
  assert.ok(has(lastSnap(gotC), e.id), 'the beacon shows the centre to the commander');
});

test('welcome: fog data, hidden enemies, filtered aliens; the disabled flag sends everything', () => {
  const { m, p } = duel();
  run(m, 0.3);
  const w = m.welcome(p[0]);
  const v = w.sys.vision;
  assert.equal(v.on, true);
  assert.equal(v.r.soldier, VISION.radius.soldier);
  assert.equal(v.r.beacon, SCOUT.reveal);
  assert.equal(v.r.structure.stronghold, VISION.radius.stronghold);
  assert.deepEqual(v.state, { want: false, n: 0 });
  assert.deepEqual(v.beacons, []);
  const enemy = w.players.find((e) => e.id === p[1].id);
  assert.equal(enemy.pos, null);
  assert.equal(enemy.hid, 1);
  assert.ok(w.players.find((e) => e.id === p[0].id).pos);
  const seen = new Set(m.aliens.list().filter((a) => m.vision.canSee(0, a)).map((a) => a.id));
  assert.ok((w.sys.aliens?.aliens ?? []).every((r) => seen.has(r[0])));

  const off = duel({ vision: false });
  run(off.m, 0.3);
  assert.equal(off.m.vision.on, false);
  assert.ok(has(lastSnap(off.got[0]), off.p[1].id), 'fog off: everyone everywhere');
  assert.equal(off.m.welcome(off.p[0]).sys.vision.on, false);
  assert.ok(off.m.vision.canSee(0, off.p[1]));
  const sandbox = new Match({ seed: 5, soldiers: 0, settings: { sandbox: true } });
  assert.equal(sandbox.vision.on, VISION.sandbox);
});

// ---------------------------------------------------------------- the Scout Beacon

/** Team 0's person carrying `n` beacons, standing at spot(150) (open ground), credits topped up. */
function armed(n = 2) {
  const t = duel();
  const { m, p } = t;
  p[0].credits = 1000;
  assert.equal(m.vision.buy(p[0], n), n);
  // Find dry, open ground near the start spot.
  for (let k = 150; k > 0; k -= 7) {
    const s = t.spot(k);
    if (!m.vision.plantError(p[0], s.x, s.z)) { t.put(p[0], s); break; }
  }
  assert.equal(m.vision.plantError(p[0], p[0].pos.x, p[0].pos.z), null, 'a spot to plant on');
  return t;
}

test('buying: at the services at once (carry cap, credits), or at spawn when wanted; lost on death', () => {
  const { m, p, c, got } = duel();
  const home = m.teams[0].stronghold;
  p[0].pos.x = home.x + STRUCTURES.stronghold.radius + 3; p[0].pos.z = home.z;
  p[0].credits = SCOUT.cost * 5;
  m.message(c[0], { t: 'scout', op: 'want', on: true });
  assert.equal(m.vision.n(p[0]), SCOUT.carry);
  assert.equal(p[0].credits, SCOUT.cost * (5 - SCOUT.carry));
  assert.deepEqual(got[0].filter((g) => g.t === 'scout').at(-1), { t: 'scout', k: 'state', want: true, n: SCOUT.carry });
  m.kill(p[0], null, null);
  assert.equal(m.vision.n(p[0]), 0, 'carried charges die with you');
  p[0].credits = SCOUT.cost;
  run(m, MATCH.respawnTime + 0.5);
  m.message(c[0], { t: 'deploy' });
  run(m, 0.2);
  assert.ok(p[0].alive);
  assert.equal(m.vision.n(p[0]), 1, 'bought at spawn with what the credits cover');
  // Away from the services: refused.
  const r = duel();
  r.p[0].credits = 1000;
  r.m.message(r.c[0], { t: 'scout', op: 'want', on: true });
  assert.equal(r.m.vision.n(r.p[0]), 0);
  assert.ok(r.got[0].some((g) => g.t === 'err' && g.id === SCOUT_ID));
});

test('planting: the action channels, then the beacon stands and tells only its team', () => {
  const { m, p, got } = armed(2);
  got[1].length = 0;
  assert.ok(m.actions.available(p[0]).includes(SCOUT_ID), 'on the hotbar while carried');
  assert.equal(m.actions.use(p[0], SCOUT_ID), null);
  assert.ok(got[0].some((g) => g.t === 'cast' && g.id === SCOUT_ID && g.until));
  run(m, SCOUT.channel + 0.1);
  const rows = m.vision.beacons(0);
  assert.equal(rows.length, 1);
  assert.equal(m.vision.n(p[0]), 1);
  const add = got[0].find((g) => g.t === 'vis' && g.k === 'add');
  assert.equal(add.b[0].id, rows[0].id);
  assert.ok(!got[1].some((g) => g.t === 'vis' || (g.t === 'act' && g.id === SCOUT_ID)), 'the enemy hears nothing');
  // Damage breaks the channel and keeps the charge.
  p[0].pos.x += SCOUT.spacing + 2;
  p[0].pos.y = m.terrain.heightAt(p[0].pos.x, p[0].pos.z);
  if (!m.vision.plantError(p[0], p[0].pos.x, p[0].pos.z)) {
    m.actions.use(p[0], SCOUT_ID);
    m.damagePlayer(p[0], 50, null, 'pistol');
    run(m, SCOUT.channel + 0.1);
    assert.equal(m.vision.beacons(0).length, 1);
    assert.equal(m.vision.n(p[0]), 1, 'charge kept');
  }
  // The beacon gives vision: the far enemy walks into its radius.
  const b = m.vision.beaconById(rows[0].id);
  p[0].pos.x = b.pos.x - 200; // the planter leaves
  p[1].pos.x = b.pos.x + SCOUT.reveal - 5; p[1].pos.z = b.pos.z;
  run(m, 0.1);
  assert.ok(has(lastSnap(got[0]), p[1].id), 'seen through the beacon');
});

test('detection: the enemy finds it only up close or in plain sight, can then target and destroy it', () => {
  const { m, p, got, put } = armed(1);
  const b = m.vision.plant(p[0], p[0].pos.x, p[0].pos.z);
  assert.equal(typeof b, 'object');
  assert.equal(b.targetable, false, 'not a target while unfound');
  put(p[0], { x: 0, z: 0 });
  put(p[1], { x: b.pos.x + SCOUT.detect.near - 2, z: b.pos.z });
  run(m, VISION.refresh + 0.1);
  assert.ok(m.vision.detected(1).includes(b), 'found up close');
  assert.equal(b.targetable, true);
  assert.ok(got[1].some((g) => g.t === 'vis' && g.k === 'add' && g.b[0].id === b.id));
  assert.equal(m.combat.setTarget(p[1], b.id), null, 'the enemy can aim at it');
  const credits = p[1].credits;
  m.damageEntity(b, SCOUT.hp / 2, p[1], 'carbine');
  assert.ok(got[0].some((g) => g.t === 'vis' && g.k === 'hp' && g.id === b.id));
  m.damageEntity(b, SCOUT.hp, p[1], 'carbine');
  assert.equal(m.vision.beacons(0).length, 0);
  assert.ok(got[0].some((g) => g.t === 'vis' && g.k === 'del' && g.why === 'destroyed' && g.by === p[1].id));
  assert.ok(got[1].some((g) => g.t === 'vis' && g.k === 'del' && g.id === b.id));
  assert.equal(p[1].credits, credits + SCOUT.killCredits);
  assert.equal(m.vision.stats.destroyed, 1);
  // Own team's damage does nothing.
  const t2 = armed(1);
  const b2 = t2.m.vision.plant(t2.p[0], t2.p[0].pos.x, t2.p[0].pos.z);
  t2.m.damageEntity(b2, 999, t2.p[0], 'carbine');
  assert.equal(t2.m.vision.beacons(0).length, 1);
  // Walking away: lost after the hold.
  t2.put(t2.p[1], { x: b2.pos.x + 5, z: b2.pos.z });
  run(t2.m, VISION.refresh + 0.1);
  assert.ok(t2.m.vision.detected(1).includes(b2));
  t2.put(t2.p[1], { x: b2.pos.x + 200, z: b2.pos.z });
  run(t2.m, SCOUT.detect.hold + VISION.refresh * 2 + 0.1);
  assert.ok(!t2.m.vision.detected(1).includes(b2));
  assert.ok(t2.got[1].some((g) => g.t === 'vis' && g.k === 'del' && g.why === 'lost'));
});

test('limits: per soldier the oldest is replaced, per team refused, spacing; expiry; placement checks', () => {
  const { m, p, got } = armed(2);
  const x0 = p[0].pos.x, z0 = p[0].pos.z;
  const spots = [];
  for (let k = 0; k < 40 && spots.length < SCOUT.perSoldier + 1; k++) {
    const x = x0 + (k % 7) * (SCOUT.spacing + 1) - 60, z = z0 + Math.floor(k / 7) * (SCOUT.spacing + 1) - 40;
    p[0].credits = 1000; m.vision.buy(p[0], 1);
    const e = m.vision.plantError(p[0], x, z);
    if (!e) { spots.push(m.vision.plant(p[0], x, z)); }
  }
  assert.equal(spots.length, SCOUT.perSoldier + 1);
  const ids = m.vision.beacons(0).map((r) => r.id);
  assert.equal(ids.length, SCOUT.perSoldier);
  assert.ok(!ids.includes(spots[0].id), 'the oldest went');
  assert.ok(got[0].some((g) => g.t === 'vis' && g.k === 'del' && g.why === 'replaced'));
  // Spacing.
  m.vision.buy(p[0], 1);
  const near = spots.at(-1).pos;
  assert.match(m.vision.plant(p[0], near.x + 1, near.z), /too close/);
  // Water and the edge.
  assert.match(m.vision.plant(p[0], m.map.radius - 5, 0), /edge/);
  // Expiry.
  run(m, SCOUT.life + 0.5);
  assert.equal(m.vision.beacons(0).length, 0);
  assert.ok(got[0].some((g) => g.t === 'vis' && g.k === 'del' && g.why === 'expired'));
  // The team cap.
  const t = armed(1);
  const fake = [];
  for (let i = 0; i < SCOUT.perTeam; i++) fake.push({ team: 0, pos: { x: 9999 + i * 100, z: 0 } });
  assert.equal(placementError({ x: 0, z: 0, y: 5, sea: -4, radius: 520, blocked: false, own: fake, teamCount: fake.length }), 'team');
  assert.ok(t.m.vision.plantError(t.p[0], t.p[0].pos.x, t.p[0].pos.z) === null);
  // No charge: refused.
  const t3 = duel();
  assert.match(t3.m.vision.plant(t3.p[0], t3.p[0].pos.x, t3.p[0].pos.z), /not carrying/);
  assert.ok(!t3.m.actions.available(t3.p[0]).includes(SCOUT_ID));
});

test('leaving takes the leaver\'s beacons and state with it', () => {
  const { m, c, p, got } = armed(1);
  const b = m.vision.plant(p[0], p[0].pos.x, p[0].pos.z);
  assert.equal(m.vision.beacons(0).length, 1);
  m.removeClient(c[0]);
  assert.equal(m.vision.beacons(0).length, 0);
  assert.ok(!m.entities.has(b.id));
  assert.ok(!got[1].some((g) => g.t === 'vis' && g.id === b.id), 'the enemy never knew of it');
});

test('bots: buy with spare credits, plant one on the approach (B.3 plays it: ai-vision), and see through the fog', () => {
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  // Open ground (lanes: false): the bot is put on the straight line out of its base, which is up the cliffs on a lane map.
  const m = new Match({ settings: { opening: false, lanes: false }, seed: 7, soldiers: 1 });
  run(m, MATCH.firstSpawnTime + 1);
  const bot = [...m.players.values()].find((q) => q.bot && q.team === 0 && q.alive);
  assert.ok(bot);
  bot.credits = SCOUT.bot.reserve + SCOUT.cost * 3;
  m.vision.buy(bot, 1);
  const home = m.teams[0].stronghold, L = Math.hypot(home.x, home.z);
  const d = (SCOUT.bot.min + SCOUT.bot.max) / 2, x = home.x - home.x / L * d, z = home.z - home.z / L * d;
  bot.pos.x = x; bot.pos.z = z; bot.pos.y = m.terrain.heightAt(x, z) + 0.2;
  for (let i = 0; i < 60 * 20 && !m.vision.beacons(0).length; i++) m.tick(0.05);
  assert.ok(m.vision.beacons(0).length > 0, 'a bot planted a beacon');
  assert.ok(m.vision.stats.bot.planted >= 1);
  // Perception: an enemy the team cannot see is never a bot's pick.
  const enemy = [...m.players.values()].find((q) => q.team === 1 && q.alive);
  if (enemy && !m.vision.canSee(0, enemy)) {
    bot.bot.perceive();
    assert.notEqual(bot.bot.tid, `p${enemy.id}`);
  }
});
