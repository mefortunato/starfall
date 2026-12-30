// Lane maps (DESIGN §8.7): the procedural lane network (keeps with two access gates, lanes with a Control Field each,
// pockets, the Confluence hub where the lanes merge), the cliffs that keep everyone to it (terrain, physics, nav, the server's
// check), placement on the lanes, and the AI commander walling its gates.

import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMap, mapTerrain } from '../shared/game/map.js';
import { campSites } from '../shared/game/systems/camps.js';
import { laneShape, onLanes, laneCandidates } from '../shared/game/lanes.js';
import { LANES } from '../shared/game/lanes-data.js';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { moveBody } from '../shared/game/physics.js';
import { getRace } from '../shared/races.js';

const seeds = Array.from({ length: 24 }, (_, i) => i * 7919 + 1);
const maps = new Map();
const mapOf = (seed) => { if (!maps.has(seed)) maps.set(seed, generateMap(seed)); return maps.get(seed); };
const d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const run = (m, s) => { for (let i = 0; i < s * 20 && !m.over; i++) m.tick(0.05); };

/** Distance from p to the polyline pts. */
function toLine(pts, p) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], vx = b.x - a.x, vz = b.z - a.z, l2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / l2));
    best = Math.min(best, Math.hypot(a.x + vx * t - p.x, a.z + vz * t - p.z));
  }
  return best;
}

test('the network is drawn from the seed, the same on both halves, and an open map has none', () => {
  for (const seed of seeds.slice(0, 6)) {
    const a = generateMap(seed), b = generateMap(seed);
    assert.deepEqual(a.lanes, b.lanes, `seed ${seed}`);
    const L = a.lanes;
    assert.equal(L.bowls.length, 2);
    assert.equal(L.paths.length, 4, 'two lanes per team');
    assert.equal(L.gates.length, 4, 'two access gates per keep');
    assert.equal(L.name, LANES.names.hub);
    // The shape is point-symmetric: a cliff on one half is a cliff on the other.
    const shape = laneShape(L, seed);
    for (let i = 0; i < 400; i++) {
      const x = Math.sin(i * 12.9898) * 400, z = Math.cos(i * 78.233) * 400;
      assert.ok(Math.abs(shape.edge(x, z) - shape.edge(-x, -z)) < 1e-6, `seed ${seed}: asymmetric at ${x.toFixed(0)},${z.toFixed(0)}`);
    }
    // Every lane ends in the Confluence.
    for (const p of L.paths) assert.ok(Math.hypot(p.pts.at(-1).x, p.pts.at(-1).z) < 1, `${p.id} ends at the hub`);
  }
  const open = generateMap(7, { lanes: false });
  assert.equal(open.lanes, null);
  const m = new Match({ seed: 7, soldiers: 0, settings: { lanes: false } });
  assert.equal(m.lanes, undefined);
  assert.ok(m.terrain.walkable(300, 300), 'everything is walkable on an open map');
});

test('a keep opens only through its two access gates; the rest of its rim is cliff', () => {
  for (const seed of seeds.slice(0, 10)) {
    const m = mapOf(seed), t = mapTerrain(m);
    for (const b of m.lanes.bowls) {
      const gates = m.lanes.paths.filter((p) => p.team === b.team).map((p) => p.pts.slice(0, 2));
      for (let k = 0; k < 120; k++) {
        const a = (k / 120) * Math.PI * 2, r = b.r + 10;
        const p = { x: b.x + Math.cos(a) * r, z: b.z + Math.sin(a) * r };
        if (!t.walkable(p.x, p.z)) continue;
        const near = Math.min(...gates.map((g) => toLine(g, p)));
        assert.ok(near < LANES.gate.halfWidth + LANES.edge.amp + 6, `seed ${seed} team ${b.team}: an opening ${near.toFixed(0)} m off its gates`);
      }
      // The base is level and walkable out to the cliff foot.
      const h0 = t.heightAt(b.x, b.z);
      for (let k = 0; k < 16; k++) {
        const a = k * Math.PI / 8, r = b.r - LANES.cliff.ramp - LANES.edge.amp - 2;
        const x = b.x + Math.cos(a) * r, z = b.z + Math.sin(a) * r;
        assert.ok(t.walkable(x, z), `seed ${seed}: the keep is open at ${r.toFixed(0)} m`);
      }
      assert.ok(Math.abs(t.heightAt(b.x + 20, b.z) - h0) < 0.05, 'the stronghold stands on level ground');
    }
  }
});

