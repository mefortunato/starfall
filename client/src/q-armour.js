// Track Q.1 / Q.1b: procedural sci-fi armour for the Quaternius base characters (data in q-character-data.js).
//
// The parts are built once per faction against a rest-pose copy of the body: each part is fitted to what the skin really
// measures (vertices weighted to a bone, their bounding box and distance from the bone axis), drawn in model space, merged per
// (bone, material) and stored in the local space of its bone. Every character then just hangs those few meshes on its own bones,
// so the plates follow the animation with no skinning of their own and cost one draw call per bone and material.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { moulded } from './surface-detail.js';
import { Q_ARMOUR, Q_PATCHES, Q_FACTIONS, Q_WEAR } from './q-character-data.js';
import { Q_ARMOUR_STYLES, Q_HELMS } from './q-race-data.js';

/** glTF node names lose `.` `/` `:` `[` `]` on load: DEF-spine.001 is DEF-spine001 in the scene and in clip track names. */
export const san = (n) => THREE.PropertyBinding.sanitizeNodeName(n);

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

// ------------------------------------------------------------------ measuring the body

/** Skinned vertex positions of `root` in its own space, grouped by the bone that owns most of each vertex. */
export function measureBody(root) {
  root.updateMatrixWorld(true);
  const groups = new Map();   // sanitized bone name -> Vector3[]
  const bones = new Map();
  root.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
  root.traverse((o) => {
    if (!o.isSkinnedMesh || (o.userData.qrole && o.userData.qrole !== 'body')) return;   // eyes and brows do not shape armour
    o.skeleton.update();
    const pos = o.geometry.attributes.position, si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
    for (let i = 0; i < pos.count; i++) {
      let best = 0, bw = -1;
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
      const name = o.skeleton.bones[best].name;
      o.getVertexPosition(i, _a).applyMatrix4(o.matrixWorld);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(_a.clone());
    }
  });
  return { groups, bones };
}

function boxOf(points) {
  const b = new THREE.Box3();
  for (const p of points) b.expandByPoint(p);
  return b;
}
const worldPos = (bone) => bone.getWorldPosition(new THREE.Vector3());

/** 85th percentile of the distance of `points` from the segment a-b: the limb radius (joint balls are the outliers). */
function limbRadius(points, a, b) {
  if (!points.length) return 0.04;
  const ab = _b.copy(b).sub(a), len2 = ab.lengthSq() || 1;
  const d = points.map((p) => { const t = THREE.MathUtils.clamp(_c.copy(p).sub(a).dot(ab) / len2, 0, 1); return _c.copy(a).addScaledVector(ab, t).distanceTo(p); });
  d.sort((x, y) => x - y);
  return d[Math.floor(d.length * 0.85)];
}

// ------------------------------------------------------------------ pieces

export class Pieces {
  constructor() { this.list = []; }
  /** geometry in model space already (apply the matrix here), material key, owning bone. */
  add(bone, mat, geo, matrix) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    this.list.push({ bone, mat, geo: g });
  }
}
const M4 = (pos, quat, scale) => new THREE.Matrix4().compose(pos, quat || new THREE.Quaternion(), scale || new THREE.Vector3(1, 1, 1));
const eul = (x = 0, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const rbox = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 2, r ?? Math.min(w, h, d) * 0.25);   // Q.4: 2 segments (was 3): the same look at a third of the triangles
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);   // strips and studs too small for a rounded edge
/** A thin triangular blade (fin) with corners a, b, c (model space) and thickness t along the normal of the triangle: 8 triangles. */
function blade(a, b, c, t) {
  const n = _a.copy(b).sub(a).cross(_b.copy(c).sub(a)).normalize().multiplyScalar(t / 2);
  const P = [a, b, c].map((p) => [p.clone().add(n), p.clone().sub(n)]);
  const pos = [];
  const tri = (x, y, z) => pos.push(x, y, z);
  tri(P[0][0], P[1][0], P[2][0]); tri(P[0][1], P[2][1], P[1][1]);
  for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; tri(P[i][0], P[i][1], P[j][1]); tri(P[i][0], P[j][1], P[j][0]); }
  const g = new THREE.BufferGeometry().setFromPoints(pos);
  g.computeVertexNormals();
  return g;
}
const alongY = (dir) => new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());


// ------------------------------------------------------------------ shells fitted to the body

/**
 * A curved plate wrapped around the body between heights y0..y1 and angles a0..a1 (0 = front, + toward the character's left,
 * in radians), following the measured silhouette `rad(y, phi)` plus `off`, with thickness `t`. Returns a closed-edged BufferGeometry
 * in model space. `taper` (optional) scales the offset along the height (0..1) for flared plates.
 */
