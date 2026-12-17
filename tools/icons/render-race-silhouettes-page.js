// Browser-side renderer for G.3 race silhouettes (invoked by tools/icons/render-race-silhouettes.mjs).
// Instantiates QCharacter for each race (terran, graven, lumen, kestrel) in a clean bodysuit
// idle pose, applies a holographic Fresnel rim-lit shader, and exports WebP silhouettes.

import * as THREE from 'three';
import { QCharacter } from '../../client/src/q-character.js';

const RACES = ['terran', 'graven', 'lumen', 'kestrel'];
const WIDTH = 400;
const HEIGHT = 520;

function makeHoloMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: new THREE.Color('#38f2ff') },
      uCore: { value: new THREE.Color('#0c2838') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vWorldPos;
      #include <common>
      #include <skinning_pars_vertex>
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
        vViewPos = -mvPosition.xyz;
        vNormalView = normalize(normalMatrix * objectNormal);
        vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uCore;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vWorldPos;
      void main() {
        vec3 n = normalize(vNormalView);
        vec3 v = normalize(vViewPos);
        float ndotv = clamp(abs(dot(n, v)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 1.85);
        float scan = 0.9 + 0.1 * sin(vWorldPos.y * 90.0);
        vec3 col = mix(uCore, uColor, fresnel * 0.95 + 0.12) * scan;
        float alpha = clamp(0.42 + fresnel * 0.56, 0.0, 0.98);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

async function waitForQ(ch) {
  for (let i = 0; i < 400; i++) {
    if (ch.q) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out loading QCharacter for ${ch.race?.id}`);
}

export async function renderRaceSilhouettes() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(WIDTH, HEIGHT, false);
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(28, WIDTH / HEIGHT, 0.1, 50);
  const holoMat = makeHoloMaterial();
  const out = {};

  for (const race of RACES) {
    const ch = new QCharacter(race, '#38f2ff', race, {
      worn: {},
      prefs: { body: 'male', helm: 'closed' },
    });
    scene.add(ch.group);
    await waitForQ(ch);

    // Step animation once so the skeleton settles into the relaxed standing idle pose.
    ch.animate(0.016, 0, 0, 0, { x: 0, z: 0 }, false, false);
    if (ch.q?.mixer) ch.q.mixer.update(0.2);

    ch.group.traverse((o) => {
      if (o.isSprite) {
        o.visible = false;
        return;
      }
      if (!o.isMesh) return;
      if (['eyes', 'brow', 'hair'].includes(o.userData.qrole)) {
        o.visible = false;
        return;
      }
      o.material = holoMat;
    });
    ch.group.updateMatrixWorld(true);

    const box = new THREE.Box3();
    ch.group.traverse((o) => {
      if (o.isMesh && o.visible) box.expandByObject(o);
    });
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    const fovRad = THREE.MathUtils.degToRad(cam.fov);
    const distY = (size.y * 0.56) / Math.tan(fovRad / 2);
    const distX = (size.x * 0.62) / (Math.tan(fovRad / 2) * cam.aspect);
    const dist = Math.max(distY, distX);

    cam.position.set(center.x, center.y + size.y * 0.02, center.z + dist);
    cam.lookAt(center);
    cam.updateMatrixWorld(true);

    renderer.render(scene, cam);
    out[race] = renderer.domElement.toDataURL('image/webp', 0.92);

    scene.remove(ch.group);
    ch.dispose?.();
  }

  renderer.dispose();
  return out;
}

window.renderRaceSilhouettes = renderRaceSilhouettes;
