// Prop kit toolbox (V.2e-b): small helpers for authoring merged, vertex-coloured prop geometry (stones, planks, crates,
// reeds, grass) and the two shared prop materials. Every piece is built from the same few parts so a whole outpost, well
// or meadow stays a handful of draw calls:
//   - surfaceMaterial(): flat-shaded vertex-colour standard material with a world-space grain, an optional masonry
//     pattern (courses, blocks, mortar), rust streaks and wood grain, switched per vertex by the `aSurf` attribute.
//   - vegMaterial(): double-sided vertex-colour material with wind sway for grass, flowers and reeds.
// Randomness is hash-based (shared/terrain.js hash2): the same inputs give the same prop on every client.

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  Fn, uniform, attribute, positionLocal, positionGeometry, normalGeometry, positionWorld, normalLocal, normalWorld,
  vertexColor, floor, fract, dot, mix, smoothstep, step, abs, min, normalize,
  sin, cos, vec2, vec3, vec4, float, If,
} from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash2 } from '../../shared/terrain.js';
import { PROPS } from './props-data.js';

export const SURF = Object.freeze({ plain: 0, masonry: 1, metal: 2, wood: 3 });

const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export const col = (hex) => new THREE.Color(hex);

/** Deterministic hash of a 3D point (rounded to mm so coincident vertices of a split mesh agree). */
export function hash3(x, y, z, seed = 0) {
  return hash2(Math.round(x * 1000) + Math.imul(Math.round(z * 1000), 7919), Math.round(y * 1000), seed);
}

/**
 * Makes a geometry mergeable: non-indexed, only position / normal / color / aSurf. `color` (a THREE.Color or hex)
 * fills the colour attribute when the geometry has none; `surf` sets the surface kind.
 */
export function prep(geo, color = '#ffffff', surf = SURF.plain) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
  const n = g.attributes.position.count;
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.color) {
    const c = color.isColor ? color : _c.set(color);
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  }
  g.setAttribute('aSurf', new THREE.BufferAttribute(new Float32Array(n).fill(surf), 1));
  return g;
}

/** Moves / turns / scales a geometry in place (order: scale, rotate YXZ, translate). */
export function place(g, { x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  _e.set(rx, ry, rz, 'YXZ');
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e), _s.set(sx, sy, sz));
  g.applyMatrix4(_m);
  return g;
}

/** Colours every vertex with fn(x, y, z, nx, ny, nz, out) (out is a THREE.Color to write). */
export function paint(g, fn) {
  const p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color;
  for (let i = 0; i < p.count; i++) {
    _c.setRGB(c.getX(i), c.getY(i), c.getZ(i));
    fn(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), _c);
    c.setXYZ(i, _c.r, _c.g, _c.b);
  }
  return g;
}

/** Deterministic vertex displacement by up to `amt` metres (coincident vertices move together). */
export function jitter(g, amt, seed = 1) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(i,
      x + (hash3(x, y, z, seed) - 0.5) * 2 * amt,
      y + (hash3(x, y, z, seed + 1) - 0.5) * 2 * amt,
      z + (hash3(x, y, z, seed + 2) - 0.5) * 2 * amt);
  }
  return g;
}

/** Recomputes face normals after the vertices moved (flat-shaded props). */
export function reshade(g) { g.computeVertexNormals(); return g; }

export function merge(list) {
  const out = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  return out;
}

/** A box w x h x d standing on y = 0 (origin at the centre of its base), as a prepped, painted geometry. */
export function slab(w, h, d, color, surf = SURF.plain, t = {}) {
  const g = prep(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), color, surf);
  return place(g, t);
}

/** A box from point a to point b (square section t), prepped. */
export function beam(a, b, t, color, surf = SURF.metal) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const g = prep(new THREE.BoxGeometry(t, len, t), color, surf);
  _q.setFromUnitVectors(_p.set(0, 1, 0), _s.set(dx / len, dy / len, dz / len));
  _m.compose(_p.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), _q, _s.set(1, 1, 1));
  return g.applyMatrix4(_m);
}

/**
 * A weathered rock: a jittered, squashed icosahedron with darker undersides and a mossy top. `r` is the radius in
 * metres, `detail` 0 (20 faces) or 1 (80 faces). Origin at the base; flat-shaded.
 */
export function rockGeometry(r, seed, { detail = 1, squash = 0.65, moss = 0.35, tone = '#8d8a84' } = {}) {
  let g = prep(new THREE.IcosahedronGeometry(1, detail), tone);
  jitter(g, detail ? 0.2 : 0.26, seed);
  // Squash and stretch on a hash so no two rocks share a profile.
  place(g, { sx: r * (1 + hash2(seed, 3, 5) * 0.5), sy: r * squash, sz: r * (1 + hash2(seed, 4, 6) * 0.4), ry: hash2(seed, 5, 7) * 6.28 });
  g.computeBoundingBox();
  g.translate(0, -g.boundingBox.min.y * 0.82, 0);
  reshade(g);
  const stone = col(tone), mossC = col(PROPS.ruin.palette.moss), dark = col(PROPS.ruin.palette.stoneDark);
  paint(g, (x, y, z, nx, ny, nz, out) => {
    const k = 0.88 + hash3(x, y, z, seed + 9) * 0.22;
    out.copy(stone).multiplyScalar(k);
    out.lerp(dark, Math.max(0, -ny) * 0.5 + Math.max(0, 0.15 - y / (r * 2)) * 0.6);
    const m = Math.max(0, ny - 0.55) * 2.2 * moss * (0.5 + hash3(x * 3, 0, z * 3, seed + 4));
    if (m > 0) out.lerp(mossC, Math.min(0.85, m));
  });
  return g;
}