function shell(ctx, names, y0, y1, a0, a1, off, t, { rows = 6, cols = 14, taper = null, grow = null } = {}) {
  const pos = [];
  const pt = (r, c, o) => {
    const y = y0 + (y1 - y0) * (r / rows), phi = a0 + (a1 - a0) * (c / cols);
    const { cx, cz, rad } = ctx.polar(names, y);
    const k = o + (taper ? taper(r / rows) : 0);
    const R = rad(phi) + k;
    const sc = grow ? grow(r / rows) : 1;
    return v3(cx + Math.sin(phi) * R * sc, y, cz + Math.cos(phi) * R * sc);
  };
  const quad = (a, b, c, d) => pos.push(a, b, c, a, c, d);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    quad(pt(r, c, off + t), pt(r, c + 1, off + t), pt(r + 1, c + 1, off + t), pt(r + 1, c, off + t));          // outer
    quad(pt(r, c + 1, off), pt(r, c, off), pt(r + 1, c, off), pt(r + 1, c + 1, off));                          // inner (faces the body)
  }
  for (let c = 0; c < cols; c++) {   // top and bottom edges
    quad(pt(rows, c, off + t), pt(rows, c + 1, off + t), pt(rows, c + 1, off), pt(rows, c, off));
    quad(pt(0, c + 1, off + t), pt(0, c, off + t), pt(0, c, off), pt(0, c + 1, off));
  }
  for (let r = 0; r < rows; r++) {   // side edges
    quad(pt(r, 0, off + t), pt(r + 1, 0, off + t), pt(r + 1, 0, off), pt(r, 0, off));
    quad(pt(r + 1, cols, off + t), pt(r, cols, off + t), pt(r, cols, off), pt(r + 1, cols, off));
  }
  const g = new THREE.BufferGeometry();
  g.setFromPoints(pos);
  const m = mergeVertices(g, 1e-5);   // smooth shading across the quads
  m.computeVertexNormals();
  return m;
}

// ------------------------------------------------------------------ builders (model space, +Z forward, +X the character's left)

const CAP = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.64);   // shared unit shapes (cloned on use)
const unitSphere = (ws, hs, phiS = 0, phiL = Math.PI * 2, thS = 0, thL = Math.PI) => new THREE.SphereGeometry(1, ws, hs, phiS, phiL, thS, thL);

