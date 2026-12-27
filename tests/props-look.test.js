// Prop kits and base ground (V.2e-b): seed-deterministic flora kept out of clearings, ponds and steep ground, the
// preset fields that bound it, authored crate / well / outpost geometry that merges cleanly, the paved base pad and the
// pond edge. Look only: nothing here touches the simulation.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { generateMap, mapTerrain } from '../shared/game/map.js';
import { outpostGround } from '../shared/game/outposts.js';
import { Flora } from '../client/src/flora.js';
import { FLORA } from '../client/src/flora-data.js';
import { Ponds } from '../client/src/ponds.js';
import { findPonds, nearPond } from '../client/src/ponds-find.js';
import { buildBasePads, grassOnly } from '../client/src/base-pad.js';
import { buildWell } from '../client/src/well-model.js';
import { crateModel } from '../client/src/items-view.js';
import { PROPS } from '../client/src/props-data.js';
import { PRESETS, QUALITY_NAMES } from '../client/src/quality.js';
import { CHUNK_SIZE } from '../shared/constants.js';

// These are the open map's generator rules: maps here are drawn with lanes: false (lanes.test.js covers lane maps).

const SEEDS = [1001, 7];
const setup = (seed) => { const map = generateMap(seed, { lanes: false }); return { map, terrain: mapTerrain(map) }; };
const triangles = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
const finite = (g) => { const a = g.attributes.position.array; for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false; return true; };

test('presets: every preset sets the flora and pond-edge fields, growing with quality', () => {
  for (const name of QUALITY_NAMES) {
    const p = PRESETS[name];
    for (const k of ['floraRadius', 'floraDensity', 'floraCommanderRadius', 'pondReeds']) assert.equal(typeof p[k], 'number', `${name}.${k}`);
    assert.ok(p.floraDensity >= 0 && p.floraDensity <= 1, `${name} density in 0..1`);
  }
  assert.ok(PRESETS.low.floraRadius < PRESETS.medium.floraRadius && PRESETS.medium.floraRadius < PRESETS.high.floraRadius);
  assert.equal(PRESETS.low.floraCommanderRadius, 0, 'Low draws no flora in the commander view (draw calls)');
});

test('flora: deterministic per seed, none in clearings, ponds or on steep ground', () => {
  for (const seed of SEEDS) {
    const { terrain } = setup(seed);
    const ponds = findPonds(terrain);
    const mk = () => { const f = new Flora(new THREE.Scene(), terrain); f.exclude = (x, z) => nearPond(ponds, terrain, x, z, 0.4); return f; };
    const a = mk(), b = mk();
    let total = 0, flowers = 0, rocks = 0;
    for (let cz = -4; cz <= 3; cz++) {
      for (let cx = -4; cx <= 3; cx++) {
        const la = a.chunkItems(cx, cz), lb = b.chunkItems(cx, cz);
        assert.deepEqual(la, lb, `seed ${seed} chunk ${cx},${cz} is deterministic`);
        for (const it of la) {
          total++;
          if (it.kind === 1) flowers++;
          if (it.kind >= 2) rocks++;
          assert.ok(Math.floor(it.x / CHUNK_SIZE) === cx && Math.floor(it.z / CHUNK_SIZE) === cz, 'item belongs to its chunk');
          assert.ok(a.allowed(it.x, it.z), 'item stands where flora is allowed');
          for (const c of terrain.cities) {
            const margin = a.clearMargin(c.id);
            assert.ok(Math.hypot(it.x - c.x, it.z - c.z) >= c.radius + margin - 1e-6, `seed ${seed}: flora inside ${c.id}`);
          }
          assert.ok(!nearPond(ponds, terrain, it.x, it.z, 0.4), 'no flora in water');
        }
      }
    }
    assert.ok(total > 800, `seed ${seed}: ${total} flora items`);
    assert.ok(flowers > 20, `seed ${seed}: ${flowers} flowers`);
    assert.ok(rocks > 5, `seed ${seed}: ${rocks} rocks and pebbles`);
  }
  const other = new Flora(new THREE.Scene(), setup(99).terrain);
  const base = new Flora(new THREE.Scene(), setup(1001).terrain);
  assert.notDeepEqual(other.chunkItems(1, 1).map((i) => [i.x, i.z]), base.chunkItems(1, 1).map((i) => [i.x, i.z]), 'a different seed plants differently');
});

test('flora: the preset bounds how much is drawn and the commander view can skip it', () => {
  const { map, terrain } = setup(1001);
  const centre = new THREE.Vector3(map.bases[0].x * 0.35, 30, map.bases[0].z * 0.35);
  const count = (preset, topDown = false) => {
    const f = new Flora(new THREE.Scene(), terrain);
    f.setDetail(preset);
    f.update(centre, 0, topDown);
    return { n: f.stats().total, visible: f.group.visible };
  };
  const low = count(PRESETS.low), med = count(PRESETS.medium), high = count(PRESETS.high);
  assert.ok(low.n > 0 && low.n < med.n && med.n < high.n, `low ${low.n} < medium ${med.n} < high ${high.n}`);
  const top = count(PRESETS.low, true);
  assert.equal(top.visible, false, 'Low hides flora in the commander view');
  assert.equal(top.n, 0);
  for (const f of [low, med, high]) assert.ok(f.n < FLORA.capacity * 6, 'bounded by the instance capacity');
});

