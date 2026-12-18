// V.4 splatted triplanar PBR terrain material tests (client/src/terrain-material.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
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

test('createTerrainMaterial wires PBR texture uniforms, biome attribute, and setTerrainDetail', () => {
  const mat = createTerrainMaterial();
  assert.ok(mat.isMeshStandardMaterial);
  assert.equal(mat.vertexColors, true);
  const u = mat.userData.uniforms;
  for (const key of ['uGrassAlbedo', 'uGrassNormal', 'uDirtAlbedo', 'uDirtNormal', 'uRockAlbedo', 'uRockNormal', 'uRoughTex']) {
    assert.ok(u[key]?.value?.isTexture, `uniform ${key} should hold a Texture`);
  }
  assert.equal(u.uDetail.value, 1);
  setTerrainDetail(mat, 0.7);
  assert.equal(u.uDetail.value, 0.7);

  // Verify shader compile hook injects biome splatting, triplanar sampling, roughness, and fog
  const mockShader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>',
  };
  mat.onBeforeCompile(mockShader);
  assert.match(mockShader.vertexShader, /attribute vec3 biome;/);
  assert.match(mockShader.vertexShader, /varying vec3 vBiome;/);
  assert.match(mockShader.fragmentShader, /sfTriplanar/);
  assert.match(mockShader.fragmentShader, /sfTriplanarNormal/);
  assert.match(mockShader.fragmentShader, /roughnessFactor = clamp\(sfRoughness/);
  assert.match(mockShader.fragmentShader, /uFogTex/);
  assert.ok(TERRAIN_LOOK.normalStrength > 0);
  mat.dispose();
});
