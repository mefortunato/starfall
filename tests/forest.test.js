// The forest: where trees and shrubs stand (forest-plan.js), the shipped kit files, the ground map and the ponds of lane maps.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { generateMap, mapTerrain } from '../shared/game/map.js';
import { CHUNK_SIZE } from '../shared/constants.js';
import { ForestPlan, KINDS } from '../client/src/forest-plan.js';
import { FOREST } from '../client/src/forest-data.js';
import { TREES } from '../client/src/trees-data.js';
import { readForest } from '../client/src/forest-kit.js';
import { Trees } from '../client/src/trees.js';
import { Flora } from '../client/src/flora.js';
import { GroundMap } from '../client/src/ground-map.js';
import { GROUND_MAP } from '../client/src/ground-data.js';
import { findPonds } from '../client/src/ponds-find.js';
import { waveTexture } from '../client/src/ponds.js';
import { pickWeighted, valueNoise } from '../client/src/vegetation-logic.js';
import { PLANTS } from '../tools/vegetation/forest-recipe.mjs';
import { PRESETS } from '../client/src/quality.js';

const terrainOf = (seed, opts) => mapTerrain(generateMap(seed, opts));
const all = (plan, what = 'chunkTrees') => { const [a, b] = plan.span(), out = []; for (let z = a; z <= b; z++) for (let x = a; x <= b; x++) out.push(...plan[what](x, z)); return out; };
const bin = (name) => { const b = fs.readFileSync(new URL(`../client/public/models/${name}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

test('pickWeighted: deterministic, in range, follows the weights', () => {
  const list = [{ weight: 1 }, { weight: 3 }, { weight: 0.5 }];
  assert.deepEqual([0, 0.3, 0.999999, 1, -1].map((u) => pickWeighted(list, u)), [0, 1, 2, 2, 0]);
  const counts = [0, 0, 0];
  for (let i = 0; i < 4500; i++) counts[pickWeighted(list, (i + 0.5) / 4500)]++;
  assert.deepEqual(counts.map((c) => Math.round(c / 100)), [10, 30, 5]);
  assert.equal(pickWeighted([{ name: 'a' }, { name: 'b' }], 0.6), 1, 'missing weight counts as 1');
});

test('lane maps: closed woodland on the highland, open lanes, nothing on the cliffs or in clearings', () => {
  for (const seed of [1001, 1007]) {
    const t = terrainOf(seed), trees = all(new ForestPlan(t));
    const high = trees.filter((x) => t.wallDepth(x.x, x.z) > 0), low = trees.filter((x) => t.wallDepth(x.x, x.z) <= 0);
    assert.ok(high.length > 3000 && high.length < 16000, `seed ${seed}: ${high.length} highland trees`);
    let lane = 0, land = 0;
    for (let x = -500; x <= 500; x += 8) for (let z = -500; z <= 500; z += 8) if (Math.hypot(x, z) < 500) { land++; if (t.wallDepth(x, z) <= 0) lane++; }
    assert.ok(low.length / lane < 0.35 * (high.length / (land - lane)), `seed ${seed}: the lanes stay open (${low.length} trees)`);
    for (const x of trees) {
      const d = t.wallDepth(x.x, x.z);
      assert.ok(d >= FOREST.highland.from || d <= -TREES.laneEdge, 'no trunk on a cliff');
      for (const c of t.cities) assert.ok(Math.hypot(x.x - c.x, x.z - c.z) >= c.radius + c.blend, `no trunk in clearing ${c.id}`);
    }
    assert.deepEqual([...new Set(trees.map((x) => x.kind))].sort(), [0, 1, 2]);
    assert.ok(all(new ForestPlan(t), 'chunkBushes').length > 500);
  }
});

test('the plan is the same for every client of a seed and differs between seeds', () => {
  const t = terrainOf(7), a = new ForestPlan(t), b = new ForestPlan(terrainOf(7)), scene = new THREE.Scene(), fa = new Flora(scene, t), fb = new Flora(scene, t);
  for (let z = -2; z <= 1; z++) for (let x = -2; x <= 1; x++) {
    assert.deepEqual(a.chunkTrees(x, z), b.chunkTrees(x, z));
    assert.deepEqual(a.chunkBushes(x, z), b.chunkBushes(x, z));
    assert.deepEqual(fa.chunkItems(x, z), fb.chunkItems(x, z));
    for (const tr of a.chunkTrees(x, z)) assert.ok(Math.floor(tr.x / CHUNK_SIZE) === x && tr.pick >= 0 && tr.pick < 1);
  }
  assert.notDeepEqual(all(new ForestPlan(terrainOf(8))).slice(0, 5), all(a).slice(0, 5));
});

test('without the kit (Node, a failed load) the built-in trees are drawn', () => {
  const trees = new Trees(new THREE.Scene(), terrainOf(7));
  trees.update(new THREE.Vector3(0, 10, 0), 1);
  assert.ok(trees.stats().total > 50);
  trees.dispose();
});

test('every plant the data names is in the shipped models, sound and light', () => {
  const forest = readForest(bin('forest.bin')), under = readForest(bin('undergrowth.bin'));
  for (const k of KINDS) for (const e of FOREST.mix[k]) assert.ok(forest[e.name] && !forest[e.name].bush, e.name);
  assert.deepEqual(FOREST.sheet, Object.keys(PLANTS).filter((n) => !PLANTS[n].bush), 'the far sheet holds the trees in the order they were baked');
  for (const e of FOREST.bushes.list) assert.ok(forest[e.name]?.bush, e.name);
  for (const list of Object.values(FOREST.under).filter(Array.isArray)) for (const e of list) assert.ok(under[e.name], e.name);
  for (const [name, p] of Object.entries({ ...forest, ...under })) {
    assert.ok(p.height > 0 && p.scale > 0 && p.lods.length === 2, name);
    const [a, b] = p.lods.map((l) => l.index.length / 3);
    assert.ok(b > 0 && a >= b && a <= 6500 && b <= 2400, `${name}: ${a} / ${b} triangles`);
    for (const l of p.lods) {
      const n = l.position.length / 4;
      assert.ok(l.index.every((i) => i < n) && l.wood <= l.index.length && l.uv.length === n * 2 && l.color.length === n * 4, `${name} arrays`);
    }
  }
});

test('the forest files stay small', () => {
  const size = (f) => fs.statSync(new URL(`../client/public/${f}`, import.meta.url)).size / 1024;
  const low = ['model', 'leafHalf', 'leafNormal', 'farHalf', 'farNormalHalf', 'bark', 'under', 'underLeaf', 'rock', 'rockNormal'].reduce((s, k) => s + size(FOREST.files[k]), 0);
  assert.ok(low < 7 * 1024, `${low | 0} KB on Low`);
});

test('ground map: canopy over trees, water level only around ponds', () => {
  const t = terrainOf(1001), plan = new ForestPlan(t), trees = all(plan).filter((x) => x.kind !== 2), ponds = findPonds(t), map = new GroundMap(trees, ponds);
  assert.ok(trees.slice(0, 200).every((x) => Math.hypot(x.x, x.z) > 630 || map.coverAt(x.x, x.z) > 0.3));
  assert.equal(map.coverAt(5000, 0), 0);
  const N = map.size, at = (v) => Math.floor(((v + map.reach) / (map.reach * 2)) * N), d = map.texture.image.data, level = (x, z) => THREE.DataUtils.fromHalfFloat(d[(at(z) * N + at(x)) * 4 + 2]);
  for (const p of ponds) assert.ok(Math.abs(level(p.x, p.z) - p.level) < 0.05);
  assert.equal(level(600, 600), GROUND_MAP.dry);
  map.dispose();
});

test('lane maps have water, lane ponds first, all of it off the cliffs', () => {
  for (const seed of [1001, 1002, 1003, 1004, 1005]) {
    const t = terrainOf(seed), ponds = findPonds(t);
    assert.ok(ponds.length >= 3, `seed ${seed}: ${ponds.length} ponds`);
    const inLane = ponds.map((p) => t.wallDepth(p.x, p.z) < 0);
    assert.ok(inLane[0], `seed ${seed}: water where people walk`);
    for (const p of ponds) for (const c of t.cities) assert.ok(Math.hypot(p.x - c.x, p.z - c.z) > c.radius + c.blend);
  }
});

test('the wave map tiles and is the same every time', () => {
  const a = waveTexture(64).image.data, b = waveTexture(64).image.data;
  assert.deepEqual(a, b);
  let seam = 0, inner = 0;
  for (let y = 0; y < 64; y++) { seam += Math.abs(a[y * 256] - a[y * 256 + 63 * 4]); inner += Math.abs(a[y * 256 + 4] - a[y * 256]); }
  assert.ok(seam < inner * 2.5, 'no jump where the tile repeats');
});

test('presets: Low draws the least', () => {
  const { low, medium, high } = PRESETS;
  for (const k of ['treeRadius', 'treeLodDist', 'treeCardDist', 'bushRadius', 'pondMarch', 'floraRadius']) assert.ok(low[k] <= medium[k] && medium[k] <= high[k], k);
  for (const p of [low, medium, high]) assert.ok(['half', 'full'].includes(p.forestTexture) && ['half', 'full'].includes(p.cloudTexture));
});

test('thicket noise is seeded, smooth and stays within 0..1', () => {
  for (let i = 0; i < 400; i++) {
    const x = i * 0.173 - 30, z = i * 0.311 - 50, v = valueNoise(x, z, 9);
    assert.ok(v >= 0 && v <= 1);
    assert.equal(v, valueNoise(x, z, 9));
    assert.ok(Math.abs(v - valueNoise(x + 0.01, z, 9)) < 0.05);
  }
  assert.notEqual(valueNoise(3.4, 1.2, 9), valueNoise(3.4, 1.2, 10));
});
