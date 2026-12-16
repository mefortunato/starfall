// Q.11: the outposts as small settlements built from the Medieval Village MegaKit. The layout is shared (piece kinds with box
// solids in shared/game/outposts-data.js), so these tests cover the rules every side relies on: the layout is deterministic and
// mirrored, the solids match the drawn modules, doorways are open for walking and for the nav grid, and the glb stays in budget.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import { generateMap, mapTerrain } from '../shared/game/map.js';
import { OUTPOSTS } from '../shared/game/outposts-data.js';
import { outpostColliders, outpostGround } from '../shared/game/outposts.js';
import { Colliders } from '../shared/collision.js';
import { moveBody } from '../shared/game/physics.js';
import { getRace } from '../shared/races.js';
import { VILLAGE, VILLAGE_MODELS, VILLAGE_LOOK } from '../client/src/village-kit-data.js';
import { outpostPlacements, piecePlacements, procVillageRequested, usedModels, toWorld, VILLAGE_KINDS } from '../client/src/village-kit-logic.js';

const seeds = Array.from({ length: 40 }, (_, i) => i * 7919 + 1);
const maps = new Map();
const mapOf = (seed) => { if (!maps.has(seed)) maps.set(seed, generateMap(seed)); return maps.get(seed); };
const B = OUTPOSTS.buildings;
const buildingsOf = (o) => o.pieces.filter((p) => p.bld).map((p) => p.bld);

// ---- the built file (read once)
let glb = null;
async function kitFile() {
  if (glb) return glb;
  const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS).registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization]).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read('client/public/models/village-kit.glb');
  const models = new Map();
  for (const node of doc.getRoot().listScenes()[0].listChildren()) {
    let tris = 0;
    const mats = new Set();
    node.traverse((n) => { const m = n.getMesh(); if (m) for (const p of m.listPrimitives()) { tris += p.getIndices().getCount() / 3; mats.add(p.getMaterial().getName()); } });
    const b = getBounds(node);
    models.set(node.getName(), { tris, mats: [...mats], dims: { x: b.max[0] - b.min[0], y: b.max[1] - b.min[1], z: b.max[2] - b.min[2] } });
  }
  return (glb = { models, bytes: fs.statSync('client/public/models/village-kit.glb').size });
}

