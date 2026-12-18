// V.3 lighting config, IBL sky scene, and preset mapping (client/src/lighting.js, look-data.js, sky.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS } from '../client/src/quality.js';
import { LOOK } from '../client/src/look-data.js';
import { lightingConfigForPreset } from '../client/src/lighting.js';
import { createSkyEnvScene } from '../client/src/sky.js';

test('lightingConfigForPreset disables IBL and CSM on Low, enables them on Medium and High', () => {
  const low = lightingConfigForPreset(PRESETS.low, 'soldier');
  assert.equal(low.ibl, false);
  assert.equal(low.iblIntensity, 0);
  assert.equal(low.shadows, false);
  assert.equal(low.useCsm, false);
  assert.equal(low.cascades, 0);
  assert.equal(low.hemiIntensity, LOOK.hemisphere.intensity);

  const med = lightingConfigForPreset(PRESETS.medium, 'soldier');
  assert.equal(med.ibl, true);
  assert.ok(med.iblIntensity > 0);
  assert.equal(med.shadows, true);
  assert.equal(med.useCsm, true);
  assert.equal(med.cascades, 2);
  assert.equal(med.maxFar, LOOK.lighting.csm.maxFarSoldier);
  assert.ok(med.hemiIntensity < LOOK.hemisphere.intensity, 'hemisphere fill trims down when IBL is active');

  const high = lightingConfigForPreset(PRESETS.high, 'commander');
  assert.equal(high.ibl, true);
  assert.equal(high.useCsm, true);
  assert.equal(high.cascades, 3);
  assert.equal(high.maxFar, LOOK.lighting.csm.maxFarCommander);
  assert.ok(high.maxFar > med.maxFar);
});

test('lightingConfigForPreset falls back to single shadow light when cascades is 1', () => {
  const single = lightingConfigForPreset({ ...PRESETS.medium, cascades: 1 }, 'soldier');
  assert.equal(single.shadows, true);
  assert.equal(single.useCsm, false);
  assert.equal(single.cascades, 1);
});

test('createSkyEnvScene builds a valid single-dome HDR scene for PMREM IBL', () => {
  const envScene = createSkyEnvScene();
  assert.equal(envScene.children.length, 1);
  const dome = envScene.children[0];
  assert.ok(dome.isMesh);
  assert.ok(dome.material.isNodeMaterial);
  assert.ok(dome.material.colorNode);
  assert.ok(LOOK.lighting.ibl.sunGlow > 1, 'HDR sun lobe exceeds 1.0 for specular highlights');
  dome.geometry.dispose();
  dome.material.dispose();
});
