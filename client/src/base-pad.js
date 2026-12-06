// Paved base pads (V.2e-b): replaces the flat pale stone tint of the 95 m stronghold flat with a paved pad that has a
// weathered, grass-fringed edge and blends into the terrain. One transparent mesh for both bases (one draw call): a
// polar grid draped on the level flat, shaded procedurally from world position (slabs, joints, cracks, inlaid trim
// rings, moss creeping in from the edge) with an alpha that breaks up into grass at the rim. Aurex pads are pale poured
// slabs with graphite trim; Unbound pads are dark ash-stone with rust plates. Visual only: the ground stays terrain.

import * as THREE from 'three';
import { PROPS } from './props-data.js';

const GLSL = `
  float bHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float bNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(bHash(i), bHash(i + vec2(1.0, 0.0)), f.x), mix(bHash(i + vec2(0.0, 1.0)), bHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }`;

const v3 = (hex) => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };

function padMaterial() {
  const P = PROPS.pad, A = P.aurex, U = P.unbound;
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aLocal;\nvarying vec3 vLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = aLocal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLocal;\n${GLSL}`)
      .replace('#include <color_fragment>', `
        vec2 lp = vLocal.xy;
        float kind = vLocal.z;
        float r = length(lp);
        vec2 dir = lp / max(r, 1e-3);
        // Rim of the paving: wobbles with the angle and breaks up into patches over the fringe width.
        float rimN = bNoise(dir * 3.0 + 7.0) * 0.6 + bNoise(dir * 9.0 - 3.0) * 0.4;
        float rim = ${P.radius.toFixed(2)} + (rimN - 0.5) * ${P.fringe.toFixed(2)};
        float patch_ = bNoise(lp * 0.32) * 0.6 + bNoise(lp * 1.15 + 9.0) * 0.4;
        float cov = 1.0 - smoothstep(rim - ${P.fringe.toFixed(2)}, rim + 0.6, r + (patch_ - 0.5) * ${(P.fringe * 0.9).toFixed(2)});
        float edgeNear = 1.0 - smoothstep(0.0, ${(P.fringe * 2).toFixed(2)}, rim - r);   // 1 at the rim, 0 well inside
        vec2 sp = lp / ${P.slab.toFixed(2)};
        vec2 cell = floor(sp), cf = fract(sp);
        float jd = min(min(cf.x, 1.0 - cf.x), min(cf.y, 1.0 - cf.y)) * ${P.slab.toFixed(2)};
        float joint = 1.0 - smoothstep(${(P.joint * P.slab * 0.35).toFixed(3)}, ${(P.joint * P.slab).toFixed(3)}, jd);
        joint *= 1.0 - smoothstep(0.08, 0.35, fwidth(sp.x) + fwidth(sp.y));   // fade the joints out where they would alias
        float tone = bHash(cell + 3.1);
        vec3 stone = kind < 0.5 ? ${v3(A.stone)} : ${v3(U.stone)};
        vec3 stoneD = kind < 0.5 ? ${v3(A.stoneDark)} : ${v3(U.stoneDark)};
        vec3 jointC = kind < 0.5 ? ${v3(A.joint)} : ${v3(U.joint)};
        vec3 trimC = kind < 0.5 ? ${v3(A.trim)} : ${v3(U.trim)};
        vec3 mossC = kind < 0.5 ? ${v3(A.moss)} : ${v3(U.moss)};
        vec3 pc = mix(stone, stoneD, smoothstep(0.55, 1.0, tone) * 0.55 + bNoise(lp * 0.6) * 0.25);
        pc *= 0.86 + 0.22 * bHash(cell + 9.7);
        pc *= mix(vec3(1.05, 1.0, 0.9), vec3(0.92, 0.98, 1.06), bHash(cell + 2.3));   // warm and cool slabs
        // Unbound: some slabs are rust plates.
        if (kind > 0.5) pc = mix(pc, ${v3(U.trim)} * 0.75, step(0.86, bHash(cell + 17.3)) * 0.8);
        // Hairline cracks and stains.
        float crack = 1.0 - smoothstep(0.0, 0.018, abs(bNoise(lp * 0.55) - 0.5));
        crack *= step(0.55, bHash(cell + 5.5));
        float stain = bNoise(lp * 0.21 + 31.0);
        pc *= 1.0 - 0.18 * smoothstep(0.55, 0.9, stain);
        pc = mix(pc, jointC, joint * 0.7);
        pc = mix(pc, jointC * 0.7, crack * 0.8);
        // Inlaid trim rings (stronghold plaza): two bands with a gap of plain paving between.
        float ringA = 1.0 - smoothstep(0.25, 0.55, abs(r - 22.0));
        float ringB = 1.0 - smoothstep(0.3, 0.6, abs(r - 58.0));
        pc = mix(pc, trimC, max(ringA, ringB) * (1.0 - smoothstep(0.3, 1.2, fwidth(r))) * 0.75);
        // Moss and grass creeping in from the rim, thickest in the joints and cracks.
        float mossN = bNoise(lp * 0.9 + 4.0) * 0.6 + bNoise(lp * 2.7) * 0.4;
        float moss = edgeNear * smoothstep(0.35, 0.75, mossN + joint * 0.25 + crack * 0.2) + joint * 0.12 * smoothstep(0.55, 0.9, mossN);
        pc = mix(pc, mossC * (0.8 + 0.4 * bNoise(lp * 5.0)), clamp(moss, 0.0, 0.92));
        diffuseColor = vec4(pc, clamp(cov * (1.0 - 0.3 * edgeNear * smoothstep(0.55, 0.95, mossN)), 0.0, 1.0));
      `);
  };
  return mat;
}

/** Terrain vertex colour without the old pale-stone city tint: the pad is drawn over bare grass instead. */
export function grassOnly(terrain) {
  const proxy = Object.create(terrain);
  proxy.cityInfluence = () => null;
  return proxy;
}

/** Builds the pad mesh for every stronghold flat of a terrain (null when there is none). */
export function buildBasePads(terrain) {
  const P = PROPS.pad;
  const pos = [], loc = [], idx = [];
  const bases = terrain.cities.filter((c) => c.id.startsWith('base'));
  if (!bases.length) return null;
  const outer = P.radius + P.fringe * 0.7;
  for (const c of bases) {
    const kind = c.faction === 'unbound' ? 1 : 0;
    const base = pos.length / 3;
    for (let r = 0; r <= P.rings; r++) {
      const rad = (r / P.rings) * outer;
      for (let s = 0; s < P.segments; s++) {
        const a = (s / P.segments) * Math.PI * 2;
        const lx = Math.cos(a) * rad, lz = Math.sin(a) * rad;
        pos.push(c.x + lx, terrain.heightAt(c.x + lx, c.z + lz) + P.lift, c.z + lz);
        loc.push(lx, lz, kind);
      }
    }
    for (let r = 0; r < P.rings; r++) {
      for (let s = 0; s < P.segments; s++) {
        const a = base + r * P.segments + s, b = base + r * P.segments + ((s + 1) % P.segments);
        const d = a + P.segments, e = b + P.segments;
        idx.push(a, b, d, b, e, d);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aLocal', new THREE.Float32BufferAttribute(loc, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, padMaterial());
  mesh.name = 'base-pads';
  mesh.receiveShadow = true;
  mesh.renderOrder = 0;
  return mesh;
}
