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
import { PROPS } from './props-data.js';
import { hash2 } from '../../shared/terrain.js';
import { vegMaterial, surfaceMaterial, tuftGeometry, rockGeometry, merge, place, prep, col } from './props.js';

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

/** One reed clump: tapered blades plus two cattail heads (double-sided, vertex colours, 1 m at scale 1 = ~1.5 m tall). */
function reedGeometry() {
  const R = PROPS.pondEdge.reed;
  const blades = tuftGeometry({ blades: 10, radius: 0.3, height: 1.5, width: 0.03, seed: 9, root: '#3f5a26', mid: R.stem, tip: R.tip });
  const heads = [[0.06, 1.35, 0.04, 0.12], [-0.1, 1.15, -0.05, 0.1]].map(([x, y, z, h]) => {
    const g = new THREE.CylinderGeometry(0.035, 0.035, h, 5).translate(x, y, z).toNonIndexed();
    g.deleteAttribute('uv');
    const c = col(R.head), a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  });
  return merge([blades, ...heads]);
}

export class Ponds {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.list = findPonds(terrain);
    this.mat = waterMaterial();
    this.mesh = null;
    this.step = 0;
    this.edge = null;     // { reeds, rocks, nReeds, nRocks }: instanced reeds and rocks on the banks (built lazily)
    this.setDetail();
  }

  /** True when a point is in or next to the water (the trees use it to keep trunks out of ponds). */
  near(x, z, margin = P.margin) { return nearPond(this.list, this.terrain, x, z, margin); }

  /** Rebuilds the mesh at the preset's grid step (pondStep m; 0 hides the ponds) and sets the ripple strength. */
  setDetail(preset = getQuality()) {
    this.mat.userData.uniforms.uRipple.value = preset.pondRipple;
    this.setEdge(preset);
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

  /**
   * Reeds and rocks along the banks: candidates come from a hashed grid over each pond (deterministic from the seed and
   * the pond list), each with a rank; the preset's pondReeds keeps the first share (pondReeds / the largest preset's).
   */
  setEdge(preset) {
    const share = Math.min(1, (preset.pondReeds || 0) / 1.5);
    this.edgePreset = preset;
    this.edgeOn = this.list.length > 0 && share > 0;
    if (!this.edgeOn) { if (this.edge) this.edge.group.visible = false; return; }
    if (!this.edge) this.edge = this.buildEdge();
    this.edge.group.visible = true;
    this.edge.reeds.count = Math.floor(this.edge.nReeds * share);
    this.edge.rocks.count = Math.floor(this.edge.nRocks * share);
    this.edge.rocks.castShadow = !!preset.shadows;
  }

  buildEdge() {
    const E = PROPS.pondEdge, t = this.terrain, seed = (t.seed ^ E.seedSalt) | 0;
    const reeds = [], rocks = [];
    const cell = 1.6;
    for (const [pi, p] of this.list.entries()) {
      const [x0, z0, x1, z1] = p.bbox;
      const gx0 = Math.floor((x0 - 6) / cell), gx1 = Math.ceil((x1 + 6) / cell), gz0 = Math.floor((z0 - 6) / cell), gz1 = Math.ceil((z1 + 6) / cell);
      for (let gz = gz0; gz <= gz1; gz++) {
        for (let gx = gx0; gx <= gx1; gx++) {
          const k = hash2(gx, gz, seed + pi * 31);
          const x = (gx + hash2(gx, gz, seed + 1)) * cell, z = (gz + hash2(gx, gz, seed + 2)) * cell;
          const h = t.heightAt(x, z), wet = p.level - h;      // > 0 in the water, < 0 on the bank
          if (wet > 0.55 || wet < -E.ring[1] * 0.55) continue;
          // Bank slope: how quickly the ground rises, to keep reeds on gentle shores.
          const bank = 1 - Math.min(1, Math.max(0, (-wet) / (E.ring[1] * 0.55)));
          if (wet < 0.1 && k < 0.5 * bank) {
            reeds.push({ x, y: h - 0.05, z, s: 0.7 + hash2(gx, gz, seed + 3) * 0.7, rot: hash2(gx, gz, seed + 4) * 6.28, rank: hash2(gx, gz, seed + 5), t: hash2(gx, gz, seed + 6) });
          } else if (wet > 0.1 && wet < 0.5 && k < 0.14) {
            reeds.push({ x, y: h - 0.05, z, s: 0.6 + hash2(gx, gz, seed + 3) * 0.5, rot: hash2(gx, gz, seed + 4) * 6.28, rank: hash2(gx, gz, seed + 5), t: hash2(gx, gz, seed + 6) });
          } else if (wet < 0.05 && wet > -1.4 && k > 0.93) {
            rocks.push({ x, y: h - 0.1, z, s: 0.5 + hash2(gx, gz, seed + 7) * 1.1, rot: hash2(gx, gz, seed + 8) * 6.28, rank: hash2(gx, gz, seed + 9), t: hash2(gx, gz, seed + 10) });
          }
        }
      }
    }
    const make = (items, geo, mat, name) => {
      items.sort((a, b) => a.rank - b.rank);   // the first N are the ones a lower preset keeps
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), c = new THREE.Color();
      items.forEach((it, i) => {
        q.setFromEuler(e.set(0, it.rot, 0));
        m.compose(pv.set(it.x, it.y, it.z), q, sv.set(it.s, it.s * (0.9 + it.t * 0.3), it.s));
        mesh.setMatrixAt(i, m);
        const b = 0.88 + it.t * 0.24;
        mesh.setColorAt(i, c.setRGB(b, b, b));
      });
      mesh.count = items.length;
      mesh.computeBoundingSphere();
      mesh.name = name;
      return mesh;
    };
    this.reedMat = vegMaterial({ amount: 0.14, speed: 1.2 });
    this.rockMat = surfaceMaterial({ roughness: 1 });
    const group = new THREE.Group();
    group.name = 'pond-edge';
    const reedMesh = make(reeds, reedGeometry(), this.reedMat, 'pond-reeds');
    const rockMesh = make(rocks, rockGeometry(0.7, 29, { detail: 1, squash: 0.6, moss: 0.5 }), this.rockMat, 'pond-rocks');
    group.add(reedMesh, rockMesh);
    this.scene.add(group);
    return { group, reeds: reedMesh, rocks: rockMesh, nReeds: reeds.length, nRocks: rocks.length };
  }

  update(time, topDown = false) {
    this.mat.userData.uniforms.uTime.value = time;
    // Reeds are small: the commander's overview skips them unless the preset also draws flora there.
    if (this.edge) this.edge.group.visible = this.edgeOn && (!topDown || this.edgePreset.floraCommanderRadius > 0);
    if (this.reedMat) this.reedMat.userData.uTime.value = time;
  }
}
