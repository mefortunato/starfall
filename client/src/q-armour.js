// Track Q.1 / Q.1b: procedural sci-fi armour for the Quaternius base characters (data in q-character-data.js).
//
// The parts are built once per faction against a rest-pose copy of the body: each part is fitted to what the skin really
// measures (vertices weighted to a bone, their bounding box and distance from the bone axis), drawn in model space, merged per
// (bone, material) and stored in the local space of its bone. Every character then just hangs those few meshes on its own bones,
// so the plates follow the animation with no skinning of their own and cost one draw call per bone and material.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Q_ARMOUR, Q_PATCHES, Q_FACTIONS } from './q-character-data.js';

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

class Pieces {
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
const rbox = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 3, r ?? Math.min(w, h, d) * 0.25);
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

const BUILD = {
  helmet(P, spec, ctx) {
    const box = ctx.box(spec), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const hx = s.x / 2, hy = s.y / 2, hz = s.z / 2;
    const top = c.clone().add(v3(0, hy * 0.06, -hz * 0.02));
    // shell: an ellipsoid dome over the skull, a squarer jaw block below
    const shell = new THREE.SphereGeometry(1, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.64);
    P.add(spec.bone, 'plate', shell, M4(top, null, v3(hx * 1.16, hy * 1.12, hz * 1.14)));
    P.add(spec.bone, 'plate', rbox(hx * 2.05, hy * 0.78, hz * 2.0, hx * 0.3), M4(c.clone().add(v3(0, -hy * 0.52, -hz * 0.06))));
    // visor: dark glass band wrapped around the front, with a glowing strip above it
    const visor = new THREE.SphereGeometry(1, 26, 8, Math.PI * 0.08, Math.PI * 0.84, Math.PI * 0.30, Math.PI * 0.2);   // phi = pi/2 is +Z
    P.add(spec.bone, 'visor', visor, M4(top.clone().add(v3(0, -hy * 0.02, hz * 0.03)), null, v3(hx * 1.2, hy * 1.16, hz * 1.19)));
    P.add(spec.bone, 'glow', rbox(hx * 1.5, hy * 0.05, hz * 0.06, 0.004), M4(c.clone().add(v3(0, hy * 0.36, hz * 1.02)), eul(-0.35)));
    // crest ridge along the top, chin guard, cheek vents
    P.add(spec.bone, 'trim', rbox(hx * 0.26, hy * 0.2, hz * 1.5, 0.008), M4(c.clone().add(v3(0, hy * 1.08, -hz * 0.05))));
    P.add(spec.bone, 'dark', rbox(hx * 1.1, hy * 0.18, hz * 0.34, 0.01), M4(c.clone().add(v3(0, -hy * 0.82, hz * 0.72)), eul(0.25)));
    for (const sd of [1, -1]) P.add(spec.bone, 'dark', rbox(hx * 0.1, hy * 0.5, hz * 0.55, 0.008), M4(c.clone().add(v3(sd * hx * 1.12, -hy * 0.35, -hz * 0.1))));
    if (ctx.faction === 'unbound') {   // a single side lamp and a bent aerial: mismatched, field-repaired
      P.add(spec.bone, 'dark', new THREE.CylinderGeometry(hx * 0.12, hx * 0.14, hz * 0.4, 12).rotateX(Math.PI / 2), M4(c.clone().add(v3(hx * 1.12, hy * 0.2, hz * 0.55))));
      P.add(spec.bone, 'glow', new THREE.CircleGeometry(hx * 0.11, 12), M4(c.clone().add(v3(hx * 1.12, hy * 0.2, hz * 0.76))));
      P.add(spec.bone, 'trim', new THREE.CylinderGeometry(0.006, 0.008, hy * 1.5, 6), M4(c.clone().add(v3(-hx * 0.9, hy * 1.4, -hz * 0.7)), eul(0.3, 0, 0.18)));
    }
  },

  chest(P, spec, ctx) {
    // measured: the torso between the bottom rib and the collar bone. Front and back plates wrap the silhouette; dark side
    // panels close the gap under the arms; a glowing core stripe and ribs on the front.
    const names = spec.names, y0 = worldPos(ctx.bones.get(san(spec.from))).y + spec.y0, y1 = worldPos(ctx.bones.get(san(spec.to))).y + spec.y1;
    const { cx, cz, rad } = ctx.polar(names, (y0 + y1) / 2), mid = (y0 + y1) / 2;
    P.add(spec.bone, 'plate', shell(ctx, names, mid, y1, -1.15, 1.15, 0.012, 0.03, { rows: 5, cols: 16 }));
    P.add(spec.bone, 'plate', shell(ctx, names, y0 + 0.02, mid, -1.1, 1.1, 0.01, 0.028, { rows: 4, cols: 16 }), null);
    P.add(spec.bone, 'plate', shell(ctx, names, y0, y1, Math.PI - 1.05, Math.PI + 1.05, 0.012, 0.03, { rows: 8, cols: 14 }));   // back plate
    for (const sd of [1, -1]) P.add(spec.bone, 'dark', shell(ctx, names, y0, y1 - 0.07, sd * 1.19, sd * 1.95, 0.008, 0.016, { rows: 6, cols: 4 }));
    const front = cz + rad(0) + 0.045, w = rad(Math.PI / 2) + 0.01;
    P.add(spec.bone, 'trim', rbox(w * 0.34, (y1 - y0) * 0.45, 0.018, 0.006), M4(v3(cx, mid + (y1 - y0) * 0.12, front + 0.004)));
    P.add(spec.bone, 'glow', rbox(w * 0.07, (y1 - y0) * 0.36, 0.012, 0.003), M4(v3(cx, mid + (y1 - y0) * 0.12, front + 0.016)));
    P.add(spec.bone, 'trim', rbox(w * 1.6, 0.018, 0.02, 0.006), M4(v3(cx, y1 - 0.045, cz + rad(0) + 0.043), eul(-0.1)));
  },

  collar(P, spec, ctx) {   // a ring round the base of the neck that hides the seam between suit and skin
    const a = worldPos(ctx.bones.get(san(spec.bone))), r = ctx.limbR({ bone: spec.bone, child: spec.child }, 0.2);
    P.add(spec.bone, 'dark', new THREE.CylinderGeometry(r * 1.0 + 0.018, r * 1.18 + 0.022, spec.h, 22, 1, true), M4(a.clone().add(v3(0, spec.dy, 0.0))));
    P.add(spec.bone, 'trim', new THREE.TorusGeometry(r * 1.0 + 0.021, 0.006, 6, 22).rotateX(Math.PI / 2), M4(a.clone().add(v3(0, spec.dy + spec.h / 2, 0))));
  },

  belt(P, spec, ctx) {
    const names = spec.names, yb = worldPos(ctx.bones.get(san(spec.at))).y + spec.y0, h = spec.h;
    const { cx, cz, rad } = ctx.polar(names, yb + h / 2);
    P.add(spec.bone, 'dark', shell(ctx, names, yb, yb + h, 0, Math.PI * 2, 0.012, 0.022, { rows: 2, cols: 28 }));
    P.add(spec.bone, 'trim', rbox(0.1, h * 0.8, 0.03, 0.008), M4(v3(cx, yb + h / 2, cz + rad(0) + 0.05)));
    for (const sd of [1, -1]) P.add(spec.bone, 'dark', rbox(0.07, h * 1.2, 0.11, 0.012), M4(v3(cx + sd * (rad(sd * Math.PI / 2) + 0.05), yb + h * 0.4, cz + 0.02)));   // side pouches
    P.add(spec.bone, 'plate', shell(ctx, names, yb - 0.09, yb, -0.6, 0.6, 0.012, 0.02, { rows: 3, cols: 8 }));   // a short front skirt
  },

  pack(P, spec, ctx) {
    // a box on the back between the shoulder blades and the small of the back, standing off the measured back by its own depth
    const y0 = worldPos(ctx.bones.get(san(spec.from))).y + spec.y0, y1 = worldPos(ctx.bones.get(san(spec.to))).y + spec.y1, hy = (y1 - y0) / 2, my = (y0 + y1) / 2;
    const { cx, cz, rad } = ctx.polar(spec.names, my), hx = (rad(Math.PI / 2) + rad(-Math.PI / 2)) / 2 * 0.62;
    const back = v3(cx, my, cz - rad(Math.PI) - 0.1);
    P.add(spec.bone, 'dark', rbox(hx * 1.5, hy * 2, 0.17, 0.04), M4(back));
    for (const sd of [1, -1]) {   // two cells and their glowing caps
      P.add(spec.bone, 'plate', new THREE.CylinderGeometry(0.05, 0.05, hy * 1.9, 14), M4(back.clone().add(v3(sd * hx * 0.55, 0, -0.12))));
      P.add(spec.bone, 'glow', new THREE.CircleGeometry(0.04, 14).rotateX(-Math.PI / 2), M4(back.clone().add(v3(sd * hx * 0.55, hy * 0.95 + 0.002, -0.12))));
    }
    P.add(spec.bone, 'trim', rbox(hx * 1.2, 0.025, 0.2, 0.01), M4(back.clone().add(v3(0, hy * 0.9, 0))));
    if (ctx.faction === 'unbound') P.add(spec.bone, 'trim', rbox(hx * 0.9, hy * 0.7, 0.14, 0.02), M4(back.clone().add(v3(hx * 0.1, -hy * 0.1, -0.14)), eul(0, 0, 0.08)));   // lashed-on bedroll
    else P.add(spec.bone, 'trim', new THREE.CylinderGeometry(0.008, 0.008, hy * 1.8, 6), M4(back.clone().add(v3(hx * 0.8, hy * 1.2, -0.05))));   // aerial
  },

  pauldron(P, spec, ctx) {
    const p0 = worldPos(ctx.bones.get(san(spec.arm))), r = ctx.radius({ bone: spec.arm }, spec.child);
    const sd = spec.side, R = r * 1.85;
    const uneven = ctx.faction === 'unbound' && sd < 0;   // the Unbound's right plate is a salvaged mismatch
    const q = eul(0, 0, -sd * 0.42);
    const at = p0.clone().add(v3(sd * r * 0.5, r * 0.9, 0));
    const dome = (k, dy, mat) => P.add(spec.bone, mat, new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), M4(at.clone().add(v3(sd * dy * 0.4, -dy, 0)), q, v3(R * k * 1.08, R * k * 0.62, R * k * 1.0)));
    dome(1.0, 0, uneven ? 'patch' : 'plate');
    dome(0.9, R * 0.3, 'plate');
    dome(0.78, R * 0.58, 'dark');
    P.add(spec.bone, 'trim', new THREE.TorusGeometry(R * 0.96, R * 0.05, 6, 28).rotateX(Math.PI / 2), M4(at.clone().add(v3(0, 0.001, 0)), q, v3(1.08, 1, 1)));
  },

  sleeve(P, spec, ctx) {
    const a = worldPos(ctx.bones.get(san(spec.bone))), b = worldPos(ctx.bones.get(san(spec.child)));
    const dir = b.clone().sub(a), len = dir.length();
    const r0 = ctx.limbR(spec, spec.from) * spec.r + spec.pad, r1 = ctx.limbR(spec, spec.to) * spec.r + spec.pad;
    const l = len * (spec.to - spec.from), mid = a.clone().addScaledVector(dir, (spec.from + spec.to) / 2);
    const q = alongY(dir);
    const mat = spec.mat === 'plate' && ctx.faction === 'unbound' && /L$/.test(spec.id) && /greave|bracer/.test(spec.id) ? 'patch' : spec.mat;
    // CylinderGeometry: radiusTop is at +Y (toward the child)
    P.add(spec.bone, mat, new THREE.CylinderGeometry(r1, r0, l, 24, 1, true), M4(mid, q));
    P.add(spec.bone, mat, new THREE.CylinderGeometry(r1 + 0.012, r0 + 0.012, l, 24, 1, true), M4(mid, q));   // a second shell: a visible thickness
    if (spec.trim) {
      for (const [f, rr] of [[spec.from, r0], [spec.to, r1]]) P.add(spec.bone, 'trim', new THREE.TorusGeometry(rr + 0.012, rr * 0.06, 6, 24).rotateX(Math.PI / 2), M4(a.clone().addScaledVector(dir, f), q));
      P.add(spec.bone, 'glow', rbox((r0 + r1) * 0.06, l * 0.5, 0.01, 0.003), M4(mid.clone().add(v3(0, 0, (r0 + r1) / 2 + 0.013)), q));
    }
  },

  knee(P, spec, ctx) {
    const p = worldPos(ctx.bones.get(san(spec.bone)));
    const pts = [...(ctx.groups.get(san(spec.bone)) || []), ...(ctx.groups.get(san(spec.thigh)) || [])].filter((q) => Math.abs(q.y - p.y) < 0.07);
    const b = boxOf(pts), w = b.max.x - b.min.x, cxm = (b.max.x + b.min.x) / 2;
    const zf = b.max.z;
    P.add(spec.bone, 'plate', rbox(w * 0.95, 0.15, 0.06, 0.02), M4(v3(cxm, p.y + 0.01, zf + 0.012), eul(-0.1)));
    P.add(spec.bone, 'trim', rbox(w * 0.62, 0.03, 0.04, 0.01), M4(v3(cxm, p.y + 0.07, zf + 0.04), eul(-0.1)));
  },

  boot(P, spec, ctx) {
    const pts = [...(ctx.groups.get(san(spec.bone)) || []), ...(ctx.groups.get(san(spec.child)) || [])];
    const b = boxOf(pts), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    P.add(spec.bone, 'dark', rbox(s.x * 1.22, s.y * 1.12, s.z * 1.08, 0.025), M4(c.clone().add(v3(0, -s.y * 0.0, s.z * 0.02))));
    P.add(spec.bone, 'plate', rbox(s.x * 1.05, s.y * 0.35, s.z * 0.55, 0.02), M4(c.clone().add(v3(0, s.y * 0.38, s.z * 0.18))));
    P.add(spec.bone, 'trim', rbox(s.x * 1.26, s.y * 0.13, s.z * 1.12, 0.01), M4(c.clone().add(v3(0, -s.y * 0.5, 0))));
  },
};