/** The helmet: spec.helm is a key of Q_HELMS (q-race-data.js). Closed helms wrap the whole head; open ones are a circlet and a rear cap. */
function helmet(P, spec, ctx) {
  const H = Q_HELMS[spec.helm] || Q_HELMS.closed;
  const box = ctx.box(spec), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const hx = s.x / 2, hy = s.y / 2, hz = s.z / 2;
  const top = c.clone().add(v3(0, hy * 0.06, -hz * 0.02));
  const wide = H.wide ? 1.05 : 1;
  if (!H.open) {
    // shell: an ellipsoid dome over the skull, a squarer jaw block below
    P.add(spec.bone, 'plate', CAP, M4(top, null, v3(hx * 1.16 * wide, hy * 1.12, hz * 1.14)));
    if (H.jaw) P.add(spec.bone, 'plate', rbox(hx * 2.05, hy * 0.78, hz * 2.0, hx * 0.3), M4(c.clone().add(v3(0, -hy * 0.52, -hz * 0.06))));
    if (H.visor) {
      // visor: dark glass band wrapped around the front, with a glowing strip above it
      P.add(spec.bone, 'visor', unitSphere(18, 4, Math.PI * 0.08, Math.PI * 0.84, Math.PI * 0.30, Math.PI * 0.2), M4(top.clone().add(v3(0, -hy * 0.02, hz * 0.03)), null, v3(hx * 1.2 * wide, hy * 1.16, hz * 1.19)));
      P.add(spec.bone, 'glow', box_(hx * 1.5, hy * 0.05, hz * 0.06), M4(c.clone().add(v3(0, hy * 0.36, hz * 1.02)), eul(-0.35)));
    }
    if (H.jaw) {
      P.add(spec.bone, 'dark', rbox(hx * 1.1, hy * 0.18, hz * 0.34, 0.01), M4(c.clone().add(v3(0, -hy * 0.82, hz * 0.72)), eul(0.25)));
      for (const sd of [1, -1]) P.add(spec.bone, 'dark', rbox(hx * 0.1, hy * 0.5, hz * 0.55, 0.008), M4(c.clone().add(v3(sd * hx * 1.12, -hy * 0.35, -hz * 0.1))));
    } else if (H.visor) {   // no jaw block (Kestrel): a light cheek guard each side and the lower face stays bare
      for (const sd of [1, -1]) P.add(spec.bone, 'plate', rbox(hx * 0.12, hy * 0.62, hz * 0.7, 0.008), M4(c.clone().add(v3(sd * hx * 1.14, -hy * 0.1, -hz * 0.05))));
    }
  } else {
    // open face: a circlet round the brow, a rear cap behind the ears; the hair shows above, the face is bare
    P.add(spec.bone, 'trim', new THREE.TorusGeometry(1, 0.12, 5, 20).rotateX(Math.PI / 2), M4(c.clone().add(v3(0, hy * 0.3, -hz * 0.04)), null, v3(hx * 1.13, hy * 0.5, hz * 1.13)));
    P.add(spec.bone, 'plate', unitSphere(14, 6, Math.PI * 1.08, Math.PI * 0.84, Math.PI * 0.18, Math.PI * 0.38), M4(top, null, v3(hx * 1.16, hy * 1.12, hz * 1.14)));
    P.add(spec.bone, 'dark', rbox(hx * 1.0, hy * 0.28, hz * 0.34, 0.01), M4(c.clone().add(v3(0, -hy * 0.62, -hz * 0.95))));   // a nape guard
    if (H.ear) for (const sd of [1, -1]) P.add(spec.bone, 'plate', rbox(hx * 0.16, hy * 0.55, hz * 0.5, 0.012), M4(c.clone().add(v3(sd * hx * 1.12, -hy * 0.02, -hz * 0.06))));
    if (H.goggles) {   // pushed up on the forehead
      P.add(spec.bone, 'visor', unitSphere(18, 3, Math.PI * 0.1, Math.PI * 0.8, Math.PI * 0.22, Math.PI * 0.12), M4(top.clone().add(v3(0, hy * 0.12, hz * 0.06)), null, v3(hx * 1.2, hy * 1.2, hz * 1.19)));
      P.add(spec.bone, 'glow', box_(hx * 1.2, hy * 0.04, hz * 0.05), M4(c.clone().add(v3(0, hy * 0.62, hz * 0.98)), eul(-0.7)));
    }
  }
  if (H.brute) {   // a heavy brow ridge, and tusks on a closed jaw
    P.add(spec.bone, 'dark', rbox(hx * 2.2, hy * 0.17, hz * 0.34, 0.012), M4(c.clone().add(v3(0, hy * 0.2, hz * 0.97)), eul(-0.15)));
    P.add(spec.bone, 'trim', rbox(hx * 2.3, hy * 0.06, hz * 0.2, 0.01), M4(c.clone().add(v3(0, hy * 0.33, hz * 0.9)), eul(-0.3)));
    if (H.tusks) for (const sd of [1, -1]) P.add(spec.bone, 'trim', new THREE.ConeGeometry(hx * 0.1, hy * 0.5, 5).rotateX(Math.PI), M4(c.clone().add(v3(sd * hx * 0.62, -hy * 0.98, hz * 0.8)), eul(-0.35, 0, sd * 0.2)));
  }
  if (H.nodes) {   // implant nodes at the temples: a dark housing with a lit core and a light rail up the side
    for (const sd of [1, -1]) {
      P.add(spec.bone, 'dark', unitSphere(8, 6), M4(c.clone().add(v3(sd * hx * 1.12, hy * 0.18, hz * 0.12)), null, v3(hx * 0.2, hy * 0.2, hz * 0.2)));
      P.add(spec.bone, 'glow', unitSphere(8, 6), M4(c.clone().add(v3(sd * hx * 1.27, hy * 0.18, hz * 0.12)), null, v3(hx * 0.1, hy * 0.1, hy * 0.1)));
      P.add(spec.bone, 'glow', box_(0.007, hy * 0.7, 0.007), M4(c.clone().add(v3(sd * hx * 1.05, hy * 0.62, hz * 0.1)), eul(0, 0, sd * 0.35)));
    }
  }
  if (H.gem) P.add(spec.bone, 'glow', unitSphere(6, 4), M4(c.clone().add(v3(0, hy * 0.36, hz * 1.05)), null, v3(hx * 0.1, hy * 0.14, hx * 0.08)));
  if (H.crest === 'ridge') P.add(spec.bone, 'trim', rbox(hx * 0.26, hy * 0.2, hz * 1.5, 0.008), M4(c.clone().add(v3(0, hy * 1.08, -hz * 0.05))));
  if (H.crest === 'fin') {   // a tall blade swept back over the skull, with a lit edge: the Kestrel's mark
    const y0 = c.y + hy * 0.95, z0 = c.z + hz * 0.55, z1 = c.z - hz * 1.0;
    P.add(spec.bone, 'trim', blade(v3(c.x, y0, z0), v3(c.x, y0 - hy * 0.04, z1), v3(c.x, y0 + hy * 1.1, z1 - hz * 0.95), hx * 0.12));
    P.add(spec.bone, 'glow', blade(v3(c.x, y0 + hy * 0.04, c.z + hz * 0.1), v3(c.x, y0 + hy * 0.04, z1 + hz * 0.3), v3(c.x, y0 + hy * 0.62, z1 - hz * 0.5), hx * 0.16));
  }
  if (ctx.faction === 'unbound' && !H.open && !H.crest && !H.brute) {   // a single side lamp and a bent aerial: mismatched, field-repaired
    P.add(spec.bone, 'dark', new THREE.CylinderGeometry(hx * 0.12, hx * 0.14, hz * 0.4, 8).rotateX(Math.PI / 2), M4(c.clone().add(v3(hx * 1.12, hy * 0.2, hz * 0.55))));
    P.add(spec.bone, 'glow', new THREE.CircleGeometry(hx * 0.11, 8), M4(c.clone().add(v3(hx * 1.12, hy * 0.2, hz * 0.76))));
    P.add(spec.bone, 'trim', new THREE.CylinderGeometry(0.006, 0.008, hy * 1.5, 5), M4(c.clone().add(v3(-hx * 0.9, hy * 1.4, -hz * 0.7)), eul(0.3, 0, 0.18)));
  }
}
const box_ = box;   // (`box` is shadowed by local variables in the builders)