test('layouts are deterministic per seed and differ between seeds', () => {
  const a = JSON.stringify(generateMap(seeds[3]).outposts), b = JSON.stringify(generateMap(seeds[3]).outposts), c = JSON.stringify(generateMap(seeds[4]).outposts);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('every outpost is a compound with 2-4 buildings, a fence and a ring, built of module-sized runs', () => {
  const counts = new Set();
  for (const seed of seeds) {
    for (const o of mapOf(seed).outposts) {
      const blds = buildingsOf(o);
      assert.ok(blds.length >= B.count[0] && blds.length <= B.count[1], `seed ${seed} ${o.id}: ${blds.length} buildings`);
      counts.add(blds.length);
      for (const b of blds) {
        assert.ok(['plaster', 'brick', 'timber'].includes(b.style) && ['full', 'broken', 'none'].includes(b.roof));
        assert.ok(b.W % B.module === 0 && b.D % B.module === 0 && b.W >= 4 && b.D >= 4);
      }
      const kinds = {};
      for (const p of o.pieces) kinds[p.k] = (kinds[p.k] || 0) + 1;
      assert.ok(kinds.bwall >= 2 * blds.length && kinds.jamb >= 2 * blds.length, 'every building has walls and a door');
      for (const p of o.pieces.filter((q) => q.k === 'bwall')) assert.equal(p.mods.length * B.module, p.hx * 2);
    }
  }
  assert.ok(counts.has(2) && counts.has(3), 'the number of buildings varies');
});

test('the radius, the clearing and the compound ring stay as they were; buildings sit inside the walls', () => {
  assert.equal(OUTPOSTS.radius, 18);
  assert.equal(OUTPOSTS.flat.radius, 21);
  for (const seed of seeds.slice(0, 20)) {
    for (const o of mapOf(seed).outposts) {
      for (const p of o.pieces) {
        assert.ok(OUTPOSTS.PIECES[p.k], `${p.k} is a known kind`);
        if (['bwall', 'jamb', 'fence', 'wagon'].includes(p.k)) assert.ok(Math.hypot(p.x - o.x, p.z - o.z) <= OUTPOSTS.radius - 1, `${o.id} ${p.k} within the compound radius`);
      }
      for (const b of buildingsOf(o)) assert.ok(Math.hypot(b.x - o.x, b.z - o.z) + Math.hypot(b.W, b.D) / 2 <= OUTPOSTS.radius, 'footprint within the radius');
      // The ring's walls (it is the camp-outpost surround of V.2d) still exist with their heights.
      const ring = o.pieces.filter((p) => p.k === 'wall');
      assert.ok(o.pieces.filter((p) => p.k === 'wall' || p.k === 'stub').length >= 4 && ring.every((p) => p.h >= OUTPOSTS.compound.wallHeight[0] - 1e-9 && p.h <= OUTPOSTS.compound.wallHeight[1] + 1e-9));
    }
  }
});

test('mirrored pairs are equal: the second half is the first turned 180 degrees', () => {
  for (const seed of seeds) {
    const { outposts } = mapOf(seed);
    const n = outposts.length / 2;
    for (let i = 0; i < n; i++) {
      const a = outposts[i], b = outposts[n + i];
      assert.equal(a.pieces.length, b.pieces.length);
      a.pieces.forEach((p, k) => {
        const q = b.pieces[k];
        assert.equal(q.k, p.k);
        assert.equal(q.x, -p.x);
        assert.equal(q.z, -p.z);
        assert.equal(q.hx, p.hx);
        assert.equal(q.h, p.h);
        assert.deepEqual(q.mods, p.mods);
        assert.equal(q.tone, p.tone);
        assert.equal(q.style, p.style);
        if (p.bld) {
          assert.equal(q.bld.x, -p.bld.x);
          assert.equal(q.bld.z, -p.bld.z);
          assert.equal(q.bld.W, p.bld.W);
          assert.equal(q.bld.roof, p.bld.roof);
          assert.ok(Math.abs(Math.cos(q.bld.yaw) + Math.cos(p.bld.yaw)) < 1e-9);
        }
      });
      // So the drawn modules are the same set, point reflected.
      const dims = () => ({ x: 5.6, y: 4, z: 5.6 });
      const pa = outpostPlacements(a, dims).placements, pb = outpostPlacements(b, dims).placements;
      assert.equal(pa.length, pb.length);
      pa.forEach((m, k) => { assert.equal(pb[k].name, m.name); assert.ok(Math.abs(pb[k].x + m.x) < 1e-6 && Math.abs(pb[k].z + m.z) < 1e-6); });
    }
  }
});

test('solids match the drawn modules: each solid run is covered by its modules, each door is a gap with no solid', () => {
  for (const seed of seeds.slice(0, 25)) {
    for (const o of mapOf(seed).outposts) {
      const ground = 0;
      const cols = outpostColliders(o, ground);
      assert.equal(cols.length, o.pieces.length, 'one solid per piece');
      const boxes = cols.filter((c) => c.piece === 'bwall' || c.piece === 'jamb');
      const inBox = (c, x, z, pad = 0.01) => {
        const dx = x - c.x, dz = z - c.z, lx = dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw), lz = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw);
        return Math.abs(lx) <= c.hx + pad && Math.abs(lz) <= c.hz + pad;
      };
      for (const p of o.pieces) {
        const placed = piecePlacements(p);
        if (p.k === 'bwall') {
          // one module per two metres, each centred on the wall's middle line, inside the run's box
          const walls = placed.filter((m) => !m.name.startsWith('Prop_'));
          assert.equal(walls.length, p.mods.length);
          for (const m of walls) {
            const [mx, mz] = [m.x, m.z];
            const dx = mx - p.x, dz = mz - p.z, lx = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw), lz = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw);
            assert.ok(Math.abs(lx) <= p.hx && Math.abs(lz) < p.hz + 0.2, `module of ${o.id} sits on its run`);
            assert.ok(boxes.some((c) => inBox(c, mx, mz, 0.3)));
          }
          assert.ok(p.mods.every((m) => m.k !== 'd'), 'a door is never inside a solid run');
        }
        if (p.door) {
          const [dxw, dzw] = toWorld(p, p.door.dx, 0);   // the door module's centre
          const mod = piecePlacements(p).find((m) => m.name.includes('Door'));
          assert.ok(mod && Math.hypot(mod.x - dxw, mod.z - dzw) < 0.3, 'the door module is drawn at the gap');
          for (const c of cols) assert.ok(!inBox(c, dxw, dzw, 0.3), `${o.id}: nothing solid in the doorway`);
        }
      }
    }
  }
});

test('doorways are walkable and stay open for the nav grid; the wagon, fences and jambs never block bot routes', () => {
  const race = getRace('terran');
  let walked = 0;
  for (const seed of seeds.slice(0, 12)) {
    const map = mapOf(seed), terrain = mapTerrain(map);
    for (const o of map.outposts) {
      const g = outpostGround(terrain, o);
      const colliders = new Colliders();
      const srcs = outpostColliders(o, g);
      for (const c of srcs) colliders.add(c);
      for (const p of srcs.filter((c) => ['jamb', 'fence', 'wagon'].includes(c.piece))) assert.equal(p.nav, false);
      for (const door of o.pieces.filter((p) => p.door)) {
        const [cx, cz] = toWorld(door, door.door.dx, 0);
        const nx = Math.sin(door.yaw), nz = Math.cos(door.yaw);   // the door's outward direction
        // Nav: no blocking solid (grown by the nav margin) crosses the doorway's centre line through the door.
        for (let t = -0.5; t <= 0.5; t += 0.5) {
          const x = cx + nx * t, z = cz + nz * t;
          for (const c of srcs.filter((s) => s.nav)) {
            const dx = x - c.x, dz = z - c.z, lx = dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw), lz = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw);
            assert.ok(!(Math.abs(lx) < c.hx + OUTPOSTS.nav.margin && Math.abs(lz) < c.hz + OUTPOSTS.nav.margin), `${o.id}: the doorway is open for the nav grid at ${t} m`);
          }
        }
        // Walking: a soldier steps from 4 m outside the door to the inside (skipped when a crate or a fence stands in the corridor).
        let clear = true;
        for (let t = -4; t <= 4; t += 0.05) clear = clear && !colliders.pointBlocked(cx + nx * t, g + 0.3, cz + nz * t) && !colliders.pointBlocked(cx + nx * t, g + 1.5, cz + nz * t);
        if (!clear) continue;
        const b = { pos: { x: cx + nx * 4, y: g, z: cz + nz * 4 }, vel: { x: 0, y: 0, z: 0 }, onGround: true };
        for (let i = 0; i < 40; i++) moveBody(b, -nx, -nz, false, false, 0.05, race, terrain, colliders);
        const along = (b.pos.x - cx) * nx + (b.pos.z - cz) * nz;
        assert.ok(along < -1.5, `${o.id}: walked through the door (ended ${along.toFixed(2)} m from it, outside is positive)`);
        walked++;
      }
    }
  }
  assert.ok(walked >= 10, `${walked} doorways walked through`);
});

