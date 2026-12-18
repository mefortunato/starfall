// Paved base pads (V.2e-b): replaces the flat pale stone tint of the 95 m stronghold flat with a paved pad that has a
// weathered, grass-fringed edge and blends into the terrain. One transparent mesh for both bases (one draw call): a
// polar grid draped on the level flat, shaded procedurally from world position (slabs, joints, cracks, inlaid trim
// rings, moss creeping in from the edge) with an alpha that breaks up into grass at the rim. Aurex pads are pale poured
// slabs with graphite trim; Unbound pads are dark ash-stone with rust plates. Visual only: the ground stays terrain.

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  Fn, attribute, floor, fract, dot, mix, smoothstep, step, clamp, abs, length,
  min, max, fwidth, vec2, vec3, float, select, If,
} from 'three/tsl';
import { PROPS } from './props-data.js';

const bHash = Fn(([p]) => {
  const p2 = fract(p.mul(vec2(123.34, 456.21))).toVar();
  p2.addAssign(dot(p2, p2.add(45.32)));
  return fract(p2.x.mul(p2.y));
});

const bNoise = Fn(([p]) => {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  return mix(
    mix(bHash(i), bHash(i.add(vec2(1, 0))), u.x),
    mix(bHash(i.add(vec2(0, 1))), bHash(i.add(vec2(1, 1))), u.x),
    u.y,
  );
});

const c3 = (hex) => {
  const c = new THREE.Color(hex);
  return vec3(c.r, c.g, c.b);
};

function padMaterial() {
  const P = PROPS.pad, A = P.aurex, U = P.unbound;
  const mat = new MeshStandardNodeMaterial({
    roughness: 0.92,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });

  const evalPad = () => {
    const aLocal = attribute('aLocal', 'vec3');
    const lp = aLocal.xy;
    const kind = aLocal.z;
    const r = length(lp);
    const dir = lp.div(max(r, 1e-3));
    const rimN = bNoise(dir.mul(3.0).add(7.0)).mul(0.6).add(bNoise(dir.mul(9.0).sub(3.0)).mul(0.4));
    const rim = float(P.radius).add(rimN.sub(0.5).mul(P.fringe));
    const patch = bNoise(lp.mul(0.32)).mul(0.6).add(bNoise(lp.mul(1.15).add(9.0)).mul(0.4));
    const cov = float(1.0).sub(smoothstep(rim.sub(P.fringe), rim.add(0.6), r.add(patch.sub(0.5).mul(P.fringe * 0.9))));
    const edgeNear = float(1.0).sub(smoothstep(0.0, P.fringe * 2, rim.sub(r)));
    const sp = lp.div(P.slab);
    const cell = floor(sp);
    const cf = fract(sp);
    const jd = min(min(cf.x, float(1.0).sub(cf.x)), min(cf.y, float(1.0).sub(cf.y))).mul(P.slab);
    const joint = float(1.0).sub(smoothstep(P.joint * P.slab * 0.35, P.joint * P.slab, jd))
      .mul(float(1.0).sub(smoothstep(0.08, 0.35, fwidth(sp.x).add(fwidth(sp.y)))));
    const tone = bHash(cell.add(3.1));
    const isUnbound = kind.greaterThan(0.5);
    const stone = select(isUnbound, c3(U.stone), c3(A.stone));
    const stoneD = select(isUnbound, c3(U.stoneDark), c3(A.stoneDark));
    const jointC = select(isUnbound, c3(U.joint), c3(A.joint));
    const trimC = select(isUnbound, c3(U.trim), c3(A.trim));
    const mossC = select(isUnbound, c3(U.moss), c3(A.moss));

    const pc = mix(stone, stoneD, smoothstep(0.55, 1.0, tone).mul(0.55).add(bNoise(lp.mul(0.6)).mul(0.25))).toVar();
    pc.mulAssign(float(0.86).add(bHash(cell.add(9.7)).mul(0.22)));
    pc.mulAssign(mix(vec3(1.05, 1.0, 0.9), vec3(0.92, 0.98, 1.06), bHash(cell.add(2.3))));
    If(isUnbound, () => {
      pc.assign(mix(pc, c3(U.trim).mul(0.75), step(0.86, bHash(cell.add(17.3))).mul(0.8)));
    });
    const crack = float(1.0).sub(smoothstep(0.0, 0.018, abs(bNoise(lp.mul(0.55)).sub(0.5))))
      .mul(step(0.55, bHash(cell.add(5.5))));
    const stain = bNoise(lp.mul(0.21).add(31.0));
    pc.mulAssign(float(1.0).sub(smoothstep(0.55, 0.9, stain).mul(0.18)));
    pc.assign(mix(pc, jointC, joint.mul(0.7)));
    pc.assign(mix(pc, jointC.mul(0.7), crack.mul(0.8)));
    const ringA = float(1.0).sub(smoothstep(0.25, 0.55, abs(r.sub(22.0))));
    const ringB = float(1.0).sub(smoothstep(0.3, 0.6, abs(r.sub(58.0))));
    pc.assign(mix(pc, trimC, max(ringA, ringB).mul(float(1.0).sub(smoothstep(0.3, 1.2, fwidth(r)))).mul(0.75)));
    const mossN = bNoise(lp.mul(0.9).add(4.0)).mul(0.6).add(bNoise(lp.mul(2.7)).mul(0.4));
    const moss = edgeNear.mul(smoothstep(0.35, 0.75, mossN.add(joint.mul(0.25)).add(crack.mul(0.2))))
      .add(joint.mul(0.12).mul(smoothstep(0.55, 0.9, mossN)));
    pc.assign(mix(pc, mossC.mul(float(0.8).add(bNoise(lp.mul(5.0)).mul(0.4))), clamp(moss, 0.0, 0.92)));
    const alpha = clamp(cov.mul(float(1.0).sub(edgeNear.mul(0.3).mul(smoothstep(0.55, 0.95, mossN)))), 0.0, 1.0);
    return { pc, alpha };
  };

  mat.colorNode = Fn(() => evalPad().pc)();
  mat.opacityNode = Fn(() => evalPad().alpha)();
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