export const BUILD = {
  helmet,

  chest(P, spec, ctx) {
    // measured: the torso between the bottom rib and the collar bone. Front and back plates wrap the silhouette; dark side
    // panels close the gap under the arms; a glowing core stripe and ribs on the front.
    const names = spec.names, y0 = worldPos(ctx.bones.get(san(spec.from))).y + spec.y0, y1 = worldPos(ctx.bones.get(san(spec.to))).y + spec.y1;
    const { cx, cz, rad } = ctx.polar(names, (y0 + y1) / 2), mid = (y0 + y1) / 2;
    const th = spec.thick ?? 1, t1 = 0.03 * th, t2 = 0.028 * th;
    P.add(spec.bone, 'plate', shell(ctx, names, mid, y1, -1.15, 1.15, 0.012, t1, { rows: 5, cols: 14 }));
    P.add(spec.bone, 'plate', shell(ctx, names, y0 + 0.02, mid, -1.1, 1.1, 0.01, t2, { rows: 3, cols: 14 }), null);
    if (spec.back !== false) P.add(spec.bone, 'plate', shell(ctx, names, y0, y1, Math.PI - 1.05, Math.PI + 1.05, 0.012, t1, { rows: 6, cols: 12 }));   // back plate
    for (const sd of [1, -1]) P.add(spec.bone, 'dark', shell(ctx, names, y0, y1 - 0.07, sd * 1.19, sd * 1.95, 0.008, 0.016, { rows: 4, cols: 3 }));
    const front = cz + rad(0) + 0.015 + t1 * 1.1, w = rad(Math.PI / 2) + 0.01;
    if (spec.core !== false) {
      P.add(spec.bone, 'trim', rbox(w * 0.34, (y1 - y0) * 0.45, 0.018, 0.006), M4(v3(cx, mid + (y1 - y0) * 0.12, front + 0.004)));
      P.add(spec.bone, 'glow', box(w * 0.07, (y1 - y0) * 0.36, 0.012), M4(v3(cx, mid + (y1 - y0) * 0.12, front + 0.016)));
    }
    P.add(spec.bone, 'trim', box(w * 1.6, 0.018, 0.02), M4(v3(cx, y1 - 0.045, cz + rad(0) + 0.012 + t1 * 1.1), eul(-0.1)));
  },

  collar(P, spec, ctx) {   // a ring round the base of the neck that hides the seam between suit and skin
    const a = worldPos(ctx.bones.get(san(spec.bone))), r = ctx.limbR({ bone: spec.bone, child: spec.child }, 0.2);
    P.add(spec.bone, 'dark', new THREE.CylinderGeometry(r * 1.0 + 0.018, r * 1.18 + 0.022, spec.h, 16, 1, true), M4(a.clone().add(v3(0, spec.dy, 0.0))));
    P.add(spec.bone, 'trim', new THREE.TorusGeometry(r * 1.0 + 0.021, 0.006, 4, 16).rotateX(Math.PI / 2), M4(a.clone().add(v3(0, spec.dy + spec.h / 2, 0))));
  },

  belt(P, spec, ctx) {
    const names = spec.names, yb = worldPos(ctx.bones.get(san(spec.at))).y + spec.y0, h = spec.h;
    const { cx, cz, rad } = ctx.polar(names, yb + h / 2);
    P.add(spec.bone, 'dark', shell(ctx, names, yb, yb + h, 0, Math.PI * 2, 0.012, 0.022, { rows: 1, cols: 20 }));
    P.add(spec.bone, 'trim', rbox(0.1, h * 0.8, 0.03, 0.008), M4(v3(cx, yb + h / 2, cz + rad(0) + 0.05)));
    for (const sd of [1, -1]) P.add(spec.bone, 'dark', rbox(0.07, h * 1.2, 0.11, 0.012), M4(v3(cx + sd * (rad(sd * Math.PI / 2) + 0.05), yb + h * 0.4, cz + 0.02)));   // side pouches
    P.add(spec.bone, 'plate', shell(ctx, names, yb - 0.09, yb, -0.6, 0.6, 0.012, 0.02, { rows: 2, cols: 6 }));   // a short front skirt
  },

  pack(P, spec, ctx) {
    // a box on the back between the shoulder blades and the small of the back, standing off the measured back by its own depth
    const y0 = worldPos(ctx.bones.get(san(spec.from))).y + spec.y0, y1 = worldPos(ctx.bones.get(san(spec.to))).y + spec.y1, hy = (y1 - y0) / 2, my = (y0 + y1) / 2;
    const { cx, cz, rad } = ctx.polar(spec.names, my), hx = (rad(Math.PI / 2) + rad(-Math.PI / 2)) / 2 * 0.62;
    const back = v3(cx, my, cz - rad(Math.PI) - 0.1);
    P.add(spec.bone, 'dark', rbox(hx * 1.5, hy * 2, 0.17, 0.04), M4(back));
    for (const sd of [1, -1]) {   // two cells and their glowing caps
      P.add(spec.bone, 'plate', new THREE.CylinderGeometry(0.05, 0.05, hy * 1.9, 10), M4(back.clone().add(v3(sd * hx * 0.55, 0, -0.12))));
      P.add(spec.bone, 'glow', new THREE.CircleGeometry(0.04, 10).rotateX(-Math.PI / 2), M4(back.clone().add(v3(sd * hx * 0.55, hy * 0.95 + 0.002, -0.12))));
    }
    P.add(spec.bone, 'trim', box(hx * 1.2, 0.025, 0.2), M4(back.clone().add(v3(0, hy * 0.9, 0))));
    if (ctx.faction === 'unbound') P.add(spec.bone, 'trim', rbox(hx * 0.9, hy * 0.7, 0.14, 0.02), M4(back.clone().add(v3(hx * 0.1, -hy * 0.1, -0.14)), eul(0, 0, 0.08)));   // lashed-on bedroll
    else P.add(spec.bone, 'trim', new THREE.CylinderGeometry(0.008, 0.008, hy * 1.8, 5), M4(back.clone().add(v3(hx * 0.8, hy * 1.2, -0.05))));   // aerial
  },

  pauldron(P, spec, ctx) {
    const p0 = worldPos(ctx.bones.get(san(spec.arm))), r = ctx.radius({ bone: spec.arm }, spec.child);
    const sd = spec.side, R = r * 1.85 * (spec.size ?? 1), layers = spec.layers ?? 3;
    const uneven = ctx.faction === 'unbound' && sd < 0;   // the Unbound's right plate is a salvaged mismatch
    const q = eul(0, 0, -sd * 0.42);
    const at = p0.clone().add(v3(sd * r * 0.5, r * 0.9, 0));
    const dome = (k, dy, mat) => P.add(spec.bone, mat, unitSphere(14, 6, 0, Math.PI * 2, 0, Math.PI / 2), M4(at.clone().add(v3(sd * dy * 0.4, -dy, 0)), q, v3(R * k * 1.08, R * k * 0.62, R * k * 1.0)));
    dome(1.0, 0, uneven ? 'patch' : 'plate');
    if (layers > 1) dome(0.9, R * 0.3, 'plate');
    if (layers > 2) dome(0.78, R * 0.58, 'dark');
    P.add(spec.bone, 'trim', new THREE.TorusGeometry(R * 0.96, R * 0.05, 4, 20).rotateX(Math.PI / 2), M4(at.clone().add(v3(0, 0.001, 0)), q, v3(1.08, 1, 1)));
    for (let i = 0; i < (spec.spikes ?? 0); i++) {   // Graven: horn-like spikes along the crown
      const f = (i - ((spec.spikes - 1) / 2)) * 0.5;
      P.add(spec.bone, 'trim', new THREE.ConeGeometry(R * 0.09, R * 0.5, 5), M4(at.clone().add(v3(sd * R * 0.02, R * 0.56, f * R)), eul(f * 0.5, 0, -sd * 0.25)));
    }
  },

  sleeve(P, spec, ctx) {
    const a = worldPos(ctx.bones.get(san(spec.bone))), b = worldPos(ctx.bones.get(san(spec.child)));
    const dir = b.clone().sub(a), len = dir.length();
    const r0 = ctx.limbR(spec, spec.from) * spec.r + spec.pad, r1 = ctx.limbR(spec, spec.to) * spec.r + spec.pad;
    const l = len * (spec.to - spec.from), mid = a.clone().addScaledVector(dir, (spec.from + spec.to) / 2);
    const q = alongY(dir);
    const mat = spec.mat === 'plate' && ctx.faction === 'unbound' && /L$/.test(spec.id) && /greave|bracer/.test(spec.id) ? 'patch' : spec.mat;
    // CylinderGeometry: radiusTop is at +Y (toward the child)
    P.add(spec.bone, mat, new THREE.CylinderGeometry(r1, r0, l, 16, 1, true), M4(mid, q));
    P.add(spec.bone, mat, new THREE.CylinderGeometry(r1 + 0.012, r0 + 0.012, l, 16, 1, true), M4(mid, q));   // a second shell: a visible thickness
    if (spec.trim) {
      for (const [f, rr] of [[spec.from, r0], [spec.to, r1]]) P.add(spec.bone, 'trim', new THREE.TorusGeometry(rr + 0.012, rr * 0.06, 4, 16).rotateX(Math.PI / 2), M4(a.clone().addScaledVector(dir, f), q));
      P.add(spec.bone, 'glow', box((r0 + r1) * 0.06, l * 0.5, 0.01), M4(mid.clone().add(v3(0, 0, (r0 + r1) / 2 + 0.013)), q));
    }
  },

  knee(P, spec, ctx) {
    const p = worldPos(ctx.bones.get(san(spec.bone))), k = spec.size ?? 1;
    const pts = [...(ctx.groups.get(san(spec.bone)) || []), ...(ctx.groups.get(san(spec.thigh)) || [])].filter((q) => Math.abs(q.y - p.y) < 0.07);
    const b = boxOf(pts), w = b.max.x - b.min.x, cxm = (b.max.x + b.min.x) / 2;
    const zf = b.max.z;
    P.add(spec.bone, 'plate', rbox(w * 0.95 * k, 0.15 * k, 0.06 * k, 0.02), M4(v3(cxm, p.y + 0.01, zf + 0.012), eul(-0.1)));
    P.add(spec.bone, 'trim', rbox(w * 0.62 * k, 0.03, 0.04, 0.01), M4(v3(cxm, p.y + 0.07 * k, zf + 0.04 * k), eul(-0.1)));
    if (spec.spike) P.add(spec.bone, 'trim', new THREE.ConeGeometry(0.035 * k, 0.1 * k, 5).rotateX(Math.PI / 2), M4(v3(cxm, p.y + 0.01, zf + 0.05 * k + 0.05)));
  },

  boot(P, spec, ctx) {
    const pts = [...(ctx.groups.get(san(spec.bone)) || []), ...(ctx.groups.get(san(spec.child)) || [])];
    const b = boxOf(pts), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    const k = spec.size ?? 1;
    P.add(spec.bone, 'dark', rbox(s.x * 1.22 * k, s.y * 1.12, s.z * 1.08 * k, 0.025), M4(c.clone().add(v3(0, -s.y * 0.0, s.z * 0.02))));
    if (spec.light) return;   // a bare sole and upper only
    P.add(spec.bone, 'plate', rbox(s.x * 1.05 * k, s.y * 0.35, s.z * 0.55 * k, 0.02), M4(c.clone().add(v3(0, s.y * 0.38, s.z * 0.18))));
    P.add(spec.bone, 'trim', box(s.x * 1.26 * k, s.y * 0.13, s.z * 1.12 * k), M4(c.clone().add(v3(0, -s.y * 0.5, 0))));
  },

  // ---- Q.4: parts that only some races wear
  gauntlet(P, spec, ctx) {   // a plate over the back of the hand and the knuckles (Graven fists)
    const side = /_l$/.test(spec.bone) ? 'l' : 'r';
    const fingers = [...ctx.groups.keys()].filter((n) => new RegExp(`^(thumb|index|middle|ring|pinky)_\\d\\d_${side}$`).test(n));
    const b = ctx.box({ bone: spec.bone, also: fingers }), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()), k = spec.size ?? 1;
    const along = s.x >= s.z ? 'x' : 'z', sg = Math.sign(worldPos(ctx.bones.get(san(spec.bone))).x) || 1;
    P.add(spec.bone, 'plate', rbox(s.x * (along === 'x' ? 0.62 : 1.0) * k, s.y * 0.5 * k, s.z * (along === 'x' ? 1.0 : 0.62) * k, 0.012), M4(c.clone().add(v3(0, s.y * 0.34, 0))));
    P.add(spec.bone, 'trim', rbox(s.x * (along === 'x' ? 0.18 : 1.05) * k, s.y * 0.62 * k, s.z * (along === 'x' ? 1.05 : 0.18) * k, 0.01), M4(c.clone().add(v3(along === 'x' ? sg * s.x * 0.3 : 0, s.y * 0.1, along === 'x' ? 0 : s.z * 0.3))));   // knuckle bar
  },

  gorget(P, spec, ctx) {   // a yoke over the shoulders and base of the neck
    const y1 = worldPos(ctx.bones.get(san('clavicle_l'))).y + 0.015;
    P.add(spec.bone, 'plate', shell(ctx, spec.names, y1 - 0.1, y1, 0, Math.PI * 2, 0.012, 0.032, { rows: 2, cols: 20 }));
    P.add(spec.bone, 'trim', shell(ctx, spec.names, y1 - 0.012, y1, 0, Math.PI * 2, 0.04, 0.012, { rows: 1, cols: 20 }));
  },

  spire(P, spec, ctx) {   // Lumen: a slim lattice rail down the back that carries the nano-lattice, in place of a pack
    const y0 = worldPos(ctx.bones.get(san(spec.from))).y - 0.02, y1 = worldPos(ctx.bones.get(san(spec.to))).y + 0.03, hy = (y1 - y0) / 2, my = (y0 + y1) / 2;
    const { cx, cz, rad } = ctx.polar(spec.names, my);
    const back = v3(cx, my, cz - rad(Math.PI) - 0.035);
    P.add(spec.bone, 'dark', rbox(0.1, hy * 2, 0.045, 0.012), M4(back));
    P.add(spec.bone, 'plate', rbox(0.2, hy * 0.7, 0.03, 0.01), M4(back.clone().add(v3(0, hy * 0.55, 0.0))));
    for (const sd of [1, -1]) P.add(spec.bone, 'glow', box(0.008, hy * 1.8, 0.01), M4(back.clone().add(v3(sd * 0.032, 0, -0.026))));
    P.add(spec.bone, 'glow', unitSphere(8, 6), M4(back.clone().add(v3(0, hy * 0.55, -0.026)), null, v3(0.028, 0.028, 0.012)));
  },

  lines(P, spec, ctx) {   // a light line down a limb (Lumen suit)
    const a = worldPos(ctx.bones.get(san(spec.bone))), b = worldPos(ctx.bones.get(san(spec.child)));
    const dir = b.clone().sub(a), len = dir.length(), arm = Math.abs(dir.y) < Math.abs(dir.x);
    const out = arm ? v3(0, 1, 0) : v3(spec.side, 0, 0);
    const mid = (spec.from + spec.to) / 2, l = len * (spec.to - spec.from);
    const rr = ctx.limbR(spec, mid) + 0.008;
    const q = alongY(dir);
    P.add(spec.bone, 'glow', box(0.011, l, 0.006), M4(a.clone().addScaledVector(dir, mid).addScaledVector(out, rr), q));
  },

  fin(P, spec, ctx) {   // Kestrel: a swept blade off the back of the forearm and the calf
    const a = worldPos(ctx.bones.get(san(spec.bone))), b = worldPos(ctx.bones.get(san(spec.child)));
    const dir = b.clone().sub(a), len = dir.length(), arm = Math.abs(dir.y) < Math.abs(dir.x);
    const out = arm ? v3(0, 0.5, -1).normalize() : v3(spec.side * 0.4, 0, -1).normalize();
    const f0 = spec.from, rr = ctx.limbR(spec, 0.5) + 0.01;
    const p0 = a.clone().addScaledVector(dir, f0 * 1).addScaledVector(out, rr);
    const p1 = a.clone().addScaledVector(dir, spec.to ?? 0.97).addScaledVector(out, rr);
    const tip = a.clone().addScaledVector(dir, f0 - 0.1).addScaledVector(out, rr + len * spec.len * 0.45);
    P.add(spec.bone, 'trim', blade(p0, p1, tip, spec.w ?? 0.009));
  },

  sash(P, spec, ctx) {   // Kestrel: a bandolier across the chest, in place of the heavy plates
    const y0 = worldPos(ctx.bones.get(san('spine_01'))).y, y1 = worldPos(ctx.bones.get(san('clavicle_l'))).y;
    const my = (y0 + y1) / 2, { cx, cz, rad } = ctx.polar(spec.names, my);
    const front = v3(cx, my, cz + rad(0) + 0.05);
    P.add(spec.bone, 'dark', rbox(0.05, (y1 - y0) * 1.5, 0.02, 0.006), M4(front, eul(0, 0, 0.62)));
    P.add(spec.bone, 'trim', box(0.06, 0.06, 0.03), M4(front.clone().add(v3(0.04, 0.045, 0.012)), eul(0, 0, 0.62)));
    P.add(spec.bone, 'glow', box(0.02, 0.02, 0.012), M4(front.clone().add(v3(0.04, 0.045, 0.03)), eul(0, 0, 0.62)));
  },
};