test('five Control Fields: one in each lane and one in the Confluence', () => {
  for (const seed of seeds) {
    const m = mapOf(seed);
    assert.equal(m.fields.length, 5, `seed ${seed}`);
    const centre = m.fields.filter((f) => f.kind === 'centre');
    assert.equal(centre.length, 1);
    assert.ok(Math.hypot(centre[0].x, centre[0].z) < m.lanes.hub.r, 'the centre field is in the hub');
    for (const p of m.lanes.paths) {
      const own = m.fields.filter((f) => f.kind !== 'centre' && toLine(p.pts, f) < 30);
      assert.equal(own.length, 1, `seed ${seed}: ${p.name} has ${own.length} fields`);
    }
  }
});

test('everything is placed on the lanes, keeps its distance, and the map still has outposts and camps', () => {
  const out = [], camps = [];
  for (const seed of seeds) {
    const m = mapOf(seed), t = mapTerrain(m);
    const cs = campSites(m, t);
    out.push(m.outposts.length); camps.push(cs.length);
    const all = [...m.wells.map((q) => ['well', q, 1]), ...m.nests.map((q) => ['nest', q, 6]), ...m.outposts.map((q) => ['outpost', q, 8]),
      ...m.fields.map((q) => ['field', q, 12]), ...cs.map((q) => ['camp', q, 4])];
    for (const [kind, q, margin] of all) assert.ok(t.walkable(q.x, q.z, margin), `seed ${seed}: a ${kind} up the cliffs at ${q.x.toFixed(0)},${q.z.toFixed(0)}`);
    for (const n of m.nests) {
      if (n.kind !== 'lair') for (const b of m.bases) assert.ok(d(n, b) > STRUCTURES.stronghold.territory + 10, `seed ${seed} ${n.id} in a keep`);
      for (const f of m.fields) assert.ok(d(n, f) >= 40, `seed ${seed} ${n.id} on field ${f.id}`);
      for (const q of m.nests) if (q !== n) assert.ok(d(n, q) >= 45, `seed ${seed} ${n.id}/${q.id}`);
    }
    for (const w of m.wells) for (const f of m.fields) assert.ok(d(w, f) >= 40, `seed ${seed}: a well in field ${f.id}`);
    for (const o of m.outposts) for (const f of m.fields) assert.ok(d(o, f) >= 50, `seed ${seed}: outpost ${o.id} on field ${f.id}`);
  }
  const share = (a, n) => a.filter((x) => x >= n).length / a.length;
  assert.ok(share(out, 4) >= 0.8, `outposts per map: ${out}`);
  assert.ok(out.every((n) => n >= 2), `outposts per map: ${out}`);
  assert.ok(share(camps, 6) >= 0.7 && camps.every((n) => n >= 2), `camps per map: ${camps}`);
});

