// V.7 WebGPU renderer & TSL material tests.

import * as THREE from 'three';
import test from 'node:test';
import assert from 'node:assert/strict';
import { rendererBackend, applyToRenderer, PRESETS } from '../client/src/quality.js';
import { makeVfxMaterials } from '../client/src/vfx-materials.js';
import { surfaceMaterial, vegMaterial } from '../client/src/props.js';
import camps from '../client/src/systems/camps.js';

test('rendererBackend distinguishes WebGPU and WebGL2 fallback backends', () => {
  assert.equal(rendererBackend({ backend: { isWebGPUBackend: true } }), 'WebGPU');
  assert.equal(rendererBackend({ backend: { isWebGLBackend: true } }), 'WebGL2');
  assert.equal(rendererBackend({ isWebGPURenderer: true }), 'WebGPU');
  assert.equal(rendererBackend(null), 'WebGL2');
});

test('applyToRenderer works on WebGPURenderer-shaped objects without getContext()', () => {
  let ratio = 1;
  let size = [0, 0];
  const mockRenderer = {
    isWebGPURenderer: true,
    antialias: true,
    toneMappingExposure: 1,
    shadowMap: { enabled: false, type: 0, needsUpdate: false },
    getPixelRatio: () => ratio,
    setPixelRatio: (r) => { ratio = r; },
    setSize: (w, h) => { size = [w, h]; },
  };
  globalThis.innerWidth = 1280;
  globalThis.innerHeight = 720;
  applyToRenderer(mockRenderer, PRESETS.high);
  assert.equal(mockRenderer.toneMappingExposure, PRESETS.high.exposure);
  assert.equal(mockRenderer.shadowMap.enabled, PRESETS.high.shadows);
  assert.ok(Array.isArray(size));
});

test('makeVfxMaterials produces TSL NodeMaterials for all 5 VFX pools', () => {
  const uTime = { value: 0 };
  const mats = makeVfxMaterials(uTime);
  for (const key of ['glow', 'smoke', 'streak', 'ring', 'decal']) {
    const m = mats[key];
    assert.ok(m.isNodeMaterial, `${key} is a NodeMaterial`);
    assert.ok(m.vertexNode, `${key} has TSL vertexNode`);
    assert.ok(m.colorNode, `${key} has TSL colorNode`);
    assert.ok(m.opacityNode, `${key} has TSL opacityNode`);
    m.dispose();
  }
});

test('props surfaceMaterial and vegMaterial produce TSL NodeMaterials', () => {
  const surf = surfaceMaterial({ space: 'world' });
  assert.ok(surf.isNodeMaterial);
  assert.ok(surf.colorNode);
  surf.dispose();

  const veg = vegMaterial({ speed: 2.2, amount: 0.08 });
  assert.ok(veg.isNodeMaterial);
  assert.ok(veg.positionNode);
  assert.ok(veg.userData.uTime?.isNode);
  veg.dispose();
});

test('camps frame() creates per-camp aura NodeMaterials with working uniforms', () => {
  const scene = new THREE.Scene();
  const ents = new Map([
    [101, { x: 20, y: 0, z: 20, shown: true }],
    [102, { x: 40, y: 0, z: 40, shown: true }],
  ]);
  const sys = camps({
    scene,
    camera: { position: new THREE.Vector3(0, 2, 0) },
    systems: [{ id: 'aliens', debug: { ents } }],
  });
  sys.onWelcome({
    camps: [
      { id: 'c0', x: 20, z: 20, n: 4, a: 4, b: 101 },
      { id: 'c1', x: 40, z: 40, n: 4, a: 1, b: 102 },
    ],
  });
  sys.frame();
  const root = scene.getObjectByName('camps');
  assert.equal(root.children.length, 2);
  const [m0, m1] = root.children;
  assert.notEqual(m0.material, m1.material);
  assert.ok(m0.material.userData.uniforms.uTime.value >= 0);
  assert.notEqual(m0.material.userData.uniforms.uAlpha.value, m1.material.userData.uniforms.uAlpha.value);
  sys.dispose();
});

/** Every node reachable from `root` (TSL graphs are DAGs of Node objects), not descending into `stop` nodes. */
function nodesOf(root, stop = []) {
  const seen = new Set();
  const walk = (n) => {
    if (!n?.isNode || seen.has(n) || stop.includes(n)) return;
    seen.add(n);
    for (const c of n.getChildren()) walk(c);
  };
  walk(root);
  return seen;
}

test('wind sway reads height from the raw geometry, not the instance-transformed positionLocal', async () => {
  // Under NodeMaterial the instance matrix is applied before positionNode, so positionLocal.y there is the terrain
  // height of the instance: sway scaled by it threw grass, reeds and trees around as the camera moved.
  const { positionGeometry, positionLocal, positionWorld } = await import('three/tsl');
  const m = vegMaterial({ speed: 2.2, amount: 0.08 });
  assert.ok(nodesOf(m.positionNode, [positionLocal, positionWorld]).has(positionGeometry), 'sway height comes from positionGeometry');
  m.dispose();
});

test('materials that read vertexColor() themselves keep vertexColors off (no double multiply)', () => {
  const surf = surfaceMaterial({ space: 'world' });
  assert.equal(surf.vertexColors, false);
  surf.dispose();
});