// ------------------------------------------------------------------ build and materials

const matCache = new Map();
// The match draws armour with the worn node surface (surface-detail.js `moulded`); the menu's race preview has a classic WebGL renderer,
// which cannot draw node materials, so it keeps the plain one. game.js switches this on for as long as a match runs.
export const armourDetail = { on: false };
const WORN = { plate: 1, dark: 1, trim: 1, patch: 1 };   // glow and visor stay clean
export function armourMaterial(faction, key) {
  const worn = armourDetail.on && WORN[key], id = `${faction}/${key}${worn ? '/worn' : ''}`;
  if (!matCache.has(id)) {
    const F = Q_FACTIONS[faction];
    const def = key === 'patch' ? (F.patch || F.plate) : F[key];
    const { emissive, emissiveIntensity, ...rest } = def;
    const m = worn ? moulded(new MeshStandardNodeMaterial(), { ...Q_WEAR[faction], base: rest.color, rough: rest.roughness, metalness: rest.metalness }) : new THREE.MeshStandardMaterial({ ...rest, ...(emissive ? { emissive, emissiveIntensity } : {}), side: THREE.FrontSide });
    matCache.set(id, m);
  }
  return matCache.get(id);
}

/** The parts of an armour style: Q_ARMOUR without the helmet, minus what the style skips, with its overrides, plus its extras. */
export function specsFor(styleId) {
  const S = Q_ARMOUR_STYLES[styleId] || Q_ARMOUR_STYLES.standard;
  return [...Q_ARMOUR.filter((p) => p.kind !== 'helmet' && !S.skip.includes(p.id)).map((p) => ({ ...p, ...(S.over[p.id] || {}) })), ...S.add];
}

