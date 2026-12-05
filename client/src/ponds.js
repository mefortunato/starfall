// Ponds (V.2c): visual-only water in low basins found from the seed (ponds-find.js). One merged mesh, one draw
// call, no extra render pass: depth-tinted colour, a soft shoreline fade from the real ground height at each
// vertex, and a cheap analytic sky reflection (fresnel against the sky gradient, a sun glint and light ripples).
// Nothing in shared/ reads this: the ground under the water stays walkable.

import * as THREE from 'three';
import { PONDS as P } from './ponds-data.js';
import { findPonds, nearPond } from './ponds-find.js';
import { LOOK } from './look-data.js';
import { SUN_DIR } from './sky.js';
import { getQuality } from './quality.js';

function waterMaterial() {
  const L = P.look;
  const uniforms = {
    uShallow: { value: new THREE.Color(L.shallow) },
    uDeep: { value: new THREE.Color(L.deep) },
    uHorizon: { value: new THREE.Color(LOOK.sky.horizon) },
    uSkyMid: { value: new THREE.Color(LOOK.sky.mid) },
    uSkyTop: { value: new THREE.Color(LOOK.sky.top) },
    uSunDir: { value: SUN_DIR },
    uSunColor: { value: new THREE.Color(LOOK.sky.sunColor) },
    uTime: { value: 0 },
    uRipple: { value: 1 },
  };
  const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.FrontSide });
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aDepth;\nvarying float vDepth;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDepth = aDepth;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vDepth;
        varying vec3 vWPos;
        uniform vec3 uShallow, uDeep, uHorizon, uSkyMid, uSkyTop, uSunDir, uSunColor;
        uniform float uTime, uRipple;
        float pHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float pNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(pHash(i), pHash(i + vec2(1, 0)), f.x), mix(pHash(i + vec2(0, 1)), pHash(i + vec2(1, 1)), f.x), f.y);
        }`)
      .replace('#include <color_fragment>', `
        float depth01 = clamp(vDepth / ${L.fullDepth.toFixed(2)}, 0.0, 1.0);
        vec3 V = normalize(cameraPosition - vWPos);
        vec2 rp = vWPos.xz * ${L.rippleScale.toFixed(2)};
        float tt = uTime * ${L.rippleSpeed.toFixed(2)};
        vec3 N = normalize(vec3(
          (pNoise(rp + vec2(tt, 0.0)) - 0.5) * 0.18 * uRipple,
          1.0,
          (pNoise(rp * 1.3 + vec2(0.0, -tt)) - 0.5) * 0.18 * uRipple));
        vec3 Rf = reflect(-V, N);
        float ry = max(Rf.y, 0.0);
        vec3 sky = mix(uHorizon, uSkyMid, smoothstep(0.0, 0.35, ry));
        sky = mix(sky, uSkyTop, smoothstep(0.3, 0.9, ry));
        float fres = pow(1.0 - clamp(dot(V, N), 0.0, 1.0), ${L.fresnelPower.toFixed(2)});
        vec3 body = mix(uShallow, uDeep, depth01);
        vec3 wcol = mix(body, sky, clamp(fres * ${L.reflectStrength.toFixed(2)} + 0.06, 0.0, 1.0));
        wcol += uSunColor * pow(max(dot(Rf, uSunDir), 0.0), ${L.sunPower.toFixed(1)}) * ${L.sunSpec.toFixed(2)};
        diffuseColor = vec4(wcol, ${L.baseOpacity.toFixed(2)} * smoothstep(0.0, ${P.shoreFade.toFixed(2)}, vDepth));`);
  };
  return mat;
}

export class Ponds {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.list = findPonds(terrain);
    this.mat = waterMaterial();
    this.mesh = null;
    this.step = 0;
    this.setDetail();
  }

  /** True when a point is in or next to the water (the trees use it to keep trunks out of ponds). */
  near(x, z, margin = P.margin) { return nearPond(this.list, this.terrain, x, z, margin); }

  /** Rebuilds the mesh at the preset's grid step (pondStep m; 0 hides the ponds) and sets the ripple strength. */
  setDetail(preset = getQuality()) {
    this.mat.userData.uniforms.uRipple.value = preset.pondRipple;
    if (preset.pondStep === this.step && (this.mesh || !this.list.length)) return;
    this.step = preset.pondStep;
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh = null; }
    if (!this.step || !this.list.length) return;
    this.mesh = this.build(this.step);
    this.scene.add(this.mesh);
  }

  build(step) {
    const t = this.terrain;
    const pos = [], depth = [], idx = [];
    for (const p of this.list) {
      const [x0, z0, x1, z1] = p.bbox;
      const nx = Math.ceil((x1 - x0) / step) + 1, nz = Math.ceil((z1 - z0) / step) + 1;
      const base = pos.length / 3;
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          const x = x0 + i * step, z = z0 + j * step;
          pos.push(x, p.level, z);
          depth.push(p.level - t.heightAt(x, z));
        }
      }
      for (let j = 0; j < nz - 1; j++) {
        for (let i = 0; i < nx - 1; i++) {
          const a = base + j * nx + i, b = a + 1, c = a + nx, d = c + 1;
          if (depth[a] <= 0 && depth[b] <= 0 && depth[c] <= 0 && depth[d] <= 0) continue;
          idx.push(a, c, b, b, c, d);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.renderOrder = 1;
    mesh.frustumCulled = true;
    return mesh;
  }

  update(time) { this.mat.userData.uniforms.uTime.value = time; }
}