test('base pad: one mesh over both stronghold flats, level with the ground and inside the flat', () => {
  const { terrain } = setup(1001);
  const pads = buildBasePads(terrain);
  assert.ok(pads, 'a pad is built');
  assert.ok(finite(pads.geometry));
  const bases = terrain.cities.filter((c) => c.id.startsWith('base'));
  assert.equal(bases.length, 2);
  const pos = pads.geometry.attributes.position;
  for (let i = 0; i < pos.count; i += 7) {
    const x = pos.getX(i), z = pos.getZ(i);
    const c = bases.reduce((best, b) => (Math.hypot(x - b.x, z - b.z) < Math.hypot(x - best.x, z - best.z) ? b : best));
    assert.ok(Math.hypot(x - c.x, z - c.z) <= c.radius, 'pad vertex inside the flat');
    assert.ok(Math.abs(pos.getY(i) - terrain.heightAt(x, z) - PROPS.pad.lift) < 1e-3, 'pad drapes on the ground');
  }
  // The terrain colour under the pad is plain grass: no pale city tint.
  const c = bases[0], plain = [0, 0, 0], tinted = [0, 0, 0];
  terrain.colorAt(c.x + 30, c.z, terrain.heightAt(c.x + 30, c.z), 0, tinted);
  grassOnly(terrain).colorAt(c.x + 30, c.z, terrain.heightAt(c.x + 30, c.z), 0, plain);
  assert.ok(plain[1] > plain[0] && plain[1] > plain[2], 'grass is green');
  assert.ok(tinted[0] > plain[0] - 1e-9 && tinted[0] > 0.5 && Math.abs(tinted[0] - tinted[1]) < 0.1, 'the shared colour still has the stone tint');
});

test('crates: every kind is a merged body + glow mesh with a ring and a beam, glow styles stay distinct', () => {
  const glows = new Set();
  for (const kind of ['crate', 'kill', 'backpack', 'supply']) {
    const root = crateModel(kind);
    const { spin, ring, beam } = root.userData;
    assert.ok(spin && ring && beam, `${kind} keeps its userData handles`);
    const meshes = [];
    spin.traverse((o) => { if (o.isMesh) meshes.push(o); });
    assert.equal(meshes.length, 2, `${kind}: body and glow are one mesh each`);
    for (const m of meshes) { assert.ok(finite(m.geometry)); assert.ok(triangles(m.geometry) > 20); }
    glows.add(meshes[1].material.emissive.getHexString());
    assert.ok(PROPS.crates[kind].glow, 'style in data');
  }
  assert.equal(glows.size, 4, 'four kinds, four glow colours');
});

test('well: three meshes, shared geometry, update and dispose are safe', () => {
  const a = buildWell(), b = buildWell();
  let n = 0;
  a.group.traverse((o) => { if (o.isMesh) n++; });
  assert.equal(n, 3);
  const geoOf = (w) => { let g = null; w.group.traverse((o) => { if (o.isMesh && !g) g = o.geometry; }); return g; };
  assert.equal(geoOf(a), geoOf(b), 'wells share geometry');
  a.update(0.05, 1.2);
  a.dispose();
  assert.ok(a.group.children.length > 0, 'dispose keeps the shared kit alive');
});

test('outposts view: authored geometry for every piece, colliders unchanged, no NaN', async () => {
  const { default: outposts } = await import('../client/src/systems/outposts-view.js');
  const { map, terrain } = setup(1001);
  const added = [], removed = [];
  const scene = new THREE.Scene();
  const view = outposts({ map, terrain, scene, mode: 'soldier', colliders: { add: (s) => { added.push(s); return s; }, remove: (s) => removed.push(s) } });
  const pieces = map.outposts.reduce((n, o) => n + o.pieces.length, 0);
  assert.equal(added.length, pieces, 'one collider per piece, as the shared system defines');
  const meshes = [];
  scene.traverse((o) => { if (o.isMesh && o.name.startsWith('outpost-') && !o.isInstancedMesh) meshes.push(o); });
  assert.equal(meshes.length, map.outposts.length);
  for (const [i, m] of meshes.entries()) {
    assert.ok(finite(m.geometry), `${m.name} has finite positions`);
    assert.ok(triangles(m.geometry) > 1500, `${m.name} is authored geometry, not a few boxes`);
    // Ruins stay near the clearing: nothing floats or sinks far from the outpost's ground.
    const o = map.outposts[i], ground = outpostGround(terrain, o), box = new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position);
    assert.ok(box.min.y > ground - 3 && box.max.y < ground + 12, `${m.name} within the clearing's height range`);
  }
  view.dispose();
  assert.equal(removed.length, added.length, 'dispose removes every collider it added');
});

test('pond edge: reeds and rocks sit on the banks, more on higher presets', () => {
  const { terrain } = setup(1001);
  const ponds = new Ponds(new THREE.Scene(), terrain);
  ponds.setDetail(PRESETS.high);
  const reeds = () => ponds.edge.meshes.find(([m]) => m.name === 'pond-reeds')[0];   // the built-in shapes: no kit in Node
  const high = reeds().count;
  ponds.setDetail(PRESETS.low);
  const low = reeds().count;
  assert.ok(high > 20, `${high} reeds at High`);
  assert.ok(low > 0 && low < high, `Low keeps fewer reeds (${low} < ${high})`);
  const m = new THREE.Matrix4(), p = new THREE.Vector3();
  const list = findPonds(terrain);
  for (let i = 0; i < Math.min(40, high); i++) {
    reeds().getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    const near = list.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < Math.max(q.bbox[2] - q.bbox[0], q.bbox[3] - q.bbox[1]) / 2 + 8);
    assert.ok(near, 'a reed stands at a pond');
  }
  ponds.setDetail({ ...PRESETS.low, pondReeds: 0 });
  assert.equal(ponds.edge.group.visible, false, 'pondReeds 0 hides the edge dressing');
});
