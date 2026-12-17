// Daytime sky dome: gradient to a pale haze at the horizon, a sun disc and glow, a soft procedural
// cloud deck (octaves per preset) and K-7's ringed gas giant as a pale ghost. Values come from look-data.js.

import * as THREE from 'three';
import { LOOK } from './look-data.js';
import { getQuality, onQualityChange } from './quality.js';

export const HORIZON = new THREE.Color(LOOK.fog.color);
export const SUN_DIR = new THREE.Vector3(...LOOK.sun.dir).normalize();

export function createSky(scene) {
  const root = new THREE.Group();
  const S = LOOK.sky;
  const octaves = Math.max(1, getQuality().cloudOctaves | 0);

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      defines: { CLOUD_OCTAVES: octaves },
      uniforms: {
        top: { value: new THREE.Color(S.top) },
        mid: { value: new THREE.Color(S.mid) },
        horizon: { value: HORIZON },
        groundColor: { value: new THREE.Color(S.groundColor) },
        sunDir: { value: SUN_DIR },
        sunColor: { value: new THREE.Color(S.sunColor) },
        sunHazeColor: { value: new THREE.Color(S.sunHazeColor) },
        sunHazeStrength: { value: S.sunHazeStrength },
        sunStrength: { value: new THREE.Vector2(S.sunDisc, S.sunGlow) },
        cloudColor: { value: new THREE.Color(S.cloudColor) },
        cloudShade: { value: new THREE.Color(S.cloudShade) },
        cloud: { value: new THREE.Vector4(S.cloudCover, S.cloudSoftness, S.cloudHeight, S.cloudSpeed) },
        time: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top, mid, horizon, groundColor, sunDir, sunColor, sunHazeColor, cloudColor, cloudShade;
        uniform vec2 sunStrength;
        uniform float sunHazeStrength;
        uniform vec4 cloud; // cover, softness, height of the layer, drift speed
        uniform float time;
        varying vec3 vDir;
        float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        float fbm(vec2 p) {
          float a = 0.5, s = 0.0;
          for (int i = 0; i < CLOUD_OCTAVES; i++) { s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; }
          return s;
        }
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          float s = max(dot(d, sunDir), 0.0);
          // Warm Mie scatter along the horizon in the sun's direction.
          float haze = exp(-abs(h) * 8.0);
          vec3 horiz = mix(horizon, sunHazeColor, pow(s, 3.0) * sunHazeStrength * haze);
          vec3 col = mix(horiz, mid, smoothstep(-0.02, 0.28, h));
          col = mix(col, top, smoothstep(0.25, 0.85, h));
          if (h < 0.0) col = mix(horiz, groundColor, smoothstep(0.0, -0.35, h));
          col += sunColor * (pow(s, 900.0) * sunStrength.x + pow(s, 24.0) * 0.14 + pow(s, 5.0) * sunStrength.y);
          // Cloud deck projected on a plane above the viewer, fading into the haze at the horizon.
          if (h > 0.02) {
            vec2 uv = d.xz / (h + cloud.z) * 1.6 + vec2(time * cloud.w, 0.0);
            float n = fbm(uv);
            float c = smoothstep(1.0 - cloud.x, 1.0 - cloud.x + cloud.y, n);
            c *= smoothstep(0.02, 0.22, h);
            float lit = clamp(fbm(uv + sunDir.xz * 0.15) - n + 0.55, 0.0, 1.0);
            vec3 cLit = cloudColor + sunColor * (pow(s, 6.0) * 0.32);
            col = mix(col, mix(cloudShade, cLit, lit), c * 0.92);
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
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
    if (dome.material.defines.CLOUD_OCTAVES !== o) { dome.material.defines.CLOUD_OCTAVES = o; dome.material.needsUpdate = true; }
  });
  scene.add(root);
  return {
    dispose() { unsub(); },
    // The sky stays centred on the camera so it always looks infinitely far away.
    update(camera, t = 0) { root.position.copy(camera.position); dome.material.uniforms.time.value = t; },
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
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(10, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(S.top) },
        mid: { value: new THREE.Color(S.mid) },
        horizon: { value: HORIZON },
        groundColor: { value: new THREE.Color(S.groundColor) },
        sunDir: { value: SUN_DIR },
        sunColor: { value: new THREE.Color(S.sunColor) },
        sunHazeColor: { value: new THREE.Color(S.sunHazeColor) },
        sunHazeStrength: { value: S.sunHazeStrength },
        sunGlow: { value: I.sunGlow },
        sunPower: { value: I.sunPower },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 top, mid, horizon, groundColor, sunDir, sunColor, sunHazeColor;
        uniform float sunHazeStrength, sunGlow, sunPower;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          float s = max(dot(d, sunDir), 0.0);
          float haze = exp(-abs(h) * 8.0);
          vec3 horiz = mix(horizon, sunHazeColor, pow(s, 3.0) * sunHazeStrength * haze);
          vec3 col = mix(horiz, mid, smoothstep(-0.02, 0.28, h));
          col = mix(col, top, smoothstep(0.25, 0.85, h));
          if (h < 0.0) col = mix(horiz, groundColor, smoothstep(0.0, -0.35, h));
          col += sunColor * (pow(s, sunPower) * sunGlow + pow(s, 12.0) * 0.35);
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  envScene.add(dome);
  return envScene;
}
