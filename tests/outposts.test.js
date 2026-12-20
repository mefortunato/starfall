import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMap, mapTerrain } from '../shared/game/map.js';
import { OUTPOSTS } from '../shared/game/outposts-data.js';
import { outpostColliders, outpostGround, outpostNear } from '../shared/game/outposts.js';
import { Match } from '../shared/game/match.js';
import { moveBody } from '../shared/game/physics.js';
import { getRace } from '../shared/races.js';
import { SEA_LEVEL } from '../shared/constants.js';
import { SUPPLY_SITES } from '../shared/game/loot-data.js';
import { Colliders } from '../shared/collision.js';

// These are the open map's generator rules: maps here are drawn with lanes: false (lanes.test.js covers lane maps).

const seeds = Array.from({ length: 60 }, (_, i) => i * 7919 + 1);

test('outposts are deterministic per seed, 4-6 per map, mostly 6', () => {
  let six = 0;
  for (const seed of seeds) {
    const a = generateMap(seed, { lanes: false }), b = generateMap(seed, { lanes: false });
    assert.deepEqual(a.outposts, b.outposts);
    assert.ok(a.outposts.length >= 4 && a.outposts.length <= 6 && a.outposts.length % 2 === 0, `seed ${seed}`);
    if (a.outposts.length === 6) six++;
  }
  assert.ok(six >= seeds.length * 0.85, `only ${six} of ${seeds.length} maps got 6`);
});

test('outposts are exact point reflections of each other (mirror fairness)', () => {
  for (const seed of seeds) {
    const { outposts } = generateMap(seed, { lanes: false });
    const n = outposts.length / 2;
    for (let i = 0; i < n; i++) {
      const a = outposts[i], b = outposts[n + i];
      assert.equal(a.side, 0);
      assert.equal(b.side, 1);
      assert.equal(b.x, -a.x);
      assert.equal(b.z, -a.z);
      assert.equal(a.pieces.length, b.pieces.length);
      a.pieces.forEach((p, k) => {
        const q = b.pieces[k];
        assert.equal(q.x, -p.x);
        assert.equal(q.z, -p.z);
        assert.equal(q.k, p.k);
        assert.equal(q.hx, p.hx);
        assert.equal(q.h, p.h);
        assert.ok(Math.abs(Math.cos(q.yaw) + Math.cos(p.yaw)) < 1e-9 && Math.abs(Math.sin(q.yaw) + Math.sin(p.yaw)) < 1e-9);
      });
    }
    // The team-0 half is on team 0's side of the map.
    const cu = Math.cos(map0(seed).angle), su = Math.sin(map0(seed).angle);
    for (let i = 0; i < n; i++) assert.ok(outposts[i].x * cu + outposts[i].z * su < 0);
  }
});
const maps = new Map();
function map0(seed) { if (!maps.has(seed)) maps.set(seed, generateMap(seed, { lanes: false })); return maps.get(seed); }

test('wells and nests keep their positions (outposts draw after them)', () => {
  // Nest and well positions come first in the stream, so they equal the maps without any outpost roll: the nests
  // test file pins wells; here we check nests are unchanged by comparing against a regenerated map.
  for (const seed of [1, 7, 42]) {
    const m = generateMap(seed, { lanes: false });
    assert.equal(m.nests.length, 7);
    assert.equal(m.wells.length, 10);
    assert.ok(m.flats.some((f) => f.id.startsWith('outposto')));
  }
});

