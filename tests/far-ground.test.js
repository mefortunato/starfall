// The land beyond the loaded chunks (world.js buildBackdrop) and its cheap material on Low.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTerrainMaterial, farGroundMaterial, setTerrainDetail } from '../client/src/terrain-material.js';
import { World } from '../client/src/world.js';

test('far ground is cheap with the lite shader and the terrain itself otherwise', () => {
  const mat = createTerrainMaterial();
  assert.equal(farGroundMaterial(mat), mat);
  setTerrainDetail(mat, 0, 'lite');
  assert.notEqual(farGroundMaterial(mat), mat);
  setTerrainDetail(mat, 1, 'full');
  assert.equal(farGroundMaterial(mat), mat);
});

test('far ground: the tiles cover every quad once, less those under the loaded chunks', () => {
  const groundGeometry = World.prototype.groundGeometry;
  const w = Object.assign(Object.create(World.prototype), {
    scene: new THREE.Scene(), groundMat: createTerrainMaterial(), viewRadius: 1,
    terrain: { arena: { radius: 300 }, heightAt: (x, z) => Math.sin(x * 0.02) * 5 + z * 0.01, weights: () => ({ wastes: 0, plains: 1, high: 0 }) },
    groundColors: { colorAt: (x, z, h, s, out) => { out[0] = out[1] = out[2] = 0.5; } }, groundGeometry,
  });
  w.buildBackdrop();
  const count = () => w.backdrop.tiles.reduce((n, t) => n + t.mesh.geometry.drawRange.count, 0);
  const { n, S } = w.backdrop;
  w.clipBackdrop(0, 0);
  assert.equal(count(), (n * n - ((3 * 64) / S) ** 2) * 6);
  w.clipBackdrop(1000, 1000);     // nothing loaded over it
  assert.equal(count(), n * n * 6);
  const seen = new Set();
  for (const { mesh } of w.backdrop.tiles) for (let i = 0; i < mesh.geometry.drawRange.count; i += 3) seen.add([0, 1, 2].map((k) => mesh.geometry.index.array[i + k]).join());
  assert.equal(seen.size, n * n * 2, 'no triangle twice');
  assert.ok(w.backdrop.tiles.every(({ mesh }) => mesh.geometry.boundingSphere.radius < w.backdrop.R), 'tiles can be culled');
});