const ctxs = new Map();   // body|faction -> the measuring context of that rest-pose body
export function contextFor(root, bodyKey, faction) {
  const key = `${bodyKey}|${faction}`;
  if (ctxs.has(key)) return ctxs.get(key);
  const { groups, bones } = measureBody(root);
  const bonesBySan = new Map([...bones].map(([n, b]) => [n, b]));
  const polarCache = new Map();
  const ctx = {
    faction, groups, bones: bonesBySan,
    /** Silhouette of the listed bone groups around height y: its centre (x, z) and the radius `rad(phi)` out to the skin at angle phi (0 = +Z, pi/2 = +X). */
    polar(names, y, band = 0.03) {
      const key = `${names.join()}|${y.toFixed(4)}`;
      if (polarCache.has(key)) return polarCache.get(key);
      const pts = names.flatMap((n) => groups.get(san(n)) || []).filter((q) => Math.abs(q.y - y) < band);
      const b = boxOf(pts.length ? pts : [v3(0, y, 0)]);
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      const N = 36, bins = new Float32Array(N).fill(0);
      for (const q of pts) {
        const dx = q.x - cx, dz = q.z - cz, ph = Math.atan2(dx, dz), r = Math.hypot(dx, dz);
        const i = Math.round(((ph + Math.PI) / (2 * Math.PI)) * N) % N;
        for (const j of [i - 1, i, i + 1]) { const k = (j + N) % N; if (r > bins[k]) bins[k] = r; }   // widen each bin by one neighbour: no gaps
      }
      const fallback = Math.max(...bins) || 0.1;
      for (let i = 0; i < N; i++) if (!bins[i]) bins[i] = fallback * 0.8;
      for (let pass = 0; pass < 2; pass++) { const c = Float32Array.from(bins); for (let i = 0; i < N; i++) bins[i] = (c[(i + N - 1) % N] + 2 * c[i] + c[(i + 1) % N]) / 4; }   // smooth: no ragged plate edges
      const rad = (phi) => {
        const t = (((phi + Math.PI) / (2 * Math.PI)) % 1 + 1) % 1 * N, i = Math.floor(t) % N, f = t - Math.floor(t);
        const a = bins[i] || fallback, c = bins[(i + 1) % N] || fallback;
        return a + (c - a) * f;
      };
      const res = { cx, cz, rad };
      polarCache.set(key, res);
      return res;
    },
    /** Radius of the limb of `spec.bone` at fraction f of its length toward `spec.child` (95th percentile of the skin around that slice). */
    limbR(spec, f) {
      const pts = groups.get(san(spec.bone)) || [];
      const a = worldPos(bonesBySan.get(san(spec.bone))), b = worldPos(bonesBySan.get(san(spec.child))), ab = b.clone().sub(a), len2 = ab.lengthSq() || 1;
      const ds = [];
      for (const p of pts) {
        const t = _c.copy(p).sub(a).dot(ab) / len2;
        if (Math.abs(t - f) > 0.09) continue;
        ds.push(_c.copy(a).addScaledVector(ab, t).distanceTo(p));
      }
      ds.sort((x, y) => x - y);
      return ds.length ? ds[Math.floor(ds.length * 0.92)] : 0.05;
    },
    box(spec) { return boxOf([spec.bone, ...(spec.also || [])].flatMap((n) => groups.get(san(n)) || [])); },
    radius(spec, childName) {
      const a = worldPos(bonesBySan.get(san(spec.bone))), cb = bonesBySan.get(san(childName));
      const b = cb ? worldPos(cb) : a.clone().add(v3(0, -0.2, 0));
      return limbRadius(groups.get(san(spec.bone)) || [], a, b);
    },
  };
  ctxs.set(key, ctx);
  return ctx;
}

