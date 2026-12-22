// V.4 splatted triplanar PBR terrain material tests (client/src/terrain-material.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { setCurrentStack, stack } from 'three/tsl';
import { PRESETS } from '../client/src/quality.js';
import {
  TERRAIN_LOOK,
  TERRAIN_TEXTURES,
  terrainShaderConfig,
  createTerrainMaterial,
  setTerrainDetail,
} from '../client/src/terrain-material.js';

const PUBLIC_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../client/public');

test('all PBR terrain texture assets exist and are non-empty', () => {
  const files = Object.values(TERRAIN_TEXTURES);
  assert.equal(files.length, 7);
  for (const rel of files) {
    const abs = path.join(PUBLIC_DIR, rel.replace(/^\//, ''));
    assert.ok(existsSync(abs), `missing texture ${rel}`);
    assert.ok(statSync(abs).size > 1024, `texture ${rel} is unexpectedly small`);
  }
});

test('terrainShaderConfig respects quality preset terrainDetail', () => {
  const low = terrainShaderConfig(PRESETS.low.terrainDetail);
  assert.equal(low.detail, 0);
  assert.equal(low.useDetailNormals, false);
  assert.equal(low.normalStrength, 0);

  const med = terrainShaderConfig(PRESETS.medium.terrainDetail);
  assert.equal(med.useDetailNormals, true);
  assert.ok(med.normalStrength > 0);

  const high = terrainShaderConfig(PRESETS.high.terrainDetail);
  assert.equal(high.useDetailNormals, true);
  assert.ok(high.normalStrength > med.normalStrength);
});

test('createTerrainMaterial wires PBR texture uniforms, TSL nodes, and setTerrainDetail', () => {
  const mat = createTerrainMaterial();
  assert.ok(mat.isMeshStandardMaterial);
  assert.ok(mat.isNodeMaterial);
  // colorNode reads the vertex colour itself; NodeMaterial must not multiply it in again.
  assert.equal(mat.vertexColors, false);
  const u = mat.userData.uniforms;
  for (const key of ['uGrassAlbedo', 'uGrassNormal', 'uDirtAlbedo', 'uDirtNormal', 'uRockAlbedo', 'uRockNormal', 'uRoughTex']) {
    assert.ok(u[key]?.value?.isTexture, `uniform ${key} should hold a Texture`);
  }
  assert.equal(u.uDetail.value, 1);
  setTerrainDetail(mat, 0.7);
  assert.equal(u.uDetail.value, 0.7);

  assert.ok(mat.colorNode, 'attaches TSL colorNode');
  assert.ok(mat.roughnessNode, 'attaches TSL roughnessNode');
  assert.ok(mat.normalNode, 'attaches TSL normalNode');
  assert.ok(TERRAIN_LOOK.normalStrength > 0);
  mat.dispose();
});

test('Low uses the lite terrain shader; setTerrainDetail swaps variants and only recompiles on a change', () => {
  assert.equal(PRESETS.low.terrainShader, 'lite');
  assert.equal(PRESETS.medium.terrainShader, 'full');
  assert.equal(PRESETS.high.terrainShader, 'full');
  const mat = createTerrainMaterial();
  const { full, lite } = mat.userData.shaders;
  assert.equal(mat.userData.shader, 'full');
  assert.equal(mat.colorNode, full.colorNode);

  const v0 = mat.version;
  setTerrainDetail(mat, PRESETS.low.terrainDetail, 'lite');
  assert.equal(mat.colorNode, lite.colorNode);
  assert.equal(mat.roughnessNode, lite.roughnessNode);
  assert.equal(mat.normalNode, null, 'lite has no detail normals');
  assert.ok(mat.version > v0, 'switching recompiles');

  const v1 = mat.version;
  setTerrainDetail(mat, 0, 'lite');
  assert.equal(mat.version, v1, 'the same variant again does not recompile');
  setTerrainDetail(mat, 0.5); // no variant: keeps the current one
  assert.equal(mat.userData.shader, 'lite');

  setTerrainDetail(mat, 1, 'full');
  assert.equal(mat.normalNode, full.normalNode);
  setTerrainDetail(mat, 1, 'nonsense');
  assert.equal(mat.userData.shader, 'full');
  mat.dispose();
});

test('both shader variants build: every node function body runs (the Low preset once drew black ground from a stale name)', () => {
  const { shaders } = createTerrainMaterial().userData;
  let ran = 0;
  for (const name of ['lite', 'full']) {
    for (const [slot, node] of Object.entries(shaders[name])) {
      if (!node) continue;
      // Fn(() => ...)() holds its body until the renderer builds the shader; run every body it wraps here.
      node.traverse((n) => {
        const body = n.shaderNode?.jsFunc;
        if (!body || body.length) return;
        setCurrentStack(stack());   // If() and assign() need one, as during a real build
        try { assert.ok(body(), `${name}.${slot} returns a node`); ran++; } finally { setCurrentStack(null); }
      });
    }
  }
  assert.ok(ran >= 3, `ran ${ran} node functions`);
});
