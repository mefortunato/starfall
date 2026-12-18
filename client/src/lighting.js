// Scene lighting (V.3): HemisphereLight + PMREM image-based lighting (IBL) from the K-7 sky
// dome + Cascaded Shadow Maps (CSM) for Medium/High presets, falling back to a single
// DirectionalLight on Low. Pure config helpers live at the top for Node unit tests.

import * as THREE from 'three';
import { PMREMGenerator as WebGPUPMREMGenerator } from 'three/webgpu';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { CSMShadowNode } from 'three/examples/jsm/csm/CSMShadowNode.js';
import { LOOK } from './look-data.js';
import { createSkyEnvScene, SUN_DIR } from './sky.js';
import { getQuality, QUALITY_TUNING } from './quality.js';

/** Pure config derived from a quality preset and view mode ('soldier' | 'commander'). */
export function lightingConfigForPreset(preset, mode = 'soldier') {
  const shadows = Boolean(preset?.shadows);
  const cascades = shadows ? Math.max(1, (preset?.cascades ?? 1) | 0) : 0;
  const useCsm = shadows && cascades > 1;
  const C = LOOK.lighting.csm;
  return {
    ibl: Boolean(preset?.ibl),
    iblIntensity: preset?.ibl ? LOOK.lighting.ibl.intensity : 0,
    hemiIntensity: LOOK.hemisphere.intensity * (preset?.ibl ? LOOK.lighting.ibl.hemiScaleWithIbl : 1),
    shadows,
    useCsm,
    cascades,
    shadowMapSize: preset?.shadowMapSize ?? 1024,
    shadowType: preset?.shadowType ?? 'pcf',
    shadowExtent: preset?.shadowExtent ?? 55,
    maxFar: mode === 'commander' ? C.maxFarCommander : C.maxFarSoldier,
  };
}

function isLitMaterial(mat) {
  return Boolean(mat && (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial || mat.isMeshLambertMaterial || mat.isMeshPhongMaterial));
}

