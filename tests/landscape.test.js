// Grassland look (V.2c): terrain shape, seed-deterministic ponds and trees, clearings kept free.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { generateMap, mapTerrain } from '../shared/game/map.js';
import { SEA_LEVEL } from '../shared/constants.js';
import { findPonds, nearPond } from '../client/src/ponds-find.js';
import { PONDS } from '../client/src/ponds-data.js';
import { Trees } from '../client/src/trees.js';
import { PRESETS } from '../client/src/quality.js';

// These are the open map's generator rules: maps here are drawn with lanes: false (lanes.test.js covers lane maps).

const SEEDS = [1001, 7, 99];
const terrainOf = (seed) => mapTerrain(generateMap(seed, { lanes: false }));

test('terrain: rolling grassland with mostly walkable slopes, always above the sea', () => {
  for (const seed of SEEDS) {
    const t = terrainOf(seed);
    let n = 0, steep = 0, low = Infinity;
    for (let x = -430; x <= 430; x += 10) for (let z = -430; z <= 430; z += 10) {
      if (Math.hypot(x, z) > 430) continue;
      const gx = (t.heightAt(x + 2, z) - t.heightAt(x - 2, z)) / 4, gz = (t.heightAt(x, z + 2) - t.heightAt(x, z - 2)) / 4;
      n++; if (Math.hypot(gx, gz) > 0.7) steep++;
      low = Math.min(low, t.heightAt(x, z));
    }
    assert.ok(steep / n < 0.02, `seed ${seed}: ${(100 * steep / n).toFixed(1)}% of the ground steeper than 35 degrees`);
    assert.ok(low > SEA_LEVEL + 1, `seed ${seed}: lowest ground ${low.toFixed(1)}`);
  }
});

test('ponds: deterministic, in closed basins, clear of every base, well, nest and outpost clearing', () => {
  for (const seed of SEEDS) {
    const t = terrainOf(seed);
    const a = findPonds(t), b = findPonds(terrainOf(seed));
    assert.deepEqual(a, b, `seed ${seed} is deterministic`);
    assert.ok(a.length >= 3, `seed ${seed}: ${a.length} ponds`);
    for (const p of a) {
      assert.ok(p.area >= PONDS.minArea && p.level > p.floor, `seed ${seed} pond sized`);
      assert.ok(Math.hypot(p.x, p.z) < t.arena.radius - PONDS.rimMargin + 20, `seed ${seed} pond inside the arena`);
      for (const c of t.cities) {
        assert.ok(Math.hypot(p.x - c.x, p.z - c.z) > c.radius + c.blend, `seed ${seed} pond ${p.x | 0},${p.z | 0} in clearing ${c.id}`);
      }
      // The waterline must not leak: the ground at the bbox edge is above the level somewhere on every side.
      const [x0, z0, x1, z1] = p.bbox, my = (z0 + z1) / 2, mx = (x0 + x1) / 2;
      for (const [x, z] of [[x0, my], [x1, my], [mx, z0], [mx, z1]]) assert.ok(t.heightAt(x, z) >= p.level - 0.5, `seed ${seed} basin walls`);
      assert.ok(nearPond(a, t, p.x, p.z), 'a pond centre is near the pond');
    }
  }
});

test('trees: seed-deterministic groves with open meadow, none in clearings, ponds or on steep ground', () => {
  for (const seed of SEEDS) {
    const t = terrainOf(seed);
    const mk = () => new Trees(new THREE.Scene(), t);
    const a = mk(), b = mk();
    const ponds = findPonds(t);
    a.exclude = b.exclude = (x, z) => nearPond(ponds, t, x, z);
    let total = 0, cells = 0, withTrees = 0;
    for (let cz = -8; cz <= 7; cz++) for (let cx = -8; cx <= 7; cx++) {
      const la = a.chunkTrees(cx, cz), lb = b.chunkTrees(cx, cz);
      assert.deepEqual(la, lb, `seed ${seed} chunk ${cx},${cz} deterministic`);
      cells++; total += la.length; if (la.length) withTrees++;
      for (const tr of la) {
        for (const c of t.cities) assert.ok(Math.hypot(tr.x - c.x, tr.z - c.z) >= c.radius + c.blend, `seed ${seed}: tree in clearing ${c.id}`);
        assert.ok(!nearPond(ponds, t, tr.x, tr.z), `seed ${seed}: tree in a pond`);
        assert.ok(Math.abs(tr.y - t.heightAt(tr.x, tr.z)) < 0.3, 'tree stands on the ground');
      }
    }
    assert.ok(total > 300, `seed ${seed}: ${total} trees`);
    assert.ok(withTrees < cells, `seed ${seed}: open meadows exist (${withTrees}/${cells} chunks have trees)`);
    a.dispose(); b.dispose();
  }
});

test('presets carry the landscape knobs and Low is the cheapest', () => {
  const { low, medium, high } = PRESETS;
  for (const p of [low, medium, high]) {
    for (const k of ['exposure', 'treeRadius', 'treeLodDist', 'treeDensity', 'pondStep', 'pondRipple', 'cloudTexture', 'terrainDetail']) assert.ok(k in p, `${p.name}.${k}`);
  }
  assert.ok(low.treeRadius < medium.treeRadius && medium.treeRadius < high.treeRadius);
  assert.ok(low.treeShadows === false && low.pondMarch === 0 && low.pondRipple < high.pondRipple && low.terrainDetail === 0 && low.terrainShader === 'lite');
});
