// Q.6 vegetation kit: pure logic (seeded variant choice, LOD selection, range fade), the data module, that placement is
// seed-deterministic and carries the seeded variant pick, and that the shipped model file is a valid, small glTF holding
// every model the data names.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { generateMap, mapTerrain } from '../shared/game/map.js';
import { Trees } from '../client/src/trees.js';
import { Flora } from '../client/src/flora.js';
import { VEGETATION, kitModels, kitKind, kitSource } from '../client/src/vegetation-data.js';
import { pickWeighted, lodFor, rangeFade, isBush } from '../client/src/vegetation-logic.js';
import { PRESETS } from '../client/src/quality.js';

const terrainOf = (seed) => mapTerrain(generateMap(seed));

test('pickWeighted: deterministic, in range, follows the weights', () => {
  const list = [{ weight: 1 }, { weight: 3 }, { weight: 0.5 }];
  assert.equal(pickWeighted(list, 0), 0);
  assert.equal(pickWeighted(list, 0.3), 1);
  assert.equal(pickWeighted(list, 0.999999), 2);
  assert.equal(pickWeighted(list, 1), 2, 'u = 1 does not overflow');
  assert.equal(pickWeighted(list, -1), 0);
  const counts = [0, 0, 0];
  for (let i = 0; i < 4500; i++) counts[pickWeighted(list, (i + 0.5) / 4500)]++;
  assert.deepEqual(counts.map((c) => Math.round(c / 100)), [10, 30, 5]); // 1 : 3 : 0.5 of 4500
  assert.equal(pickWeighted(list, 0.37), pickWeighted(list, 0.37));
  assert.equal(pickWeighted([{ name: 'a' }, { name: 'b' }], 0.6), 1, 'missing weight counts as 1');
});

test('lodFor: full detail inside the preset distance, the far level beyond, stepped levels, single-LOD models stay at 0', () => {
  assert.equal(lodFor(49 ** 2, 50), 0);
  assert.equal(lodFor(50 ** 2, 50), 1);
  assert.equal(lodFor(900 ** 2, 50), 1);
  assert.equal(lodFor(900 ** 2, 50, 1), 0);
  assert.equal(lodFor(900 ** 2, 50, 3), 1, 'no step given: a second switch distance never comes');
  assert.equal(lodFor(49 ** 2, 50, 3, 2.4), 0);
  assert.equal(lodFor(60 ** 2, 50, 3, 2.4), 1);
  assert.equal(lodFor(119 ** 2, 50, 3, 2.4), 1);
  assert.equal(lodFor(121 ** 2, 50, 3, 2.4), 2);
  assert.equal(lodFor(5000 ** 2, 50, 3, 2.4), 2, 'capped at the last level');
});

test('rangeFade: 1 up to the fade start, 0 at the radius, monotone between', () => {
  assert.equal(rangeFade(10, 100, 0.7), 1);
  assert.equal(rangeFade(70, 100, 0.7), 1);
  assert.equal(rangeFade(100, 100, 0.7), 0);
  assert.equal(rangeFade(130, 100, 0.7), 0);
  let prev = 1;
  for (let d = 70; d <= 100; d += 3) { const f = rangeFade(d, 100, 0.7); assert.ok(f <= prev + 1e-9); prev = f; }
});

test('isBush: seeded share', () => {
  let n = 0;
  for (let i = 0; i < 1000; i++) if (isBush((i + 0.5) / 1000, VEGETATION.bushShare)) n++;
  assert.ok(Math.abs(n / 1000 - VEGETATION.bushShare) < 0.01);
});

test('data: every entry names a model, weights and scales are positive, kinds resolve, LOD counts and ratios exist', () => {
  const lists = [...Object.values(VEGETATION.species), VEGETATION.cover, VEGETATION.bushes, VEGETATION.flowers, VEGETATION.boulders, VEGETATION.pebbles, VEGETATION.propRocks];
  for (const list of lists) {
    assert.ok(list.length > 0);
    for (const e of list) { assert.match(e.name, /^[A-Za-z0-9_]+$/); assert.ok(e.scale > 0 && e.weight > 0); }
  }
  for (const name of kitModels()) {
    const kind = kitKind(name), levels = VEGETATION.lods[kind];
    assert.ok(levels >= 1, name);
    const r = VEGETATION.build.ratio[kind] ?? VEGETATION.build.ratio.default;
    assert.ok(r.solid.length >= levels && r.leaf.length >= levels, `${kind}: a triangle ratio per LOD level`);
  }
  assert.deepEqual(Object.keys(VEGETATION.species), ['broadleaf', 'conifer', 'snag'], 'one list per species of trees-data.js');
  for (const p of Object.values(PRESETS)) assert.ok(p.treeLodDist > 0 && p.treeRadius >= 0 && p.floraRadius >= 0);
});

test('placement stays seed-deterministic and carries the seeded variant picks', () => {
  const t = terrainOf(7);
  const scene = new THREE.Scene();
  const a = new Trees(scene, t), b = new Trees(scene, t), fa = new Flora(scene, t), fb = new Flora(scene, t);
  for (let cz = -3; cz <= 2; cz++) for (let cx = -3; cx <= 2; cx++) {
    const la = a.chunkTrees(cx, cz);
    assert.deepEqual(la, b.chunkTrees(cx, cz));
    assert.deepEqual(fa.chunkItems(cx, cz), fb.chunkItems(cx, cz));
    for (const tr of la) {
      assert.ok(tr.pick >= 0 && tr.pick < 1);
      const list = VEGETATION.species[['broadleaf', 'conifer', 'snag'][tr.kind]];
      const i = pickWeighted(list, tr.pick);
      assert.ok(i >= 0 && i < list.length);
    }
    for (const it of fa.chunkItems(cx, cz)) assert.ok(it.pick >= 0 && it.pick < 1 && it.bush >= 0 && it.bush < 1);
  }
  const c = terrainOf(8);
  assert.notDeepEqual(new Trees(scene, c).chunkTrees(0, 0).map((x) => x.x), a.chunkTrees(0, 0).map((x) => x.x), 'a different seed gives different trees');
});