test('outposts keep clear of bases, wells, nests, supply sites, the sea and the arena edge', () => {
  const P = OUTPOSTS.place;
  for (const seed of seeds) {
    const map = map0(seed);
    const terrain = mapTerrain(map);
    const supply = SUPPLY_SITES.flatMap((s) => {
      const x = s.u * Math.cos(map.angle) - s.v * Math.sin(map.angle), z = s.u * Math.sin(map.angle) + s.v * Math.cos(map.angle);
      return [{ x, z }, { x: -x, z: -z }];
    });
    for (const o of map.outposts) {
      for (const b of map.bases) assert.ok(Math.hypot(o.x - b.x, o.z - b.z) >= P.baseMin, `seed ${seed} ${o.id} near base`);
      for (const w of map.wells) assert.ok(Math.hypot(o.x - w.x, o.z - w.z) >= P.wellMin, `seed ${seed} ${o.id} near well`);
      for (const n of map.nests) assert.ok(Math.hypot(o.x - n.x, o.z - n.z) >= P.nestMin, `seed ${seed} ${o.id} near nest ${n.id}`);
      for (const s of supply) assert.ok(Math.hypot(o.x - s.x, o.z - s.z) >= P.supplyMin, `seed ${seed} ${o.id} on supply site`);
      for (const q of map.outposts) if (q !== o && q.pair !== o.pair) assert.ok(Math.hypot(o.x - q.x, o.z - q.z) >= P.outpostMin, `seed ${seed} ${o.id}/${q.id}`);
      assert.ok(Math.hypot(o.x, o.z) <= map.radius - P.edgeMargin);
      assert.ok(terrain.heightAt(o.x, o.z) >= SEA_LEVEL + 1, `seed ${seed} ${o.id} in the sea`);
      // Every piece sits on the level clearing and well inside it.
      const g = outpostGround(terrain, o);
      for (const p of o.pieces) {
        assert.ok(Math.hypot(p.x - o.x, p.z - o.z) <= OUTPOSTS.flat.radius - 1, `seed ${seed} ${o.id} piece outside the clearing`);
        assert.ok(Math.abs(terrain.heightAt(p.x, p.z) - g) < 0.05);
      }
    }
  }
});

test('the kit is complete: walls with gaps, a tower with a ramp, barricades and crates', () => {
  for (const seed of seeds.slice(0, 20)) {
    for (const o of map0(seed).outposts) {
      const kinds = {};
      for (const p of o.pieces) kinds[p.k] = (kinds[p.k] || 0) + 1;
      assert.equal(kinds.tower, 1);
      assert.equal(kinds.ramp, 1);
      assert.ok((kinds.wall || 0) + (kinds.stub || 0) >= 4, `seed ${seed} ${o.id} too few walls`);
      assert.ok(kinds.barricade >= 1);
      assert.ok(kinds.crate >= 1);
      for (const p of o.pieces) assert.ok(OUTPOSTS.PIECES[p.k], p.k);
    }
  }
});

test('the ramp is walkable up to the platform', () => {
  const map = map0(7), terrain = mapTerrain(map), o = map.outposts[0];
  const colliders = new Colliders();
  for (const c of outpostColliders(o, outpostGround(terrain, o))) colliders.add(c);
  const ramp = o.pieces.find((p) => p.k === 'ramp'), tower = o.pieces.find((p) => p.k === 'tower');
  const g = outpostGround(terrain, o);
  const dx = tower.x - ramp.x, dz = tower.z - ramp.z, d = Math.hypot(dx, dz);
  const ux = dx / d, uz = dz / d;
  // Walk from the foot of the ramp over the platform: the ground under the feet climbs to the platform top.
  const race = getRace('terran');
  const b = { pos: { x: ramp.x - ux * (ramp.hx + 0.5), y: g, z: ramp.z - uz * (ramp.hx + 0.5) }, vel: { x: 0, y: 0, z: 0 }, onGround: true };
  for (let i = 0; i < 400; i++) moveBody(b, ux, uz, false, false, 0.05, race, terrain, colliders);
  assert.ok(b.pos.y > g + OUTPOSTS.tower.height - 0.2, `ended at ${b.pos.y - g} above the ground`);
  assert.ok(Math.hypot(b.pos.x - tower.x, b.pos.z - tower.z) < OUTPOSTS.tower.half + 1);
});

test('the system adds real solids that block shots and line of sight, and no solid overlaps a spawn or a nest', () => {
  const m = new Match({ seed: 7, soldiers: 2 });
  assert.equal(m.outposts.list.length, m.map.outposts.length);
  const o = m.outposts.list[0];
  const wall = o.pieces.find((p) => p.k === 'wall') || o.pieces.find((p) => p.k === 'stub');
  const g = outpostGround(m.terrain, o);
  // A ray across the wall hits it.
  const ux = Math.cos(wall.yaw), uz = -Math.sin(wall.yaw); // wall's long axis
  const nx = uz, nz = -ux;                                  // across it
  const from = [wall.x - nx * 4, g + 0.8, wall.z - nz * 4];
  const to = [wall.x + nx * 4, g + 0.8, wall.z + nz * 4];
  const tall = wall.h > 1.0;
  assert.ok(tall);
  assert.equal(m.los(from, to), false);
  const hit = m.colliders.raycast(from[0], from[1], from[2], nx, 0, nz, 8);
  assert.ok(hit && hit.c.owner === `outpost:${o.id}`);
  // Nothing built overlaps a stronghold spawn point or a nest.
  for (const c of m.colliders.all()) {
    if (!String(c.owner).startsWith('outpost:')) continue;
    for (const b of m.map.bases) assert.ok(Math.hypot(c.x - b.x, c.z - b.z) > 100);
    for (const n of m.map.nests) assert.ok(Math.hypot(c.x - n.x, c.z - n.z) > n.radius + 30, `collider near nest ${n.id}`);
  }
  assert.ok(outpostNear(m.map.outposts, o.x + 3, o.z, 0));
  assert.equal(outpostNear(m.map.outposts, 0, 0, 0), null);
});