/** Merge Pieces into bone-local geometries grouped by (bone, mat). */
export function bakeParts(P, ctx) {
  const out = [];
  const byKey = new Map();
  for (const it of P.list) { const k = `${it.bone}|${it.mat}`; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(it.geo); }
  for (const [k, geos] of byKey) {
    const [boneName, mat] = k.split('|');
    const bone = ctx.bones.get(san(boneName));
    if (!bone) { console.warn('q-armour: no bone', boneName); continue; }
    const geo = mergeGeometries(geos, false);
    geo.applyMatrix4(bone.matrixWorld.clone().invert());
    geo.computeBoundingSphere();
    out.push({ bone: san(boneName), mat, geo });
  }
  return out;
}

const builds = new Map();   // body|faction|part -> [{ bone, mat, geo }] with geometry in bone-local space

/**
 * The armour parts of one (body, faction): the style's parts (`part` = 'style:<id>') or one helm (`part` = 'helm:<id>'), fitted to a
 * rest-pose copy of the body (`root`, not animated) and merged per (bone, material) into bone-local geometry. Cached.
 */
export function armourFor(root, faction, bodyKey, part) {
  const key = `${bodyKey}|${faction}|${part}`;
  if (builds.has(key)) return builds.get(key);
  const ctx = contextFor(root, bodyKey, faction);
  const P = new Pieces();
  const [kind, id] = part.split(':');
  if (kind === 'helm') BUILD.helmet(P, { ...Q_ARMOUR.find((p) => p.kind === 'helmet'), helm: id }, ctx);
  else {
    for (const spec of specsFor(id)) BUILD[spec.kind](P, spec, ctx);
    if (faction === 'unbound') {
      for (const p of Q_PATCHES) {
        const box = boxOf(ctx.groups.get(san(p.bone)) || []), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
        const at = c.clone().add(v3(p.at[0] * s.x, p.at[1] * s.y, p.at[2] * s.z + s.z * 0.1));
        P.add(p.bone, 'patch', rbox(p.size[0], p.size[1], 0.03, 0.006), M4(at, eul(0, 0, p.rot)));
      }
    }
  }
  const out = bakeParts(P, ctx);
  builds.set(key, out);
  return out;
}