// ---------------------------------------------------------------- materials

const propHash = Fn(([p]) => {
  const p2 = fract(p.mul(vec2(123.34, 456.21))).toVar();
  p2.addAssign(dot(p2, p2.add(45.32)));
  return fract(p2.x.mul(p2.y));
});

const propNoise = Fn(([p]) => {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  return mix(
    mix(propHash(i), propHash(i.add(vec2(1, 0))), u.x),
    mix(propHash(i.add(vec2(0, 1))), propHash(i.add(vec2(1, 1))), u.x),
    u.y,
  );
});

/**
 * The shared prop surface: vertex colours + flat shading, then per-vertex `aSurf` picks a pattern in the fragment
 * shader (0 grain only, 1 masonry courses, 2 rust streaks, 3 wood grain). `space: 'object'` keeps the pattern fixed to
 * the model (crates that spin); the default 'world' makes neighbouring pieces share one continuous pattern.
 */
export function surfaceMaterial({ space = 'world', roughness = 0.9, metalness = 0 } = {}) {
  const R = PROPS.ruin;
  // vertexColors stays off: colorNode reads vertexColor() itself, and NodeMaterial would multiply it in a second time
  // (squaring the colours). Instance colours are still applied by NodeMaterial either way.
  const mat = new MeshStandardNodeMaterial({ vertexColors: false, flatShading: true, roughness, metalness });
  const aSurf = attribute('aSurf', 'float');
  const wp = space === 'world' ? positionWorld : space === 'geometry' ? positionGeometry : positionLocal;   // 'geometry': stays put on instances that move
  const wn = space === 'world' ? normalWorld : space === 'geometry' ? normalGeometry : normalLocal;

  mat.colorNode = Fn(() => {
    const col = vertexColor().rgb.toVar();
    const gr = propNoise(wp.xz.mul(3.1).add(wp.y.mul(2.3))).mul(0.6)
      .add(propNoise(wp.xz.mul(9.7).sub(wp.y.mul(7.1))).mul(0.4));
    col.mulAssign(float(1.0).add(gr.sub(0.5).mul(R.grain * 2.0)));
    const n = normalize(wn);
    If(aSurf.greaterThan(0.5).and(aSurf.lessThan(1.5)).and(abs(n.y).lessThan(0.6)), () => {
      const t = normalize(vec2(n.z.negate(), n.x).add(vec2(1e-4)));
      const u = dot(wp.xz, t);
      const v = wp.y;
      const row = floor(v.div(R.course));
      const bu = u.add(propHash(vec2(row, 1.7)).mul(R.block)).div(R.block);
      const cell = floor(bu);
      const fbu = fract(bu);
      const fvc = fract(v.div(R.course));
      const edge = min(
        min(fbu, float(1.0).sub(fbu)).mul(R.block),
        min(fvc, float(1.0).sub(fvc)).mul(R.course),
      );
      const mort = float(1.0).sub(smoothstep(R.mortar * 0.25, R.mortar * 0.8, edge));
      const bright = float(0.84).add(propHash(vec2(cell, row.mul(7.3))).mul(0.3));
      col.mulAssign(mix(bright, 0.5, mort));
    }).ElseIf(aSurf.greaterThan(1.5).and(aSurf.lessThan(2.5)), () => {
      const st = propNoise(vec2(wp.x.add(wp.z).mul(5.0), wp.y.mul(0.8)));
      const st2 = propNoise(vec2(wp.x.sub(wp.z).mul(17.0), wp.y.mul(2.5)));
      col.mulAssign(float(1.0).sub(smoothstep(0.45, 0.9, st).mul(R.rustStreak * 0.8)));
      col.assign(mix(col, col.mul(vec3(1.25, 0.8, 0.6)), smoothstep(0.55, 0.95, st2).mul(0.5)));
    }).ElseIf(aSurf.greaterThan(2.5), () => {
      const wg = propNoise(vec2(wp.y.mul(38.0).add(wp.x.mul(3.0)), wp.x.add(wp.z).mul(2.0)));
      col.mulAssign(float(0.86).add(wg.mul(0.28)));
    });
    return vec4(col, 1.0);
  })();
  return mat;
}

