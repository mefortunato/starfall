// Daytime sky dome: gradient to a pale haze at the horizon, a sun disc and glow, a soft procedural
// cloud deck (octaves per preset) and K-7's ringed gas giant as a pale ghost. Values come from look-data.js.

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn, uniform, positionLocal, normalize, dot, max, abs, exp, pow, mix, smoothstep,
  clamp, floor, fract, vec2, vec3, vec4, float, int, select, If,
} from 'three/tsl';
import { LOOK } from './look-data.js';
import { getQuality, onQualityChange } from './quality.js';

export const HORIZON = new THREE.Color(LOOK.fog.color);
export const SUN_DIR = new THREE.Vector3(...LOOK.sun.dir).normalize();

const tslHash = Fn(([p]) => {
  const p2 = fract(p.mul(vec2(123.34, 456.21))).toVar();
  p2.addAssign(dot(p2, p2.add(45.32)));
  return fract(p2.x.mul(p2.y));
});

const tslVnoise = Fn(([p]) => {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  return mix(
    mix(tslHash(i), tslHash(i.add(vec2(1, 0))), u.x),
    mix(tslHash(i.add(vec2(0, 1))), tslHash(i.add(vec2(1, 1))), u.x),
    u.y,
  );
});

const tslFbm = (p, uOctaves) => {
  let acc = float(0.0);
  let amp = 0.5;
  let cur = p;
  for (let i = 0; i < 4; i++) {
    acc = acc.add(select(uOctaves.greaterThan(i), tslVnoise(cur).mul(amp), 0.0));
    cur = cur.mul(2.03).add(11.7);
    amp *= 0.5;
  }
  return acc;
};

export function createSky(scene) {
  const root = new THREE.Group();
  const S = LOOK.sky;
  const uOctaves = uniform(Math.max(1, getQuality().cloudOctaves | 0), 'int');
  const uTime = uniform(0);

  const uTop = uniform(new THREE.Color(S.top));
  const uMid = uniform(new THREE.Color(S.mid));
  const uHorizon = uniform(HORIZON);
  const uGround = uniform(new THREE.Color(S.groundColor));
  const uSunDir = uniform(SUN_DIR);
  const uSunColor = uniform(new THREE.Color(S.sunColor));
  const uSunHazeColor = uniform(new THREE.Color(S.sunHazeColor));
  const uSunHazeStrength = uniform(S.sunHazeStrength);
  const uSunStrength = uniform(new THREE.Vector2(S.sunDisc, S.sunGlow));
  const uCloudColor = uniform(new THREE.Color(S.cloudColor));
  const uCloudShade = uniform(new THREE.Color(S.cloudShade));
  const uCloud = uniform(new THREE.Vector4(S.cloudCover, S.cloudSoftness, S.cloudHeight, S.cloudSpeed));

  const skyColorNode = Fn(() => {
    const d = normalize(positionLocal);
    const h = d.y;
    const s = max(dot(d, uSunDir), 0.0);
    const haze = exp(abs(h).negate().mul(8.0));
    const horiz = mix(uHorizon, uSunHazeColor, pow(s, 3.0).mul(uSunHazeStrength).mul(haze));
    const col = mix(horiz, uMid, smoothstep(-0.02, 0.28, h)).toVar();
    col.assign(mix(col, uTop, smoothstep(0.25, 0.85, h)));
    If(h.lessThan(0.0), () => {
      col.assign(mix(horiz, uGround, smoothstep(0.0, -0.35, h)));
    });
    col.addAssign(uSunColor.mul(
      pow(s, 900.0).mul(uSunStrength.x)
        .add(pow(s, 24.0).mul(0.14))
        .add(pow(s, 5.0).mul(uSunStrength.y)),
    ));
    If(h.greaterThan(0.02), () => {
      const cloudUv = d.xz.div(h.add(uCloud.z)).mul(1.6).add(vec2(uTime.mul(uCloud.w), 0.0));
      const n = tslFbm(cloudUv, uOctaves);
      const c = smoothstep(float(1.0).sub(uCloud.x), float(1.0).sub(uCloud.x).add(uCloud.y), n)
        .mul(smoothstep(0.02, 0.22, h));
      const lit = clamp(tslFbm(cloudUv.add(uSunDir.xz.mul(0.15)), uOctaves).sub(n).add(0.55), 0.0, 1.0);
      const cLit = uCloudColor.add(uSunColor.mul(pow(s, 6.0).mul(0.32)));
      col.assign(mix(col, mix(uCloudShade, cLit, lit), c.mul(0.92)));
    });
    return vec4(col, 1.0);
  })();

  const domeMat = new MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  domeMat.colorNode = skyColorNode;

  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), domeMat);
  dome.renderOrder = -2;
  root.add(dome);

  // Gas giant with a ring, made from a procedural banded texture.
  const canvas = document.createElement('canvas');
  canvas.width = 16; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const bands = ['#7b5fb8', '#a17ed6', '#6a4aa0', '#c79bd9', '#8a6cc4', '#5a3f91', '#b58fd8'];
  for (let y = 0; y < 256; y += 8) {
    ctx.fillStyle = bands[(y * 7 + (y >> 4)) % bands.length];
    ctx.fillRect(0, y, 16, 8 + (y % 3) * 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const planet = new THREE.Group();
  planet.add(new THREE.Mesh(
    new THREE.SphereGeometry(110, 48, 32),
    new THREE.MeshBasicMaterial({ map: tex, fog: false, color: S.planet.tint, transparent: true, opacity: S.planet.opacity, depthWrite: false }),
  ));
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(150, 235, 96),
    new THREE.MeshBasicMaterial({ color: '#f1e6f0', transparent: true, opacity: S.planet.opacity * 0.4, side: THREE.DoubleSide, fog: false, depthWrite: false }),
  );
  ring.rotation.x = Math.PI / 2 - 0.25;
  planet.add(ring);
  planet.position.set(...S.planet.position);
  planet.rotation.z = 0.35;
  root.add(planet);

  const unsub = onQualityChange((q) => {
    const o = Math.max(1, q.cloudOctaves | 0);
    if (uOctaves.value !== o) uOctaves.value = o;
  });
  scene.add(root);
  return {
    dispose() { unsub(); },
    // The sky stays centred on the camera so it always looks infinitely far away.
    update(camera, t = 0) { root.position.copy(camera.position); uTime.value = t; },
  };
}