/**
 * Skin bone-local `items` ([{ bone, mat, geo }]) rigidly (weight 1) to `template`'s body skeleton,
 * merged per material.
 */
export function skinItems(template, items) {
  let body = null;
  template.traverse((o) => { if (!body && o.isSkinnedMesh && o.userData.qrole === 'body') body = o; });
  template.updateMatrixWorld(true);
  const idx = new Map(body.skeleton.bones.map((b, i) => [b.name, i]));
  const bindInv = body.bindMatrix.clone().invert();
  const byMat = new Map();
  for (const it of items) {
    const bone = body.skeleton.bones[idx.get(it.bone)];
    if (!bone) continue;
    const g = it.geo.clone();
    // skinning computes bindInv * boneWorld * boneInverse * bind * v; with v = bindInv * boneInverse^-1 * L a vertex sits at boneWorld * L,
    // i.e. rigidly on its bone, whether or not the bones' rest pose equals the pose the body was bound in
    g.applyMatrix4(bindInv.clone().multiply(body.skeleton.boneInverses[idx.get(it.bone)].clone().invert()));
    const n = g.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = idx.get(it.bone); sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
    if (!byMat.has(it.mat)) byMat.set(it.mat, []);
    byMat.get(it.mat).push(g);
  }
  const out = [];
  for (const [mat, geos] of byMat) {
    const uvAll = geos.every((g) => g.attributes.uv);
    if (!uvAll) geos.forEach((g) => g.deleteAttribute('uv'));
    const geo = mergeGeometries(geos, false);
    geo.computeBoundingSphere();
    out.push({ mat, geo });
  }
  return out;
}

const skinBuilds = new Map();   // body|faction|style|helm -> [{ mat, geo }]: the armour as one skinned geometry per material (Q.2)

/**
 * The armour of (`faction`, `style`, `helm`) as ONE geometry per material, skinned rigidly (weight 1) to the bone each part sits on, in the
 * model space of the body mesh of `template`. A character then draws its whole armour in a handful of skinned meshes that share the body's
 * skeleton, instead of 40-odd small meshes hung on bones (Q.1): the draw calls of ten soldiers drop by about four fifths.
 */
function skinnedArmour(template, bodyKey, faction, style, helm) {
  const key = `${bodyKey}|${faction}|${style}|${helm}`;
  if (skinBuilds.has(key)) return skinBuilds.get(key);
  const items = [...armourFor(template, faction, bodyKey, `style:${style}`), ...armourFor(template, faction, bodyKey, `helm:${helm}`)];
  const out = skinItems(template, items);
  skinBuilds.set(key, out);
  return out;
}

/**
 * Put the armour on `scene` (a clone of the rest-pose body): one skinned mesh per material on the body's skeleton. `look` = { bodyKey,
 * faction, style, helm }. Returns the meshes.
 */
export function wearArmour(scene, look, template) {
  let body = null;
  scene.traverse((o) => { if (!body && o.isSkinnedMesh && o.userData.qrole === 'body') body = o; });
  const meshes = [];
  for (const it of skinnedArmour(template, look.bodyKey, look.faction, look.style, look.helm)) {
    const m = new THREE.SkinnedMesh(it.geo, armourMaterial(look.faction, it.mat));
    m.castShadow = true;
    m.frustumCulled = false;
    m.name = `armour-${it.mat}`;
    m.userData.qrole = 'armour';
    m.position.copy(body.position); m.quaternion.copy(body.quaternion); m.scale.copy(body.scale);   // the same place as the body mesh
    body.parent.add(m);
    m.bind(body.skeleton, body.bindMatrix);
    meshes.push(m);
  }
  return meshes;
}
