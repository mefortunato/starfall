// Terrain chunk geometry, region colours and the lighting helpers (client/src/terrain-look.js, look.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Terrain } from '../shared/terrain.js';
import { CHUNK_SIZE } from '../shared/constants.js';
import { chunkArrays, terrainColor, TERRAIN_LOOK } from '../client/src/terrain-look.js';
import { rimDirection, LOOK } from '../client/src/look.js';
import { SUN_DIR } from '../client/src/sky.js';

const T = new Terrain(1234);

test('chunkArrays: vertex counts, index range and unit normals', () => {
  const seg = 8;
  const a = chunkArrays(T, 0, 0, CHUNK_SIZE, seg);
  const n = seg + 1;
  assert.equal(a.vertexCount, n * n + 4 * n, 'grid plus four skirt rows');
  assert.equal(a.positions.length, a.vertexCount * 3);
  assert.equal(a.indices.length, seg * seg * 6 + 4 * seg * 6);
  for (const i of a.indices) assert.ok(i < a.vertexCount);
  for (let v = 0; v < a.vertexCount; v++) {
    const l = Math.hypot(a.normals[v * 3], a.normals[v * 3 + 1], a.normals[v * 3 + 2]);
    assert.ok(Math.abs(l - 1) < 1e-4, `normal ${v} length ${l}`);
    assert.ok(a.normals[v * 3 + 1] > 0, 'normals point up');
  }
});

test('chunkArrays: heights match the terrain and chunk borders line up', () => {
  const a = chunkArrays(T, 0, 0, CHUNK_SIZE, 16, { skirt: 0 });
  const b = chunkArrays(T, CHUNK_SIZE, 0, CHUNK_SIZE, 16, { skirt: 0 });
  const n = 17;
  for (let j = 0; j < n; j++) {
    const east = a.positions[(j * n + n - 1) * 3 + 1], west = b.positions[(j * n) * 3 + 1];
    assert.equal(east, west, 'shared edge has identical heights');
    // normals on the shared edge come from the same height samples too
    assert.ok(Math.abs(a.normals[(j * n + n - 1) * 3 + 1] - b.normals[(j * n) * 3 + 1]) < 1e-6);
  }
  const k = (5 * n + 7) * 3;
  assert.ok(Math.abs(a.positions[k + 1] - T.heightAt(a.positions[k], a.positions[k + 2])) < 1e-3);
  assert.equal(a.vertexCount, n * n, 'no skirt vertices when skirt is 0');
});

test('chunkArrays: skirts hang below the rim and are deterministic', () => {
  const a = chunkArrays(T, 64, 64, CHUNK_SIZE, 8), b = chunkArrays(T, 64, 64, CHUNK_SIZE, 8);
  assert.deepEqual(Array.from(a.positions), Array.from(b.positions));
  const n = 9, base = n * n;
  for (let i = 0; i < n; i++) {
    assert.ok(Math.abs(a.positions[(base + i) * 3 + 1] - (a.positions[i * 3 + 1] - TERRAIN_LOOK.skirt)) < 1e-4);
  }
});

test('terrainColor stays finite and in a sane linear range everywhere', () => {
  const out = [0, 0, 0];
  let lumMin = Infinity, lumMax = -Infinity;
  for (let x = -600; x <= 600; x += 37) {
    for (let z = -600; z <= 600; z += 41) {
      const h = T.heightAt(x, z);
      terrainColor(T, x, z, h, Math.min(1, Math.abs(Math.sin(x * z)) ), out);
      for (const c of out) assert.ok(Number.isFinite(c) && c >= 0 && c <= 1.2, `colour ${out} at ${x},${z}`);
      const lum = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
      lumMin = Math.min(lumMin, lum); lumMax = Math.max(lumMax, lum);
    }
  }
  assert.ok(lumMax < 0.75, `ground albedo stays below effects (max ${lumMax.toFixed(2)})`);
  assert.ok(lumMax - lumMin > 0.15, 'regions differ in value');
});

test('regions get different colours: wastes warm, plains cool', () => {
  const out = [0, 0, 0];
  let warm = null, cool = null;
  for (let x = -3000; x <= 3000 && !(warm && cool); x += 97) {
    const w = T.weights(x, 0);
    if (!warm && w.wastes > 0.95) { terrainColor(T, x, 0, 8, 0.05, out); warm = [...out]; }
    if (!cool && w.plains > 0.95) { terrainColor(T, x, 0, 8, 0.05, out); cool = [...out]; }
  }
  assert.ok(warm && cool, 'found both regions on this seed');
  assert.ok(warm[0] > warm[2] * 1.5, 'wastes: red over blue');
  assert.ok(cool[2] >= cool[0] * 0.9, 'plains: blue is not below red');
});

test('rim light comes from the side opposite the sun and stays above the horizon', () => {
  const d = rimDirection(SUN_DIR);
  assert.ok(Math.abs(d.length() - 1) < 1e-6);
  assert.ok(d.x * SUN_DIR.x + d.z * SUN_DIR.z < 0, 'horizontally opposite the sun');
  assert.ok(d.y > 0);
  assert.ok(SUN_DIR.y > 0.25 && SUN_DIR.y < 0.5, 'sun is low: golden hour');
  assert.ok(LOOK.contact.opacity.withoutShadows > LOOK.contact.opacity.withShadows, 'blobs are stronger when there are no real shadows');
});
