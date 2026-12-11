// Track Q.1 spike: procedural sci-fi armour for the Quaternius rig (data in q-character-data.js).
//
// The parts are built once per faction against a rest-pose copy of the body: each part is fitted to what the skin really
// measures (vertices weighted to a bone, their bounding box and distance from the bone axis), drawn in model space, merged per
// (bone, material) and stored in the local space of its bone. Every character then just hangs those few meshes on its own bones,
// so the plates follow the animation with no skinning of their own and cost one draw call per bone and material.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
    if (!o.isSkinnedMesh) return;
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
    const box = ctx.box(spec), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const hx = s.x / 2, hy = s.y / 2, hz = s.z / 2;
    // breastplate (front, slightly wedge shaped), back plate, collar ring, an emissive core stripe, abdominal ribs
    P.add(spec.bone, 'plate', rbox(hx * 2.5, hy * 1.5, 0.11, 0.035), M4(c.clone().add(v3(0, hy * 0.2, hz + 0.0)), eul(-0.1)));
    P.add(spec.bone, 'plate', rbox(hx * 2.3, hy * 1.7, 0.09, 0.03), M4(c.clone().add(v3(0, hy * 0.05, -hz - 0.0))));
    P.add(spec.bone, 'dark', rbox(hx * 1.9, hy * 0.5, hz * 1.9, 0.04), M4(c.clone().add(v3(0, -hy * 0.95, 0))));
    P.add(spec.bone, 'trim', rbox(hx * 0.5, hy * 0.9, hz * 0.1, 0.01), M4(c.clone().add(v3(0, hy * 0.3, hz + 0.06))));
    P.add(spec.bone, 'glow', rbox(hx * 0.12, hy * 0.7, hz * 0.06, 0.004), M4(c.clone().add(v3(0, hy * 0.3, hz + 0.1))));
    P.add(spec.bone, 'trim', rbox(hx * 2.2, hy * 0.12, hz * 0.14, 0.01), M4(c.clone().add(v3(0, hy * 0.82, hz + 0.04)), eul(-0.1)));
    for (const sd of [1, -1]) P.add(spec.bone, 'dark', rbox(hx * 0.5, hy * 0.5, hz * 0.2, 0.01), M4(c.clone().add(v3(sd * hx * 0.95, -hy * 0.55, hz * 0.9))));
    // collar
    P.add(spec.bone, 'dark', new THREE.CylinderGeometry(hx * 0.62, hx * 0.8, hy * 0.35, 18), M4(c.clone().add(v3(0, hy * 1.0, 0))));
  },

  belt(P, spec, ctx) {
    const box = ctx.box(spec), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const ring = new THREE.CylinderGeometry(1, 1, s.y * 0.5, 24, 1, true);
    P.add(spec.bone, 'dark', ring, M4(c.clone().add(v3(0, -s.y * 0.1, 0)), null, v3(s.x * 0.58, 1, s.z * 0.6)));
    P.add(spec.bone, 'trim', rbox(s.x * 0.22, s.y * 0.5, s.z * 0.12, 0.01), M4(c.clone().add(v3(0, -s.y * 0.1, s.z * 0.58))));
    for (const sd of [1, -1]) P.add(spec.bone, 'dark', rbox(s.x * 0.14, s.y * 0.7, s.z * 0.3, 0.01), M4(c.clone().add(v3(sd * s.x * 0.62, -s.y * 0.2, 0))));
  },

  pack(P, spec, ctx) {
    const box = ctx.box(spec), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const hx = s.x / 2, hy = s.y / 2, hz = s.z / 2;
    const back = c.clone().add(v3(0, hy * 0.1, -hz * 1.0 - 0.1));
    P.add(spec.bone, 'dark', rbox(hx * 1.5, hy * 1.5, 0.2, 0.04), M4(back));
    for (const sd of [1, -1]) {   // two cells and their glowing caps
      P.add(spec.bone, 'plate', new THREE.CylinderGeometry(0.055, 0.055, hy * 1.5, 14), M4(back.clone().add(v3(sd * hx * 0.55, 0, -0.14))));
      P.add(spec.bone, 'glow', new THREE.CircleGeometry(0.045, 14).rotateX(-Math.PI / 2), M4(back.clone().add(v3(sd * hx * 0.55, hy * 0.75 + 0.002, -0.14))));
    }
    P.add(spec.bone, 'trim', rbox(hx * 1.2, 0.03, 0.22, 0.01), M4(back.clone().add(v3(0, hy * 0.62, 0))));
    if (ctx.faction === 'unbound') P.add(spec.bone, 'trim', rbox(hx * 0.9, hy * 0.5, 0.16, 0.02), M4(back.clone().add(v3(hx * 0.1, -hy * 0.2, -0.17)), eul(0, 0, 0.08)));   // lashed-on bedroll
    else P.add(spec.bone, 'trim', new THREE.CylinderGeometry(0.009, 0.009, hy * 1.2, 6), M4(back.clone().add(v3(hx * 0.8, hy * 0.9, -0.05))));   // aerial
  },

  pauldron(P, spec, ctx) {
    const p0 = worldPos(ctx.bones.get(san(spec.arm))), r = ctx.radius({ bone: spec.arm }, ctx.childOf(spec.arm));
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
    const r = ctx.radius(spec, spec.child) * spec.r;
    const l = len * (spec.to - spec.from), mid = a.clone().addScaledVector(dir, (spec.from + spec.to) / 2);
    const q = alongY(dir);
    const mat = spec.mat === 'plate' && ctx.faction === 'unbound' && /L$/.test(spec.id) && /greave|bracer/.test(spec.id) ? 'patch' : spec.mat;
    P.add(spec.bone, mat, new THREE.CylinderGeometry(r * 0.96, r, l, 22, 1, true), M4(mid, q));
    P.add(spec.bone, mat, new THREE.CylinderGeometry(r * 0.96, r, l, 22, 1, true).scale(1.04, 1, 1.04), M4(mid, q));   // a second shell: a visible thickness
    if (spec.trim) {
      for (const f of [spec.from, spec.to]) P.add(spec.bone, 'trim', new THREE.TorusGeometry(r * 1.0, r * 0.07, 6, 24).rotateX(Math.PI / 2), M4(a.clone().addScaledVector(dir, f), q));
      P.add(spec.bone, 'glow', rbox(r * 0.12, l * 0.5, r * 0.06, 0.003), M4(mid.clone().add(v3(0, 0, r * 1.02)), q));
    }
  },

  knee(P, spec, ctx) {
    const p = worldPos(ctx.bones.get(san(spec.bone))), r = ctx.radius({ bone: 'DEF-thigh.L' }, 'DEF-shin.L');
    P.add(spec.bone, 'plate', rbox(r * 2.1, r * 2.3, r * 1.0, 0.02), M4(p.clone().add(v3(0, r * 0.1, r * 0.95)), eul(-0.15)));
    P.add(spec.bone, 'trim', rbox(r * 1.4, r * 0.28, r * 0.35, 0.01), M4(p.clone().add(v3(0, r * 0.2, r * 1.38)), eul(-0.15)));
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
  const ctx = {
    faction, groups, bones: bonesBySan,
    box(spec) { return boxOf([spec.bone, ...(spec.also || [])].flatMap((n) => groups.get(san(n)) || [])); },
    childOf(name) { return name.replace('upper_arm', 'forearm'); },   // the pauldron takes the arm radius from the upper arm to the forearm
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

/** Hang the armour of `faction` on the bones of `scene` (a clone of the rest-pose body). Returns the added meshes. */
export function wearArmour(scene, faction, template) {
  const bones = new Map();
  scene.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
  const meshes = [];
  for (const it of armourFor(template, faction)) {
    const m = new THREE.Mesh(it.geo, armourMaterial(faction, it.mat));
    m.castShadow = true;
    m.frustumCulled = false;
    m.name = `armour-${it.bone}-${it.mat}`;
    bones.get(it.bone)?.add(m);
    meshes.push(m);
  }
  return meshes;
}