/** Wind-swayed double-sided vertex-colour material for blades, stems and reeds (instanced). */
export function vegMaterial(sway = PROPS.flora.sway) {
  const mat = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  const uTime = uniform(0);
  mat.userData.uTime = uTime;
  const ph = uTime.mul(sway.speed).add(positionWorld.x.mul(0.31)).add(positionWorld.z.mul(0.27));
  // Height comes from the raw geometry: under NodeMaterial, positionLocal is already instance-transformed here, so
  // its y is the terrain height and the sway would scale with where the instance sits (and jump as the camera moves).
  const k = positionGeometry.y.mul(positionGeometry.y).mul(sway.amount);
  mat.positionNode = positionLocal.add(vec3(sin(ph).mul(k), 0.0, cos(ph.mul(0.83)).mul(k).mul(0.7)));
  return mat;
}

// ---------------------------------------------------------------- vegetation geometry

/**
 * A grass tuft: `blades` tapered triangles fanned around the origin, leaning outward, dark at the root and pale at the
 * tip. Normals point up so the tuft takes the ground's light. Height 1 m at scale 1.
 */
export function tuftGeometry({ blades = 14, radius = 0.22, height = 1, width = 0.05, seed = 1, root = '#2f5a26', mid = '#5a8a38', tip = '#a9c860' } = {}) {
  const pos = [], colr = [], nor = [];
  const cr = col(root), cm = col(mid), ct = col(tip);
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + hash2(i, seed, 1) * 0.9;
    const r0 = radius * (0.15 + hash2(i, seed, 2) * 0.85);
    const h = height * (0.55 + hash2(i, seed, 3) * 0.6);
    const lean = 0.16 + hash2(i, seed, 4) * 0.5;
    const w = width * (0.7 + hash2(i, seed, 5) * 0.6);
    const ca = Math.cos(a), sa = Math.sin(a);
    const tx = -sa, tz = ca;                       // blade width direction
    const bx = ca * r0, bz = sa * r0;
    const kx = bx + ca * lean * h, kz = bz + sa * lean * h;
    // One tapered triangle per blade (base edge on the ground, tip leaning outward): 14 blades are 14 triangles.
    const v = [[bx - tx * w, 0, bz - tz * w], [bx + tx * w, 0, bz + tz * w], [kx, h, kz]];
    for (const p of v) {
      pos.push(p[0], p[1], p[2]);
      nor.push(0, 1, 0);
      const t = p[1] / h;
      _c.copy(cr).lerp(cm, Math.min(1, t * 1.8)).lerp(ct, Math.max(0, t - 0.35) * 1.5);
      colr.push(_c.r, _c.g, _c.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  return g;
}

/** Stems for a flower tuft (green) and the matching heads (white petals, tinted per instance). Same instance matrices. */
export function flowerGeometries(seed = 1, stems = 3) {
  const stemPos = [], stemCol = [], stemNor = [], headPos = [], headCol = [], headNor = [];
  const sg = col('#4d7a30'), st = col('#7aa044');
  const sites = [];
  for (let i = 0; i < stems; i++) {
    const a = hash2(i, seed, 11) * 6.28, r = 0.05 + hash2(i, seed, 12) * 0.16;
    const h = 0.38 + hash2(i, seed, 13) * 0.3;
    const lean = (hash2(i, seed, 14) - 0.5) * 0.25;
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r;
    const tx = bx + Math.cos(a) * lean, tz = bz + Math.sin(a) * lean;
    const w = 0.012;
    const v = [[bx - w, 0, bz], [bx + w, 0, bz], [tx, h, tz]];
    for (let k = 0; k < 3; k++) { stemPos.push(...v[k]); stemNor.push(0, 1, 0); const c = k === 2 ? st : sg; stemCol.push(c.r, c.g, c.b); }
    sites.push([tx, h, tz, hash2(i, seed, 15) * 6.28]);
  }
  // Petals: a 6-point star lying nearly flat on top of the stem, and a darker centre fan.
  for (const [x, y, z, rot] of sites) {
    const R = 0.115, n = 6;
    for (let k = 0; k < n; k++) {
      const a0 = rot + (k / n) * 6.283, a1 = rot + ((k + 0.5) / n) * 6.283, a2 = rot + ((k + 1) / n) * 6.283;
      const tri = [[x, y + 0.03, z, 0.55], [x + Math.cos(a0) * R * 0.5, y + 0.012, z + Math.sin(a0) * R * 0.5, 1], [x + Math.cos(a1) * R, y, z + Math.sin(a1) * R, 1],
        [x, y + 0.03, z, 0.55], [x + Math.cos(a1) * R, y, z + Math.sin(a1) * R, 1], [x + Math.cos(a2) * R * 0.5, y + 0.012, z + Math.sin(a2) * R * 0.5, 1]];
      for (const p of tri) { headPos.push(p[0], p[1], p[2]); headNor.push(0, 1, 0); headCol.push(p[3], p[3], p[3]); }
    }
  }
  const mk = (pos, nor, colr) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
    return g;
  };
  return { stems: mk(stemPos, stemNor, stemCol), heads: mk(headPos, headNor, headCol) };
}
