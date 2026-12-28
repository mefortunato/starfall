// Shapes the structure kits are cut from, on top of cities/kit.js Builder: tapering masses, profiled plates and hoops. Pure geometry.

import * as THREE from 'three';

const PI = Math.PI;

/** Flat-shaded triangle soup from quads and triangles given as point lists; every face is turned away from `inside`. */
function facesGeometry(faces, inside) {
  const pos = [], ab = new THREE.Vector3(), ac = new THREE.Vector3(), out = new THREE.Vector3();
  for (const f of faces) {
    ab.set(f[1][0] - f[0][0], f[1][1] - f[0][1], f[1][2] - f[0][2]);
    ac.set(f[2][0] - f[0][0], f[2][1] - f[0][1], f[2][2] - f[0][2]);
    const c = inside(f);
    out.set(f[0][0] - c[0], f[0][1] - c[1], f[0][2] - c[2]);
    const pts = ab.cross(ac).dot(out) < 0 ? [...f].reverse() : f;
    for (let i = 1; i < pts.length - 1; i++) pos.push(...pts[0], ...pts[i], ...pts[i + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Tapering mass with cut corners. rings: [y, half width, half depth, corner cut], from the bottom up. */
export function loft(b, mat, rings, x = 0, z = 0, ry = 0) {
  const ring = ([y, w, d, c]) => [[w, d - c], [w - c, d], [c - w, d], [-w, d - c], [-w, c - d], [c - w, -d], [w - c, -d], [w, c - d]].map(([px, pz]) => [px, y, pz]);
  const rs = rings.map(ring), faces = [];
  for (let i = 0; i + 1 < rs.length; i++) for (let k = 0; k < 8; k++) faces.push([rs[i][k], rs[i][(k + 1) % 8], rs[i + 1][(k + 1) % 8], rs[i + 1][k]]);
  faces.push(rs[0], rs[rs.length - 1]);
  const y0 = rings[0][0], y1 = rings[rings.length - 1][0];
  // side faces look away from the axis at their own height, the caps away from the middle
  const mid = (f) => (f.length === 8 ? [0, (y0 + y1) / 2, 0] : [0, (f[0][1] + f[2][1]) / 2, 0]);
  b.geo(facesGeometry(faces, mid), mat, x, 0, z, ry);
}

/** Plate cut to a profile in the (radius, height) plane, `t` thick with chamfered edges, standing out along +x. */
export function blade(b, mat, profile, t, bevel) {
  const shape = new THREE.Shape(profile.map(([r, y]) => new THREE.Vector2(r, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: t - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, steps: 1 });
  g.translate(0, 0, bevel - t / 2);
  b.geo(g, mat);
}

/** Flat hoop with a rectangular section from radius r0 to r1 and height h, lying at y. */
export function hoop(b, mat, r0, r1, h, y, seg) {
  const pts = [[r0, 0], [r1, 0], [r1, h], [r0, h], [r0, 0]].map(([r, v]) => new THREE.Vector2(r, v));
  b.geo(new THREE.LatheGeometry(pts, seg), mat, 0, y, 0, PI / seg);
}

/** Ribbed sheet `w` wide (x) and `len` long (z), lying flat at the origin. */
export function corrugated(b, mat, w, len, pitch = 0.4, amp = 0.09) {
  const n = Math.max(3, Math.round(w / pitch)), top = [], bottom = [];
  for (let i = 0; i <= n * 2; i++) { const x = -w / 2 + i * w / (n * 2), y = i % 2 ? amp : 0; top.push([x, y + 0.04]); bottom.push([x, y]); }
  blade(b, mat, [...top, ...bottom.reverse()], len, 0);
}

/** Toothed wheel of radius r in the xy plane, t thick. */
export function cog(b, mat, r, teeth, t) {
  const pts = [];
  for (let k = 0; k < teeth; k++) for (const [f, q] of [[-0.3, 0.84], [-0.18, 1], [0.18, 1], [0.3, 0.84]]) { const a = (k + f) / teeth * 2 * PI; pts.push([Math.cos(a) * r * q, Math.sin(a) * r * q]); }
  blade(b, mat, pts, t, 0.04);
}

/** Repeatable 0..1 number for piece k of a hand-built looking thing. */
export const vary = (k) => { const s = Math.sin(k * 127.1 + 3.7) * 43758.5453; return s - Math.floor(s); };
