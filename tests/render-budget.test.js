// Pure parts of the render budget (client/src/render-budget.js, actor-lod.js) and the preset fields it reads.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { lodTier, clampTier, clusterDecimate, RollingStats, BUDGET_TUNING } from '../client/src/render-budget.js';
import { bakeVertexColored, mergeByKey } from '../client/src/actor-lod.js';
import { PRESETS, QUALITY_NAMES } from '../client/src/quality.js';

test('lodTier picks the tier by distance', () => {
  const th = [10, 30];
  assert.equal(lodTier(0, th), 0);
  assert.equal(lodTier(9.9, th), 0);
  assert.equal(lodTier(10, th), 1);
  assert.equal(lodTier(29, th), 1);
  assert.equal(lodTier(30, th), 2);
  assert.equal(lodTier(500, th), 2);
});

test('lodTier hysteresis keeps the previous tier near a boundary only', () => {
  const th = [10, 30];
  assert.equal(lodTier(10.3, th, 0), 0, 'just past the edge: stay');
  assert.equal(lodTier(11.5, th, 0), 1, 'well past the edge: switch');
  assert.equal(lodTier(9.8, th, 1), 1, 'just inside: stay');
  assert.equal(lodTier(8, th, 1), 0);
  assert.equal(lodTier(100, th, 0), 2, 'never skips back over a whole tier');
});

test('clampTier respects the preset floor and the last tier', () => {
  assert.equal(clampTier(0, 1, 2), 1);
  assert.equal(clampTier(2, 1, 2), 2);
  assert.equal(clampTier(5, 0, 2), 2);
});

/** A UV sphere with skin data, to stand in for a character mesh. */
function skinnedSphere(w = 48, h = 32) {
  const g = new THREE.SphereGeometry(1, w, h);
  const n = g.attributes.position.count;
  const idx = new Uint16Array(n * 4), wt = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { idx[i * 4] = i % 3; wt[i * 4] = 1; }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(wt, 4));
  return g;
}

test('clusterDecimate cuts triangles and keeps every attribute valid', () => {
  const src = skinnedSphere();
  const out = clusterDecimate(src, 8);
  const tris = out.index.count / 3;
  assert.ok(tris > 20, `still a shape (${tris})`);
  assert.ok(tris < src.index.count / 3 / 4, 'far fewer triangles');
  const n = out.attributes.position.count;
  for (const name of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) assert.equal(out.attributes[name].count, n, name);
  for (let i = 0; i < out.index.count; i++) assert.ok(out.index.array[i] < n, 'indices in range');
  for (let i = 0; i < n; i++) assert.equal(out.attributes.skinWeight.array[i * 4], 1, 'skin weights copied, not averaged');
  assert.equal(src.index.count / 3, 48 * 32 * 2 - 48 * 2, 'source untouched');
});

test('clusterDecimate keeps the overall size and is deterministic', () => {
  const src = skinnedSphere();
  const a = clusterDecimate(src, 16), b = clusterDecimate(src, 16);
  assert.deepEqual(Array.from(a.index.array), Array.from(b.index.array));
  a.computeBoundingBox();
  const size = a.boundingBox.getSize(new THREE.Vector3());
  for (const v of [size.x, size.y, size.z]) assert.ok(v > 1.6 && v <= 2.01, `extent ${v}`);
});

test('clusterDecimate handles non-indexed input and drops collapsed triangles', () => {
  const src = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  const out = clusterDecimate(src, 2);
  assert.ok(out.index.count >= 3 && out.index.count / 3 <= 12 + 12);
  const flat = new THREE.BufferGeometry();
  flat.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.001, 0, 0, 0, 0.001, 0, 5, 5, 5], 3));
  assert.equal(clusterDecimate(flat, 4).index.count, 0, 'a triangle inside one cell collapses away');
});

test('RollingStats averages over its window', () => {
  const s = new RollingStats(3);
  for (const [c, t] of [[10, 100], [20, 200], [30, 300], [40, 400]]) s.push(c, t);
  assert.equal(s.avgCalls, 30);
  assert.equal(s.avgTris, 300);
  assert.equal(s.maxCalls, 40);
});

test('bakeVertexColored merges parts into one coloured geometry', () => {
  const root = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: '#ff0000' });
  const glow = new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#00ff00', emissiveIntensity: 2 });
  const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), red); a.position.set(0, 1, 0);
  const b = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), glow); b.position.set(3, 0, 0);
  root.add(a, b);
  const g = bakeVertexColored(root);
  assert.ok(g.attributes.color && g.attributes.position.count === g.attributes.color.count);
  g.computeBoundingBox();
  assert.ok(g.boundingBox.max.x > 3 && g.boundingBox.max.y >= 1.5, 'parts keep their pose');
  const skipped = bakeVertexColored(root, { skip: (m) => m === b });
  assert.ok(skipped.attributes.position.count < g.attributes.position.count);
});

test('mergeByKey leaves one mesh per key', () => {
  const root = new THREE.Group();
  const m1 = new THREE.MeshBasicMaterial(), m2 = new THREE.MeshBasicMaterial();
  for (let i = 0; i < 5; i++) { const o = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), i < 3 ? m1 : m2); o.userData.role = i < 3 ? 'a' : 'b'; o.position.x = i; root.add(o); }
  const merged = mergeByKey(root, (o) => o.userData.role);
  assert.equal(merged.length, 2);
  assert.equal(root.children.length, 2);
  assert.equal(root.children.find((c) => c.userData.role === 'a').material, m1);
});

test('every preset carries the render-budget fields, and they scale sensibly', () => {
  const numeric = ['terrainNearSegments', 'terrainNearRadius', 'charLodMin', 'actorFullRange', 'actorFullMax', 'actorFarRange', 'actorFarCommander', 'propRadius', 'structureLodDist', 'shadowExtent', 'exposure', 'sunIntensity', 'hemiIntensity', 'rimIntensity', 'fogDensity', 'bloomThreshold'];
  for (const name of QUALITY_NAMES) {
    const p = PRESETS[name];
    for (const f of numeric) assert.equal(typeof p[f], 'number', `${name}.${f}`);
    assert.ok(['flat', 'blend', 'full'].includes(p.terrainDetail), `${name}.terrainDetail`);
    assert.ok(['off', 'blob'].includes(p.contactShadows));
    assert.equal(p.charLodDist.length, 2);
    assert.ok(p.charLodDist[0] < p.charLodDist[1]);
    assert.equal(p.charLodRes.length, 3);
    assert.equal(p.charLodRes[0], 0);
    assert.ok(p.charLodRes[1] > p.charLodRes[2] && p.charLodRes[2] > 0);
    assert.equal(64 % p.terrainNearSegments, 0);
    assert.ok(p.terrainNearSegments >= p.terrainSegments);
    assert.ok(p.actorFarRange < p.actorFarCommander);
  }
  const [l, m, h] = QUALITY_NAMES.map((n) => PRESETS[n]);
  for (const f of ['actorFullRange', 'actorFullMax', 'actorFarRange', 'shadowExtent', 'terrainNearSegments', 'propRadius', 'structureLodDist']) assert.ok(l[f] <= m[f] && m[f] <= h[f], f);
  assert.ok(l.charLodMin >= 1, 'Low never draws the full-detail soldier mesh');
  assert.ok(BUDGET_TUNING.lodHysteresis > 0 && BUDGET_TUNING.lodHysteresis < 0.5);
});