/**
 * Lightweight HDR sky scene for PMREMGenerator IBL baking (V.3): matches LOOK.sky + ground bounce
 * with an HDR sun lobe so PBR metals and armour catch crisp speculars without external HDRI files.
 */
export function createSkyEnvScene() {
  const S = LOOK.sky;
  const I = LOOK.lighting.ibl;
  const envScene = new THREE.Scene();

  const uTop = uniform(new THREE.Color(S.top));
  const uMid = uniform(new THREE.Color(S.mid));
  const uHorizon = uniform(HORIZON);
  const uGround = uniform(new THREE.Color(S.groundColor));
  const uSunDir = uniform(SUN_DIR);
  const uSunColor = uniform(new THREE.Color(S.sunColor));
  const uSunHazeColor = uniform(new THREE.Color(S.sunHazeColor));
  const uSunHazeStrength = uniform(S.sunHazeStrength);

  const envColorNode = Fn(() => {
    const d = normalize(positionLocal);
    const h = d.y;
    const s = max(dot(d, uSunDir), 0.0);
    const haze = exp(abs(h).negate().mul(8.0));
    const horiz = mix(uHorizon, uSunHazeColor, pow(s, 3.0).mul(uSunHazeStrength).mul(haze));
    const col = mix(horiz, uMid, smoothstep(-0.02, 0.28, h)).toVar();
    col.assign(mix(col, uTop, smoothstep(0.25, 0.85, h)));
    If(h.lessThan(0.0), () => {
      col.assign(mix(horiz, uGround, smoothstep(0.0, -0.35, h)));
    });
    col.addAssign(uSunColor.mul(pow(s, I.sunPower).mul(I.sunGlow).add(pow(s, 12.0).mul(0.35))));
    return vec4(col, 1.0);
  })();

  const envMat = new MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  envMat.colorNode = envColorNode;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), envMat);
  envScene.add(dome);
  return envScene;
}