test('the rare maps whose lane points all fail still keep their nests off the Control Fields and apart', () => {
  // Seeds where no lane point passed the nest rules, so a home or flank nest fell back to its layout point, which sat in
  // a lane field's clearing (5 to 37 m from the tower). The last passes now search around the lane points.
  for (const seed of [1227446, 735699, 2767441077, 638012616]) {
    const m = generateMap(seed), t = mapTerrain(m);
    for (const n of m.nests) {
      for (const f of m.fields) assert.ok(d(n, f) >= LANES.place.nests.reserved - 20, `seed ${seed} ${n.id} ${d(n, f).toFixed(0)} m from field ${f.id}`);
      for (const q of m.nests) if (q !== n) assert.ok(d(n, q) >= 45, `seed ${seed} ${n.id}/${q.id}`);
      assert.ok(t.walkable(n.x, n.z, 6), `seed ${seed}: ${n.id} up the cliffs`);
      if (n.kind !== 'lair') for (const b of m.bases) assert.ok(d(n, b) > STRUCTURES.stronghold.territory + 10, `seed ${seed} ${n.id} in a keep`);
    }
    const [n4, n5] = [m.nests[4], m.nests[5]];
    assert.ok(Math.abs(n4.x + n5.x) < 1e-9 && Math.abs(n4.z + n5.z) < 1e-9, `seed ${seed}: the flank pair is mirrored`);
  }
});

test('helpers: onLanes pulls a highland point to the lane floor; laneCandidates lists lane points nearest first', () => {
  const m = mapOf(7), shape = laneShape(m.lanes, 7);
  const p = onLanes(m, { x: 480, z: -480 }, 4);
  assert.ok(shape.walkable(p.x, p.z, 3.9), 'pulled down');
  const q = { x: m.lanes.hub.x + 10, z: m.lanes.hub.z };
  assert.deepEqual(onLanes(m, q, 4), q, 'already on a lane: unchanged');
  const c = laneCandidates(m, m.bases[0]);
  assert.ok(c.length > 40);
  for (let i = 1; i < c.length; i++) assert.ok(d(c[i], m.bases[0]) >= d(c[i - 1], m.bases[0]) - 1e-9);
  assert.deepEqual(laneCandidates(generateMap(7, { lanes: false }), { x: 0, z: 0 }), []);
});

test('the cliffs stop a body at their foot, the nav grid closes the highland, and every keep reaches the hub', () => {
  const m = new Match({ seed: 7, soldiers: 0 });
  const race = getRace('terran'), t = m.terrain;
  // Walk from the hub straight out into the highland: the body stops at the cliff foot.
  for (const a of [0.3, 1.9, 3.4, 4.8]) {
    const b = { pos: { x: 0, y: t.heightAt(0, 0) + 0.2, z: 0 }, vel: { x: 0, y: 0, z: 0 }, onGround: true };
    for (let i = 0; i < 1200; i++) moveBody(b, Math.cos(a), Math.sin(a), true, i % 15 === 0, 0.05, race, t, m.colliders);
    assert.ok(t.wallDepth(b.pos.x, b.pos.z) <= LANES.block + 0.01, `direction ${a}: climbed to ${t.wallDepth(b.pos.x, b.pos.z).toFixed(2)} m past the foot`);
  }
  // The nav grid: the highland is closed, and each base routes to the hub.
  let closed = 0, n = 0;
  for (let i = 0; i < 300; i++) {
    const x = Math.sin(i * 3.1) * 450, z = Math.cos(i * 1.7) * 450;
    if (t.wallDepth(x, z) <= LANES.nav.wall + 6) continue;
    n++; if (!Number.isFinite(m.nav.base[m.nav.cellOf(x, z)])) closed++;
  }
  assert.ok(n > 50 && closed === n, `${closed} of ${n} highland cells closed`);
  for (const b of m.map.bases) {
    const f = m.nav.field(b.team, { kind: 'point', x: 0, z: 0 }, 0);
    assert.ok(Number.isFinite(f.dist[m.nav.cellOf(b.x + 20, b.z)]), `team ${b.team}'s keep reaches the hub`);
  }
});