test('the shipped model file is small, a valid GLB and holds every model with its LOD nodes', () => {
  const file = new URL('../client/public/models/nature-kit.glb', import.meta.url);
  const buf = fs.readFileSync(file);
  assert.ok(buf.length < 3 * 1024 * 1024, `nature-kit.glb is ${buf.length} bytes`);
  assert.equal(buf.readUInt32LE(0), 0x46546c67, 'glTF magic');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const names = new Set(json.nodes.map((n) => n.name));
  for (const name of kitModels()) {
    assert.ok(names.has(name), `${name} is in the file`);
    for (let l = 1; l < VEGETATION.lods[kitKind(name)]; l++) assert.ok(names.has(`${name}_lod${l}`), `${name}_lod${l} is in the file`);
  }
  assert.ok(json.extensionsUsed.includes('EXT_meshopt_compression'));
});

test('Q.6b mapping: Ultimate pack families per species, no palms, MegaKit leftovers named, sources resolve', () => {
  const fam = (list) => [...new Set(list.map((e) => e.name.replace(/_.*$/, '')))].sort();
  assert.deepEqual(fam(VEGETATION.species.broadleaf), ['BirchTree', 'MapleTree', 'NormalTree'], 'meadow and forest broadleaf: Normal, Birch, Maple');
  assert.deepEqual(fam(VEGETATION.species.conifer), ['PineTree'], 'conifers are Pine');
  assert.deepEqual(fam(VEGETATION.species.snag), ['DeadTree'], 'snags are Dead trees');
  assert.ok(!kitModels().some((n) => /^Palm/i.test(n)), 'no biome of this map suits palms');
  assert.ok(VEGETATION.species.broadleaf.find((e) => e.name.startsWith('Maple')).weight < Math.min(...VEGETATION.species.broadleaf.filter((e) => !e.name.startsWith('Maple')).map((e) => e.weight)), 'red maples stay accents');
  assert.match(VEGETATION.cover[0].name, /^Grass/, 'cover[0] sits under every flower patch: a plain grass');
  const names = new Set(kitModels());
  for (const m of VEGETATION.megakit) { assert.ok(names.has(m), `${m} is used`); assert.equal(kitSource(m), 'megakit'); }
  const ultimate = [...names].filter((n) => kitSource(n) === 'ultimate');
  assert.ok(ultimate.length > VEGETATION.megakit.length, 'most models come from the Ultimate pack');
  for (const n of ultimate) assert.match(n, /^(Birch|Maple|Normal|Pine|Dead)Tree_\d+$|^(Bush|Grass|Plant|Flower|Rock)[A-Za-z0-9_]*$/, `${n} is an Ultimate pack model name`);
});

test('Q.6b picks: every variant of every list is reachable and the picks are stable', () => {
  for (const list of [...Object.values(VEGETATION.species), VEGETATION.cover, VEGETATION.bushes, VEGETATION.boulders, VEGETATION.pebbles]) {
    const seen = new Set();
    for (let i = 0; i < 2000; i++) seen.add(pickWeighted(list, (i + 0.5) / 2000));
    assert.equal(seen.size, list.length, 'each entry can be picked');
  }
  const t = terrainOf(7), scene = new THREE.Scene();
  const trees = new Trees(scene, t);
  const kinds = new Set();
  for (let cz = -4; cz <= 3; cz++) for (let cx = -4; cx <= 3; cx++) for (const tr of trees.chunkTrees(cx, cz)) kinds.add(tr.kind);
  assert.deepEqual([...kinds].sort(), [0, 1, 2], 'a seeded map grows all three species');
});

test('Q.6b the glb: every model has UVs and a texture, LOD triangle counts fall and stay under the caps', () => {
  const buf = fs.readFileSync(new URL('../client/public/models/nature-kit.glb', import.meta.url));
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  const node = (n) => json.nodes.find((x) => x.name === n);
  const tris = (n) => (json.meshes[node(n).mesh].primitives.reduce((a, p) => a + json.accessors[p.indices].count, 0)) / 3;
  for (const name of kitModels()) {
    const kind = kitKind(name), levels = VEGETATION.lods[kind];
    for (const p of json.meshes[node(name).mesh].primitives) {
      assert.ok(p.attributes.TEXCOORD_0 !== undefined, `${name} has UVs`);
      const mat = json.materials[p.material];
      assert.ok(mat.pbrMetallicRoughness.baseColorTexture, `${name} / ${mat.name} is textured`);
    }
    const cap = VEGETATION.build.cap[kind];
    let prev = Infinity;
    for (let l = 0; l < levels; l++) {
      const n = tris(l === 0 ? name : `${name}_lod${l}`);
      assert.ok(n > 0 && n <= prev, `${name} LOD${l} (${n}) is not heavier than LOD${l - 1}`);
      if (cap && kitSource(name) === 'ultimate') assert.ok(n <= cap[l] * 1.05 + 12, `${name} LOD${l}: ${n} triangles over the cap ${cap[l]}`);
      prev = n;
    }
  }
  assert.ok(buf.length < 1024 * 1024, 'the kit stays under 1 MB');
});
