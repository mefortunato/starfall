// V.5 structure PBR textures and triplanar trim/roughness/normal shader patch.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { PRESETS } from '../client/src/quality.js';
import { STRUCTURE_TEXTURES, TRIM_STYLES, TRIM_TUNING } from '../client/src/structure-trim-data.js';
import { applyTrim, loadStructureTextures, structurePbrConfig, trimStyleOf } from '../client/src/structure-trim.js';

test('all 4 structure PBR texture files exist on disk and are non-empty PNGs', () => {
  for (const [key, url] of Object.entries(STRUCTURE_TEXTURES)) {
    const filePath = path.resolve('client/public', url.replace(/^\//, ''));
    assert.ok(existsSync(filePath), `missing texture ${key}: ${filePath}`);
    assert.ok(statSync(filePath).size > 10000, `texture ${key} is unexpectedly small`);
  }
});

test('loadStructureTextures returns cached linear RepeatWrapping textures in Node', () => {
  const a = loadStructureTextures();
  const b = loadStructureTextures();
  assert.equal(a, b);
  for (const k of ['aurexNormal', 'aurexRough', 'unboundNormal', 'unboundRough']) {
    assert.ok(a[k]?.isTexture, `${k} is a THREE.Texture`);
    assert.equal(a[k].wrapS, THREE.RepeatWrapping);
    assert.equal(a[k].wrapT, THREE.RepeatWrapping);
    assert.equal(a[k].colorSpace, THREE.NoColorSpace);
  }
});

test('structurePbrConfig disables PBR on Low and scales with trimDetail on Medium/High', () => {
  const low = structurePbrConfig('aurexHull', PRESETS.low.trimDetail);
  assert.equal(low.pbrActive, false);
  assert.equal(low.normalStrength, 0);
  assert.equal(low.roughMix, 0);

  const subNoise = structurePbrConfig('unboundPlate', TRIM_TUNING.noiseAt * 0.5);
  assert.equal(subNoise.active, true);
  assert.equal(subNoise.pbrActive, false);

  const med = structurePbrConfig('unboundPlate', PRESETS.medium.trimDetail);
  const high = structurePbrConfig('unboundPlate', PRESETS.high.trimDetail);
  assert.equal(med.pbrActive, true);
  assert.equal(high.pbrActive, true);
  assert.ok(high.normalStrength >= med.normalStrength);
  assert.ok(high.roughMix >= med.roughMix);
});

test('applyTrim injects PBR roughness and triplanar normal hooks and binds texture uniforms', () => {
  for (const styleName of Object.keys(TRIM_STYLES)) {
    const m = new THREE.MeshStandardMaterial({ color: '#cccccc' });
    applyTrim(m, styleName);
    assert.equal(trimStyleOf(m), styleName);
    assert.equal(m.userData.trimPbr, TRIM_STYLES[styleName].texPack);

    const shader = {
      uniforms: {},
      vertexShader: '#include <common>\nvoid main(){#include <begin_vertex>\n}',
      fragmentShader: '#include <common>\nvoid main(){#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n}',
    };
    m.onBeforeCompile(shader);
    assert.ok(shader.uniforms.uTrim, 'binds uTrim');
    assert.ok(shader.uniforms.uStructNormal?.value?.isTexture, 'binds uStructNormal texture');
    assert.ok(shader.uniforms.uStructRough?.value?.isTexture, 'binds uStructRough texture');
    assert.ok(shader.vertexShader.includes('vTrimViewX'), 'injects view basis in vertex shader');
    assert.ok(shader.fragmentShader.includes('trimTriplanar'), 'injects triplanar helper');
    assert.ok(shader.fragmentShader.includes('roughnessFactor = mix'), 'modulates roughnessFactor');
    assert.ok(shader.fragmentShader.includes('normal = normalize(normal + viewPerturb)'), 'perturbs view normal');
    m.dispose();
  }
});