// ------------------------------------------------------------------ build and materials

const matCache = new Map();
export function armourMaterial(faction, key) {
  const id = `${faction}/${key}`;
  if (!matCache.has(id)) {
    const F = Q_FACTIONS[faction];
    const def = key === 'patch' ? (F.patch || F.plate) : F[key];
    const { emissive, emissiveIntensity, ...rest } = def;
    const m = new THREE.MeshStandardMaterial({ ...rest, ...(emissive ? { emissive, emissiveIntensity } : {}), side: THREE.FrontSide });
    matCache.set(id, m);
  }
  return matCache.get(id);
}

const builds = new Map();   // faction -> [{ bone, mat, geo }] with geometry in bone-local space

/** Armour of `faction` fitted to a rest-pose copy of the body (`root`, not animated). Cached per faction. */
export function armourFor(root, faction) {
  if (builds.has(faction)) return builds.get(faction);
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
  const P = new Pieces();
  for (const spec of Q_ARMOUR) BUILD[spec.kind](P, spec, ctx);
  if (faction === 'unbound') {
    for (const p of Q_PATCHES) {
      const box = boxOf(groups.get(san(p.bone)) || []), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
      const at = c.clone().add(v3(p.at[0] * s.x, p.at[1] * s.y, p.at[2] * s.z + s.z * 0.1));
      P.add(p.bone, 'patch', rbox(p.size[0], p.size[1], 0.03, 0.006), M4(at, eul(0, 0, p.rot)));
    }
  }
  // merge per (bone, material), then into bone-local space
  const out = [];
  const byKey = new Map();
  for (const it of P.list) { const k = `${it.bone}|${it.mat}`; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(it.geo); }
  for (const [k, geos] of byKey) {
    const [boneName, mat] = k.split('|');
    const bone = bonesBySan.get(san(boneName));
    if (!bone) { console.warn('q-armour: no bone', boneName); continue; }
    const geo = mergeGeometries(geos, false);
    geo.applyMatrix4(bone.matrixWorld.clone().invert());
    geo.computeBoundingSphere();
    out.push({ bone: san(boneName), mat, geo });
  }
  builds.set(faction, out);
  return out;
}

const skinBuilds = new Map();   // faction -> [{ mat, geo }]: the armour as one skinned geometry per material (Q.2)

/**
 * The armour of `faction` as ONE geometry per material, skinned rigidly (weight 1) to the bone each part sits on, in the model space of
 * the body mesh of `template`. A character then draws its whole armour in a handful of skinned meshes that share the body's skeleton,
 * instead of 40-odd small meshes hung on bones (Q.1): the draw calls of ten soldiers drop by about four fifths.
 */
function skinnedArmour(template, faction) {
  if (skinBuilds.has(faction)) return skinBuilds.get(faction);
  const items = armourFor(template, faction);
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
  skinBuilds.set(faction, out);
  return out;
}

/** Put the armour of `faction` on `scene` (a clone of the rest-pose body): one skinned mesh per material on the body's skeleton. Returns the meshes. */
export function wearArmour(scene, faction, template) {
  let body = null;
  scene.traverse((o) => { if (!body && o.isSkinnedMesh && o.userData.qrole === 'body') body = o; });
  const meshes = [];
  for (const it of skinnedArmour(template, faction)) {
    const m = new THREE.SkinnedMesh(it.geo, armourMaterial(faction, it.mat));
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
