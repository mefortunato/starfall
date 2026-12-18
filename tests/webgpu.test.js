// V.7 WebGPU renderer & TSL material tests.

import test from 'node:test';
import assert from 'node:assert/strict';
import { rendererBackend, applyToRenderer, PRESETS } from '../client/src/quality.js';
import { makeVfxMaterials } from '../client/src/vfx-materials.js';
import { surfaceMaterial, vegMaterial } from '../client/src/props.js';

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