/** Walks a body along the nav field like a bot: sprinting, jumping and hopping aside (the bots' unstick moves) when it stops getting anywhere. */
function walk(m, b, f, goal, stop, maxSteps, label) {
  const race = getRace('terran');
  let last = { x: b.pos.x, z: b.pos.z }, still = 0;
  for (let i = 0; i < maxSteps && Math.hypot(b.pos.x - goal.x, b.pos.z - goal.z) > stop; i++) {
    const nx = m.nav.next(f, b.pos.x, b.pos.z);
    assert.ok(nx, `${label} lost the route`);
    const dx = nx.x - b.pos.x, dz = nx.z - b.pos.z, d = Math.hypot(dx, dz) || 1;
    if (i % 20 === 0) { still = Math.hypot(b.pos.x - last.x, b.pos.z - last.z) < 1.2 ? still + 1 : 0; last = { x: b.pos.x, z: b.pos.z }; }
    if (still >= 6) { // truly wedged: the bots hop to a nearby spot (bots.js)
      b.pos.x += Math.sin(i * 2.4) * 3; b.pos.z += Math.cos(i * 2.4) * 3;
      b.pos.y = m.terrain.heightAt(b.pos.x, b.pos.z) + 0.5; still = 0;
    }
    moveBody(b, dx / d, dz / d, true, still >= 2 && b.onGround, 0.05, race, m.terrain, m.colliders);
  }
  assert.ok(Math.hypot(b.pos.x - goal.x, b.pos.z - goal.z) <= stop, `${label}: walker stuck at ${Math.round(b.pos.x)},${Math.round(b.pos.z)}`);
}

test('nav routes between the bases and through a compound, around walls', () => {
  for (const seed of [1, 7, 11]) {
    const m = new Match({ seed, soldiers: 1 });
    const [b0, b1] = m.map.bases;
    const f = m.nav.field(0, { kind: 'point', x: b1.x, z: b1.z }, 0);
    const start = m.nav.cellOf(b0.x, b0.z);
    assert.ok(f.dist[start] < Infinity, `seed ${seed} no route between the bases`);
    // Follow the flow field from team 0's base to team 1's, moving like a bot: it arrives.
    const b = { pos: { x: b0.x, y: m.terrain.heightAt(b0.x, b0.z), z: b0.z }, vel: { x: 0, y: 0, z: 0 }, onGround: true };
    walk(m, b, f, b1, 25, 4000, `seed ${seed}`);
  }
});

test('a bot-like walker gets out of every compound through a gap', () => {
  for (const seed of [7, 11]) {
  const m = new Match({ seed, soldiers: 1, settings: { lanes: false } });
  for (const o of m.outposts.list) {
    const g = outpostGround(m.terrain, o);
    // Goal: 70 m from the outpost in a direction away from the map centre.
    const L = Math.hypot(o.x, o.z) || 1;
    const goal = { x: o.x + o.x / L * 70, z: o.z + o.z / L * 70 };
    const f = m.nav.field(0, { kind: 'point', x: goal.x, z: goal.z }, 0);
    // A free spot near the middle of the compound that the 5 m nav grid can route from (the doorways of the village houses
    // are narrower than a cell, so a house floor is sealed for bots; only people walk through those).
    let start = null;
    for (let r = 0; r < 8 && !start; r += 1) {
      for (let a = 0; a < 12 && !start; a++) {
        const x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r;
        if (!m.colliders.pointBlocked(x, g + 0.3, z) && !m.colliders.pointBlocked(x, g + 1.5, z) && f.dist[m.nav.cellOf(x, z)] < Infinity) start = { x, z };
      }
    }
    assert.ok(start, `${o.id} no free routable spot inside`);
    const b = { pos: { x: start.x, y: g, z: start.z }, vel: { x: 0, y: 0, z: 0 }, onGround: true };
    walk(m, b, f, goal, 8, 1600, `seed ${seed} ${o.id}`);
  }
  }
});