test('the server refuses a person\'s movement report that climbs the cliffs', () => {
  const m = new Match({ seed: 7, soldiers: 0, settings: { opening: false } });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Climber', race: 'terran', team: 0, role: 'soldier' });
  const p = c.player;
  run(m, MATCH.firstSpawnTime + 1);
  assert.ok(p.alive);
  // Stand at the cliff foot, then report a step a metre or two up the cliff.
  const at = onLanes(m.map, { x: 480, z: -480 }, 0.5);
  p.pos.x = at.x; p.pos.z = at.z; p.pos.y = m.terrain.heightAt(at.x, at.z);
  p.lastUpdate = m.time - 1; // a second since its last report: the speed check allows the step
  const out = { x: at.x * 1.006, z: at.z * 1.006 }; // further out: up the cliff
  for (let k = 1; k < 20 && m.terrain.wallDepth(out.x, out.z) <= LANES.block + LANES.serverSlack + 0.5; k++) { out.x = at.x * (1 + 0.006 * k); out.z = at.z * (1 + 0.006 * k); }
  assert.ok(m.terrain.wallDepth(out.x, out.z) > LANES.block + LANES.serverSlack);
  got.length = 0;
  m.message(c, { t: 's', p: [out.x, m.terrain.heightAt(out.x, out.z), out.z] });
  assert.ok(got.some((g) => g.t === 'correct'), 'corrected');
  assert.ok(Math.hypot(p.pos.x - at.x, p.pos.z - at.z) < 0.01, 'stayed at the foot');
  assert.equal(m.lanes.stats.refused, 1);
  // A step along the lane floor is fine.
  const back = onLanes(m.map, { x: at.x * 0.99, z: at.z * 0.99 }, 2);
  p.lastUpdate = m.time - 1;
  m.message(c, { t: 's', p: [back.x, m.terrain.heightAt(back.x, back.z), back.z] });
  assert.equal(m.lanes.stats.refused, 1);
});

test('AI only: the commander walls its access gates, nobody climbs the cliffs, and soldiers reach the hub', () => {
  const m = new Match({ seed: 7, soldiers: 4 });
  let maxWall = -Infinity, hub = [0, 0];
  for (let i = 0; i < 20 * 60 * 8 && !m.over; i++) {
    m.tick(0.05);
    if (i % 20) continue;
    for (const p of m.players.values()) {
      if (!p.alive || p.role !== 'soldier') continue;
      maxWall = Math.max(maxWall, m.terrain.wallDepth(p.pos.x, p.pos.z));
      if (Math.hypot(p.pos.x, p.pos.z) < m.map.lanes.hub.r) hub[p.team]++;
    }
    for (const a of m.aliens.list()) maxWall = Math.max(maxWall, m.terrain.wallDepth(a.pos.x, a.pos.z));
  }
  assert.ok(maxWall <= LANES.block + 0.5, `someone climbed ${maxWall.toFixed(2)} m past the foot`);
  assert.ok(hub[0] > 0 && hub[1] > 0, `soldiers in the hub: ${hub}`);
  for (const team of [0, 1]) {
    const gates = m.lanes.gates(team);
    const walls = [...m.structures.values()].filter((s) => s.team === team && s.type === 'wall');
    const atGate = walls.filter((w) => gates.some((g) => d(w, g) < 40));
    assert.ok(atGate.length > 0, `team ${team} walled a gate (${walls.length} walls)`);
  }
});

test('a wedged bot never hops up a cliff', () => {
  const m = new Match({ seed: 7, soldiers: 4 });
  for (let i = 0; i < 20 * 15; i++) m.tick(0.05);
  const p = [...m.players.values()].find((q) => q.bot && q.alive && q.role === 'soldier');
  const spot = { x: 102.5, z: 308 }; // at the foot of a cliff, where a bot climbed in an AI match
  assert.ok(m.terrain.wallDepth(spot.x, spot.z) > 0);
  for (let k = 0; k < 32; k++) {
    Object.assign(p.pos, spot);
    p.bot.hopFree(k * Math.PI / 16);
    assert.ok(m.terrain.wallDepth(p.pos.x, p.pos.z) <= LANES.block, `angle ${k}`);
  }
});