export function createLighting({ scene, camera, renderer }) {
  const hemi = new THREE.HemisphereLight(LOOK.hemisphere.sky, LOOK.hemisphere.ground, LOOK.hemisphere.intensity);
  scene.add(hemi);

  // Single directional sun used when shadows are off or cascades <= 1 (Low preset).
  const singleSun = new THREE.DirectionalLight(LOOK.sun.color, LOOK.sun.intensity);
  singleSun.castShadow = false;
  singleSun.shadow.bias = -0.0005;
  singleSun.shadow.normalBias = 0.05;
  Object.assign(singleSun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 320 });
  scene.add(singleSun, singleSun.target);

  const isWebGPU = Boolean(renderer?.isWebGPURenderer);

  // IBL state (baked lazily once on first preset with ibl: true).
  let pmrem = null;
  let envRT = null;

  function ensureIbl() {
    if (envRT) return envRT.texture;
    try {
      pmrem = isWebGPU ? new WebGPUPMREMGenerator(renderer) : new THREE.PMREMGenerator(renderer);
      if (!isWebGPU) pmrem.compileEquirectangularShader();
      const envScene = createSkyEnvScene();
      envRT = pmrem.fromScene(envScene, 0.04);
      envScene.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      return envRT.texture;
    } catch (e) {
      console.warn('IBL bake failed, continuing without environment map', e);
      return null;
    }
  }

  // CSM state & safe onBeforeCompile chaining (WebGLRenderer) or CSMShadowNode (WebGPURenderer).
  let csm = null;
  let csmNode = null;
  let csmKey = '';
  let currentMode = 'soldier';
  let currentPreset = getQuality();
  let csmWired = new WeakSet();
  const origOnBeforeCompile = new WeakMap();
  let frameCount = 0;

  function wireMaterial(mat) {
    if (isWebGPU || !csm || !isLitMaterial(mat) || csmWired.has(mat)) return;
    csmWired.add(mat);
    const orig = origOnBeforeCompile.has(mat) ? origOnBeforeCompile.get(mat) : mat.onBeforeCompile;
    origOnBeforeCompile.set(mat, orig);
    csm.setupMaterial(mat);
    const csmCompile = mat.onBeforeCompile;
    if (orig) {
      mat.onBeforeCompile = function (shader, r) {
        orig.call(this, shader, r);
        csmCompile.call(this, shader, r);
      };
    }
    mat.needsUpdate = true;
  }

  function syncMaterials() {
    if (isWebGPU || !csm) return;
    scene.traverse((o) => {
      if (!o.material) return;
      if (Array.isArray(o.material)) {
        for (const m of o.material) wireMaterial(m);
      } else {
        wireMaterial(o.material);
      }
    });
  }

  function teardownCsm() {
    if (csmNode) {
      singleSun.shadow.shadowNode = null;
      csmNode.dispose?.();
      csmNode = null;
      csmKey = '';
    }
    if (!csm) return;
    const prevShaders = csm.shaders;
    prevShaders.forEach((_shader, mat) => {
      const orig = origOnBeforeCompile.get(mat);
      if (orig) mat.onBeforeCompile = orig;
      else delete mat.onBeforeCompile;
      if (mat.defines) {
        delete mat.defines.USE_CSM;
        delete mat.defines.CSM_CASCADES;
        delete mat.defines.CSM_FADE;
      }
      mat.needsUpdate = true;
    });
    csm.remove();
    csm.dispose();
    csm = null;
    csmKey = '';
    csmWired = new WeakSet();
  }

  function buildCsm(cfg) {
    teardownCsm();
    const C = LOOK.lighting.csm;
    const radius = QUALITY_TUNING.shadowRadius[cfg.shadowType] ?? 1;
    if (isWebGPU) {
      csmNode = new CSMShadowNode(singleSun, {
        cascades: cfg.cascades,
        maxFar: cfg.maxFar,
        mode: C.mode,
        lightMargin: C.lightMargin,
      });
      csmNode.fade = C.fade;
      singleSun.visible = true;
      singleSun.castShadow = true;
      singleSun.shadow.bias = C.bias;
      singleSun.shadow.normalBias = C.normalBias;
      singleSun.shadow.radius = radius;
      singleSun.shadow.camera.near = 1;
      singleSun.shadow.camera.far = cfg.maxFar + C.lightMargin * 2;
      if (singleSun.shadow.mapSize.x !== cfg.shadowMapSize) {
        singleSun.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
        singleSun.shadow.map?.dispose();
        singleSun.shadow.map = null;
      }
      singleSun.shadow.shadowNode = csmNode;
      csmKey = `${cfg.cascades}|${cfg.shadowMapSize}|${cfg.shadowType}`;
      return;
    }
    const lightDir = SUN_DIR.clone().negate(); // CSM expects light travel direction (from sun toward ground)
    csm = new CSM({
      maxFar: cfg.maxFar,
      cascades: cfg.cascades,
      mode: C.mode,
      parent: scene,
      shadowMapSize: cfg.shadowMapSize,
      lightDirection: lightDir,
      lightIntensity: LOOK.sun.intensity,
      lightNear: 1,
      lightFar: cfg.maxFar + C.lightMargin * 2,
      lightMargin: C.lightMargin,
      shadowBias: C.bias,
      camera,
    });
    csm.fade = C.fade;
    for (const light of csm.lights) {
      light.color.set(LOOK.sun.color);
      light.shadow.normalBias = C.normalBias;
      light.shadow.radius = radius;
    }
    csmKey = `${cfg.cascades}|${cfg.shadowMapSize}|${cfg.shadowType}`;
    syncMaterials();
  }

  function setQuality(preset = getQuality(), mode = currentMode) {
    currentPreset = preset;
    currentMode = mode;
    const cfg = lightingConfigForPreset(preset, mode);

    hemi.intensity = cfg.hemiIntensity;

    if (cfg.ibl) {
      const tex = ensureIbl();
      scene.environment = tex;
      scene.environmentIntensity = tex ? cfg.iblIntensity : 0;
    } else {
      scene.environment = null;
      scene.environmentIntensity = 0;
    }

    if (cfg.useCsm) {
      if (!isWebGPU) {
        singleSun.visible = false;
        singleSun.castShadow = false;
      }
      const key = `${cfg.cascades}|${cfg.shadowMapSize}|${cfg.shadowType}`;
      if ((!csm && !csmNode) || key !== csmKey) {
        buildCsm(cfg);
      } else if (csm && csm.maxFar !== cfg.maxFar) {
        csm.maxFar = cfg.maxFar;
        csm.updateFrustums();
      } else if (csmNode && csmNode.maxFar !== cfg.maxFar) {
        csmNode.maxFar = cfg.maxFar;
        if (csmNode.mainFrustum) csmNode.updateFrustums();
      }
    } else {
      teardownCsm();
      singleSun.visible = true;
      singleSun.castShadow = cfg.shadows;
      if (singleSun.shadow) {
        singleSun.shadow.bias = -0.0005;
        singleSun.shadow.normalBias = 0.05;
        singleSun.shadow.radius = QUALITY_TUNING.shadowRadius[cfg.shadowType] ?? 1;
        const e = cfg.shadowExtent;
        const cam = singleSun.shadow.camera;
        if (cam.right !== e) {
          Object.assign(cam, { left: -e, right: e, top: e, bottom: -e });
          cam.updateProjectionMatrix();
        }
        if (singleSun.shadow.mapSize.x !== cfg.shadowMapSize) {
          singleSun.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
          singleSun.shadow.map?.dispose();
          singleSun.shadow.map = null;
        }
      }
    }
  }

  function update(focusPos, mode = currentMode) {
    if (mode !== currentMode) {
      currentMode = mode;
      const activeCsm = csm || csmNode;
      if (activeCsm) {
        const cfg = lightingConfigForPreset(currentPreset, mode);
        if (activeCsm.maxFar !== cfg.maxFar) {
          activeCsm.maxFar = cfg.maxFar;
          if (csm || csmNode?.mainFrustum) activeCsm.updateFrustums();
        }
      }
    }
    if (csm) {
      if ((frameCount++ & 15) === 0) syncMaterials();
      csm.update();
    } else if (focusPos) {
      singleSun.position.copy(focusPos).addScaledVector(SUN_DIR, 160);
      singleSun.target.position.copy(focusPos);
    }
  }

  function dispose() {
    teardownCsm();
    scene.environment = null;
    scene.environmentIntensity = 0;
    envRT?.dispose();
    envRT = null;
    pmrem?.dispose();
    pmrem = null;
    scene.remove(hemi, singleSun, singleSun.target);
  }

  setQuality(currentPreset, currentMode);

  return {
    hemi,
    get sun() { return csm?.lights?.[0] || singleSun; },
    get csm() { return csm || csmNode; },
    setQuality,
    syncMaterials,
    update,
    dispose,
  };
}