test('building walls are solid to shots at head height, with the kit wall height', () => {
  const map = mapOf(seeds[2]), o = map.outposts[0];
  const wall = o.pieces.find((p) => p.k === 'bwall');
  assert.equal(wall.h, B.wallHeight);
  const colliders = new Colliders();
  for (const c of outpostColliders(o, 0)) colliders.add(c);
  const nx = Math.sin(wall.yaw), nz = Math.cos(wall.yaw);
  const hit = colliders.raycast(wall.x + nx * 3, 1.4, wall.z + nz * 3, -nx, 0, -nz, 6);
  assert.ok(hit && hit.c.owner === `outpost:${o.id}`);
});

test('the layout asks only for kit models the build includes, and ?procvillage is read', async () => {
  const names = new Set(VILLAGE_MODELS.map((m) => m.name));
  for (const n of usedModels()) assert.ok(names.has(n), `${n} is in VILLAGE_MODELS`);
  assert.ok(procVillageRequested('?solo&procvillage') && procVillageRequested('?procvillage') && !procVillageRequested('?solo') && !procVillageRequested('?procvillagex'));
  const { models } = await kitFile();
  for (const n of names) assert.ok(models.has(n), `${n} is in the glb`);
  assert.ok(VILLAGE_KINDS.every((k) => OUTPOSTS.PIECES[k]));
  assert.equal(VILLAGE_LOOK.moduleWidth, B.module);
});

test('the built glb and every outpost are within the draw-call and triangle budget', async () => {
  const { models, bytes } = await kitFile();
  assert.ok(bytes < 600 * 1024, `village-kit.glb is ${(bytes / 1024).toFixed(0)} KB`);
  const dims = (n) => models.get(n)?.dims;
  let worst = { tris: 0, meshes: 0 };
  for (const seed of seeds.slice(0, 20)) {
    for (const o of mapOf(seed).outposts) {
      const { placements } = outpostPlacements(o, dims);
      let tris = 0;
      const mats = new Set();
      for (const p of placements) {
        const m = models.get(p.name);
        assert.ok(m, `${p.name} in the glb`);
        tris += m.tris;
        for (const k of m.mats) mats.add(k);
      }
      worst = { tris: Math.max(worst.tris, tris), meshes: Math.max(worst.meshes, mats.size) };
    }
  }
  assert.ok(worst.tris <= VILLAGE.budget.trianglesPerOutpost, `${worst.tris} triangles`);
  assert.ok(worst.meshes + 1 + 4 <= VILLAGE.budget.meshesPerOutpost, `${worst.meshes} village materials + the procedural mesh + props`);
});

test('building walls steer bots only where they leave the compound ground connected (nav check at match start)', async () => {
  const { Match } = await import('../shared/game/match.js');
  let steering = 0, passive = 0;
  for (const seed of [1, 7, 11]) {
    const m = new Match({ seed, soldiers: 1 });
    steering += m.outposts.stats.steering;
    passive += m.outposts.stats.passive;
    for (const o of m.outposts.list) {
      // Open ground of the compound that a bot can route from outside: the nav grid reaches the ring's gaps from every side.
      const solids = [...m.colliders.grid.values()].flat().filter((c) => c.nav && c.owner === `outpost:${o.id}`);
      const L = Math.hypot(o.x, o.z) || 1;
      const start = m.nav.cellOf(o.x + o.x / L * 27, o.z + o.z / L * 27);
      const reach = m.nav.reach(start, (i, j, x, z) => Math.hypot(x - o.x, z - o.z) <= 30 && !solids.some((c) => Math.abs((x - c.x) * c.c - (z - c.z) * c.s) < c.hx + 0.35 && Math.abs((x - c.x) * c.s + (z - c.z) * c.c) < c.hz + 0.35));
      assert.ok(reach.size >= 20, `${o.id}: ${reach.size} open nav cells reachable round the compound`);
    }
  }
  assert.ok(steering > passive, `${steering} buildings steer the grid, ${passive} stay passive`);
});
