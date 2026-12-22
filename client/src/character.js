// Character models for the four playable races, with a procedural animation rig.
//
// Models are built in code from smooth, organic shapes: lathe-turned torsos with real
// chest/waist/shoulder profiles, tapered muscular limbs with rounded joints, articulated hands,
// heads sculpted from a single deformed sphere (brow, eye sockets, cheekbones, nose, lips, chin)
// with recessed eyes, and matte field gear. Palettes are muted; the player's colour only shows
// on small status LEDs. After building, the static
// meshes on each joint are merged per material, so a detailed character costs few draw calls.
//
// Every race shares the same kind of rig:
//   group (position/facing) > root (race scale) > body (bob/hover) > hips + upper (lean)
// Legs and arms are joint chains (hip > knee > ankle, shoulder > elbow > wrist). Each race
// supplies rest angles and a gait profile, so one animate() drives four very different walks:
// the Terran's even stride, the Graven's heavy rolling lope, the Lumen's measured walk and
// the Kestrel's springy bounding sprint.
//
// The model faces +Z; group.rotation.y is the facing angle. A joint rotation.x > 0 swings a
// limb backwards, < 0 forwards. Units are metres.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getRace } from '../../shared/races.js';
import { HumanModel, loadRaceModel } from './humanmodel.js';
import { getQuality } from './quality.js';
import { Locomotion } from './locomotion.js';
import { loadGait } from './gait-look.js';
import { ActionLayer, clonePose, copyPose, fallDirection, toLocal } from './action-anim.js';
import { SWING } from './action-anim-data.js';
import { actorLooks, factionOf } from './actor-look.js';

// ------------------------------------------------------------------ Materials

// Shared, never-disposed materials keyed by colour + options (all players of a race reuse them).
const matCache = new Map();
function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0, ...opts });
    matCache.set(key, m);
  }
  return m;
}
const skinMat = (color) => mat(color, { roughness: 0.55 });
const clothMat = (color, opts) => mat(color, { roughness: 0.9, ...opts });
const metalMat = (color) => mat(color, { roughness: 0.35, metalness: 0.7 });
const EYE_WHITE = () => mat('#ece8e2', { roughness: 0.25 });
const EYE_DARK = () => mat('#0b0a10', { roughness: 0.1, metalness: 0.2 });

// ------------------------------------------------------------------ Geometry

const RAD = 16; // radial segments for limbs and lathes

/** Ellipsoid centred on the origin. */
function ellipsoid(rx, ry, rz, w = 18, h = 12) {
  return new THREE.SphereGeometry(1, w, h).scale(rx, ry, rz);
}

/**
 * A smooth limb hanging from a joint at y=0 down to y=-len, with rounded ends that overlap the
 * neighbouring segments so knees and elbows never show a seam. `bulge` adds a muscle belly at
 * fraction `at` of the length (0 = top). sx/sz squash the cross-section.
 */
function limb(r1, r2, len, { bulge = 0, at = 0.35, sx = 1, sz = 1 } = {}) {
  const pts = [];
  const cap = 5;
  for (let i = 0; i <= cap; i++) {                       // bottom cap
    const a = -Math.PI / 2 + (i / cap) * (Math.PI / 2);
    pts.push(new THREE.Vector2(r2 * Math.cos(a), -len + r2 * Math.sin(a)));
  }
  const body = 8;
  for (let i = 1; i < body; i++) {                       // shaft, bottom to top
    const t = 1 - i / body;
    const r = r1 + (r2 - r1) * t + bulge * Math.exp(-(((t - at) / 0.22) ** 2));
    pts.push(new THREE.Vector2(r, -len * t));
  }
  for (let i = 0; i <= cap; i++) {                       // top cap
    const a = (i / cap) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.max(r1 * Math.cos(a), 1e-4), r1 * Math.sin(a)));
  }
  pts[0].x = 1e-4;
  return new THREE.LatheGeometry(pts, RAD).scale(sx, 1, sz);
}

/** A body shell turned from a [radius, y] profile, squashed front-to-back by `depth`. */
function lathe(profile, depth = 1, segs = 24, opts = {}) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y)), segs,
    opts.start ?? 0, opts.length ?? Math.PI * 2);
  return g.scale(1, 1, depth);
}

const rbox = (w, h, d, r = Math.min(w, h, d) * 0.3) => new RoundedBoxGeometry(w, h, d, 3, r);
const cyl = (rt, rb, h, open = false) => new THREE.CylinderGeometry(rt, rb, h, RAD, 1, open);
const cone = (r, h) => new THREE.ConeGeometry(r, h, 12);
const torus = (r, t, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, 8, 32, arc);
/** Half-sphere shell, opening downwards (pauldrons). */
const dome = (r) => new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);

function add(parent, geo, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  parent.add(m);
  return m;
}
/** Same as add() but the mesh is animated on its own and must not be merged. */
function addLive(...args) {
  const m = add(...args);
  m.userData.live = true;
  return m;
}

function group(parent, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

// ------------------------------------------------------------------ Rig helpers

/**
 * A chain of joints hanging down from (x, y, z). Each segment: { len, rest, build(joint, len) }.
 * build() hangs meshes off the joint (from y=0 down to y=-len). Returns the joint groups.
 */
function chain(parent, x, y, z, segs) {
  const joints = [];
  let p = parent;
  let pos = [x, y, z];
  for (const s of segs) {
    const j = group(p, ...pos);
    j.rotation.x = j.userData.rest = s.rest || 0;
    s.build?.(j, s.len);
    joints.push(j);
    p = j;
    pos = [0, -s.len, 0];
  }
  return joints;
}

/** Vertical drop of a leg chain in its rest pose, so the feet land exactly on the ground. */
function legDrop(segs, footH) {
  let a = 0, drop = footH;
  for (const s of segs) { a += s.rest || 0; drop += s.len * Math.cos(a); }
  return drop;
}

/** An arm: a splay group (rotation.z) holding a shoulder > elbow > wrist chain. */
function arm(parent, side, x, y, z, splay, segs) {
  const s = group(parent, side * x, y, z);
  s.rotation.z = side * splay;
  return chain(s, 0, 0, 0, segs);
}

/**
 * A hand hanging from a wrist joint, palm facing the thigh. Fingers fan out front-to-back and
 * curl slightly; the thumb sits forward and inward.
 */
function hand(j, side, m, { size = 1, fingers = 4, len = 0.075, thick = 0.011, curl = 0.35, claw = null } = {}) {
  const s = size;
  add(j, ellipsoid(0.022 * s, 0.05 * s, 0.045 * s), m, 0, -0.045 * s, 0);
  for (let i = 0; i < fingers; i++) {
    const z = (fingers === 1 ? 0 : (i / (fingers - 1) - 0.5)) * 0.065 * s;
    const f = group(j, 0, -0.085 * s, z);
    f.rotation.x = -curl * 0.4;
    f.rotation.z = side * curl * 0.6;
    const l = len * s * (i === 0 || i === fingers - 1 ? 0.85 : 1);
    add(f, limb(thick * s, thick * 0.85 * s, l), m);
    if (claw) add(f, cone(thick * 0.8 * s, 0.03 * s), claw, 0, -l - 0.012 * s, 0, Math.PI);
  }
  const t = group(j, -side * 0.012 * s, -0.035 * s, 0.035 * s);
  t.rotation.set(-0.7, 0, -side * 0.45);
  add(t, limb(thick * 1.1 * s, thick * 0.9 * s, len * 0.65 * s), m);
}

/** Merge each object's static mesh children per material. Live (animated) meshes stay separate. */
function bake(root) {
  const holders = [];
  root.traverse((o) => { if (o.children.some((c) => c.isMesh)) holders.push(o); });
  for (const o of holders) {
    const byMat = new Map();
    for (const c of o.children) {
      if (!c.isMesh || c.userData.live) continue;
      if (!byMat.has(c.material)) byMat.set(c.material, []);
      byMat.get(c.material).push(c);
    }
    for (const [material, meshes] of byMat) {
      if (meshes.length < 2) continue;
      const geos = meshes.map((m) => {
        m.updateMatrix();
        const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
        return g;
      });
      const merged = mergeGeometries(geos);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      for (const m of meshes) { o.remove(m); m.geometry.dispose(); }
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = true;
      o.add(mesh);
    }
  }
}

const DEFAULT_GAIT = {
  stride: 0.6,        // hip swing amplitude (rad) at walking pace
  cadence: 3,         // base step frequency
  cadenceScale: 0.75, // extra step frequency per unit of speed
  knee: 0.95,         // knee bend during the swing phase
  armSwing: 0.75,     // arm swing relative to leg swing
  elbowRun: 0.8,      // extra elbow bend at speed
  bob: 0.05,          // vertical bounce per step
  sway: 0,            // side-to-side roll per step
  runLean: 0.2,       // forward lean at sprint
  runHipBias: 0,      // legs trail backwards while moving (gliders)
  hover: 0,           // height the body floats above its feet
  hoverBob: 0,
  airHip: [-0.6, 0.35],
  airKnee: [0.9, 0.5],
  airArm: -0.9,
};

// ------------------------------------------------------------------ Sculpted heads

const gauss = (v, s) => Math.exp(-(v * v) / (s * s));

/**
 * A head sculpted from one sphere: a fuller skull at the back, a jaw that narrows (or widens)
 * towards the chin, a brow ridge, recessed eye sockets, cheekbones, a nose, lips and a chin.
 * Returns the geometry plus at(ux, uy), the point on the face at unit coordinates (x right,
 * y up, both -1..1), for placing eyes, brows and gear exactly on the surface.
 */
function sculptHead(o = {}) {
  const P = {
    w: 0.075, h: 0.113, d: 0.095, jaw: 0.12, chin: 0.1, brow: 0.08, socket: 0.09,
    nose: 0.2, noseW: 0.11, cheek: 0.05, back: 0.08, cranium: 0, ...o,
  };
  const shape = (ux, uy, uz) => {
    let x = ux, y = uy, z = uz;
    const f = Math.max(0, uz); // how much a point faces forward
    if (P.cranium && y > -0.1) {                       // enlarged, swept-back brain case
      const t = y + 0.1;
      y += P.cranium * t * t * 0.45;
      z -= P.cranium * t * t * 0.9 * (1 - f * 0.5);
      x *= 1 + P.cranium * t * 0.3;
    }
    if (z < 0) z *= 1 + P.back;
    if (y < 0) x *= 1 - P.jaw * -y;
    x *= 1 - 0.07 * f;                                  // flatter face, rounder skull
    const ax = Math.abs(x);
    z += P.brow * f * gauss(y - 0.25, 0.09) * gauss(ax - 0.33, 0.3);
    z -= P.socket * f * gauss(y - 0.08, 0.1) * gauss(ax - 0.36, 0.15);
    // Nose: a narrow bridge from between the eyes widening to a tip and nostrils.
    const noseWidth = P.noseW * (1 + Math.max(0, -(y + 0.05)) * 1.6);
    const bridge = y < 0.1 ? 1 : gauss(y - 0.1, 0.05);
    z += P.nose * f * gauss(x, noseWidth) * bridge * (gauss(y + 0.21, 0.09) + 0.4 * Math.max(0, Math.min(1, (0.1 - y) / 0.3)));
    x += Math.sign(x) * P.cheek * f * gauss(y + 0.02, 0.14);
    z -= 0.03 * f * gauss(y + 0.5, 0.035) * gauss(x, 0.3);                       // mouth line
    z += 0.018 * f * (gauss(y + 0.45, 0.05) + gauss(y + 0.56, 0.05)) * gauss(x, 0.24); // lips
    z += P.chin * f * gauss(y + 0.78, 0.16) * gauss(x, 0.32);
    return [x * P.w, y * P.h, z * P.d];
  };
  const geo = new THREE.SphereGeometry(1, 40, 30);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ...shape(p.getX(i), p.getY(i), p.getZ(i)));
  geo.computeVertexNormals();
  const at = (ux, uy) => shape(ux, uy, Math.sqrt(Math.max(0, 1 - ux * ux - uy * uy)));
  return { geo, at, shape, P };
}

/** Head on a neck: skin, recessed eyes, brows and ears. Returns { at } for adding gear. */
function buildHead(parent, y, skin, { iris = '#4a4f48', brows = null, ear = true, eyeR = 0.0122, lips = null, ...shape } = {}) {
  const head = sculptHead(shape);
  add(parent, head.geo, skin, 0, y, 0);
  const at = (ux, uy, dz = 0) => { const [px, py, pz] = head.at(ux, uy); return [px, py + y, pz + dz]; };
  if (lips) {
    const [lx, ly, lz] = at(0, -0.5);
    add(parent, ellipsoid(0.019, 0.0045, 0.008), lips, lx, ly, lz - 0.004);
  }
  for (const side of [-1, 1]) {
    const [ex, ey, ez] = at(side * 0.36, 0.08);
    add(parent, ellipsoid(eyeR, eyeR, eyeR, 14, 10), mat('#d6cfc6', { roughness: 0.2 }), ex, ey, ez - eyeR * 0.65);
    add(parent, ellipsoid(eyeR * 0.5, eyeR * 0.5, eyeR * 0.25, 12, 8), mat(iris, { roughness: 0.15 }), ex, ey, ez + eyeR * 0.28);
    add(parent, ellipsoid(eyeR * 0.22, eyeR * 0.22, eyeR * 0.12, 8, 6), EYE_DARK(), ex, ey, ez + eyeR * 0.45);
    // Upper lid: a sliver of skin over the top of the eye so it reads as set into the face.
    add(parent, ellipsoid(eyeR * 1.15, eyeR * 0.35, eyeR * 0.75, 12, 8), skin, ex, ey + eyeR * 0.8, ez - eyeR * 0.45);
    if (brows) {
      const [bx, by, bz] = at(side * 0.36, 0.25);
      add(parent, ellipsoid(0.018, 0.0032, 0.006), brows, bx, by, bz - 0.0025, 0, 0, side * -0.1);
    }
    if (ear) {
      const [sx, sy, sz] = at(side * 0.97, 0.02);
      add(parent, ellipsoid(0.007, 0.024, 0.015), skin, sx - side * 0.001, sy, sz - 0.012, 0, side * 0.2, 0);
    }
  }
  return { at, P: head.P, shape: head.shape };
}

/**
 * Close-cropped hair: the part of the skull above a hairline, pushed out a few millimetres.
 * Uses the head's own sculpt so it hugs the skull exactly. `line` is the hairline height at
 * the front (unit coords); it drops towards the back of the head.
 */
function hairCap(parent, y, head, m, { line = 0.62, thick = 0.004 } = {}) {
  const g = new THREE.SphereGeometry(1, 40, 30);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    let ux = p.getX(i), uy = p.getY(i), uz = p.getZ(i);
    // Hairline, by direction around the head: high at the forehead, lower at temples and nape.
    const hr = Math.hypot(ux, uz);
    const hx = hr > 1e-4 ? ux / hr : 0, hz = hr > 1e-4 ? uz / hr : -1;
    const limit = line - (1 - hz) * 0.32 - Math.abs(hx) * 0.08;
    if (uy < limit) {
      uy = limit;
      const r = Math.sqrt(Math.max(0, 1 - uy * uy));
      ux = hx * r; uz = hz * r;
    }
    const [x, yy, z] = head.shape(ux, uy, uz);
    v.set(x, yy, z).normalize();
    p.setXYZ(i, x + v.x * thick, yy + v.y * thick, z + v.z * thick);
  }
  g.computeVertexNormals();
  add(parent, g, m, 0, y, 0);
}

// ------------------------------------------------------------------ Race builders
// Each builder receives { body, accent, glow } and returns
// { hips, upper, legs:[L,R], arms:[L,R], gait, scale, update?(state) }.
// Limb order: index 0 is the character's left limb at +x (the model faces +z), index 1 the right at -x, as in the glTF
// models and as locomotion.js expects (leg 0 = left); SIDES gives the x sign of each index.
const SIDES = [1, -1];

/** A small status LED in the player's colour. */
const led = (parent, glow, x, y, z, s = 0.008) => add(parent, ellipsoid(s, s, s * 0.6, 8, 6), glow, x, y, z);

// ---- Terran: baseline human colonist in field fatigues and a light plate carrier.
function buildTerran({ body, accent, glow }) {
  const skin = skinMat('#b4876c');
  const hair = clothMat('#2a221d', { roughness: 0.85 });
  const suit = clothMat('#4b5058');
  const suitDark = clothMat('#2b2e33');
  const plate = mat('#5f6459', { roughness: 0.7, metalness: 0.15 });
  const leather = clothMat('#2f2722', { roughness: 0.75 });

  const legSegs = [
    { len: 0.45, rest: 0, build: (j, l) => {
      add(j, limb(0.082, 0.052, l, { bulge: 0.012, at: 0.3, sz: 0.95 }), suit);
      add(j, rbox(0.07, 0.11, 0.035, 0.012), suit, 0.075, -0.2, 0.02, 0, 0.6, 0);     // cargo pocket
    } },
    { len: 0.44, rest: 0.04, build: (j, l) => {
      add(j, limb(0.054, 0.04, l, { bulge: 0.013, at: 0.22 }), suit);
      add(j, rbox(0.08, 0.09, 0.035, 0.014), suitDark, 0, -0.03, 0.05, -0.1);          // knee pad
      add(j, limb(0.057, 0.052, 0.2), leather, 0, -l + 0.19, 0);                     // boot shaft
    } },
    { len: 0, rest: -0.04, build: (j) => {
      add(j, ellipsoid(0.05, 0.045, 0.13), leather, 0, -0.035, 0.045);
      add(j, rbox(0.1, 0.022, 0.27, 0.01), suitDark, 0, -0.075, 0.045);              // sole
    } },
  ];
  const hipY = legDrop(legSegs, 0.086);
  const hips = group(body, 0, hipY, 0);
  add(hips, ellipsoid(0.16, 0.1, 0.11), suit, 0, 0.02, 0);
  add(hips, cyl(0.163, 0.165, 0.045).scale(1, 1, 0.72), leather, 0, 0.06, 0);      // belt
  add(hips, rbox(0.04, 0.03, 0.015, 0.005), suitDark, 0, 0.06, 0.12);
  for (const side of [-1, 1]) add(hips, rbox(0.06, 0.07, 0.05, 0.012), suitDark, side * 0.13, 0.04, 0.06, 0, side * 0.6, 0);
  const legs = SIDES.map((side) => chain(hips, side * 0.095, 0, 0, legSegs));

  const upper = group(body, 0, hipY + 0.05, 0);
  add(upper, lathe([[0.15, 0], [0.138, 0.1], [0.148, 0.2], [0.172, 0.3], [0.186, 0.38], [0.18, 0.44], [0.155, 0.49], [0.1, 0.525], [0.06, 0.545], [0, 0.55]], 0.62), suit);
  // Plate carrier: front and back plates, side straps, magazine pouches.
  add(upper, rbox(0.27, 0.26, 0.045, 0.015), plate, 0, 0.31, 0.1, -0.1);
  add(upper, rbox(0.28, 0.28, 0.045, 0.015), plate, 0, 0.31, -0.1, 0.08);
  for (const i of [-1, 0, 1]) add(upper, rbox(0.06, 0.08, 0.035, 0.01), suitDark, i * 0.07, 0.24, 0.135, -0.1);
  led(upper, glow, 0.1, 0.4, 0.13, 0.006);
  for (const side of [-1, 1]) {
    add(upper, rbox(0.03, 0.12, 0.2, 0.01), suitDark, side * 0.16, 0.3, 0);          // side strap
    add(upper, ellipsoid(0.065, 0.055, 0.07), suit, side * 0.17, 0.43, 0);           // deltoid
    add(upper, rbox(0.04, 0.03, 0.1, 0.01), suitDark, side * 0.1, 0.45, 0, 0, 0, side * -0.35); // shoulder strap
  }
  add(upper, torus(0.072, 0.02).rotateX(Math.PI / 2).scale(1, 1, 0.9), suit, 0, 0.5, 0); // collar
  // Compact pack.
  add(upper, rbox(0.22, 0.28, 0.1, 0.025), suitDark, 0, 0.3, -0.165);
  add(upper, rbox(0.18, 0.08, 0.04, 0.012), leather, 0, 0.22, -0.22);

  const head = group(upper, 0, 0.52, 0);
  add(head, limb(0.048, 0.054, 0.09), skin, 0, 0.09, 0);                            // neck
  const h = buildHead(head, 0.165, skin, { w: 0.079, h: 0.12, d: 0.1, brows: hair, iris: '#4f5a4a', lips: skinMat('#9a6a58') });
  hairCap(head, 0.165, h, hair);
  // Earpiece and a short mic boom.
  add(head, cyl(0.016, 0.016, 0.012).rotateZ(Math.PI / 2), suitDark, 0.078, 0.17, 0.0);
  add(head, limb(0.004, 0.004, 0.06), suitDark, 0.08, 0.16, 0.012, -1.4, -0.5);

  const armSegs = (side) => [
    { len: 0.29, rest: 0, build: (j, l) => add(j, limb(0.05, 0.04, l, { bulge: 0.012, at: 0.4 }), suit) },
    { len: 0.26, rest: -0.12, build: (j, l) => {
      add(j, limb(0.04, 0.03, l, { bulge: 0.01, at: 0.25 }), suit);
      add(j, limb(0.036, 0.033, 0.06), leather, 0, -l + 0.055, 0);                   // glove cuff
      if (side < 0) {
        add(j, rbox(0.028, 0.06, 0.045, 0.008), suitDark, side * 0.03, -l + 0.07, 0); // wrist terminal
        led(j, glow, side * 0.045, -l + 0.07, 0, 0.005);
      }
    } },
    { len: 0, rest: 0, build: (j) => hand(j, side, leather) },
  ];
  const arms = SIDES.map((side) => arm(upper, side, 0.195, 0.43, 0, 0.09, armSegs(side)));

  return { hips, upper, legs, arms, scale: 1.05, gait: { ...DEFAULT_GAIT } };
}

// ---- Graven: gene-forged giants, heavily muscled, in an industrial exo-frame.
function buildGraven({ body, accent, glow }) {
  const skin = skinMat('#8a7462');
  const canvas = clothMat('#3f4136');
  const steel = mat('#4c4f54', { roughness: 0.5, metalness: 0.6 });
  const steelDark = mat('#2c2e32', { roughness: 0.55, metalness: 0.5 });
  const leather = clothMat('#2f261f', { roughness: 0.75 });

  const legSegs = [
    { len: 0.48, rest: -0.25, build: (j, l) => {
      add(j, limb(0.14, 0.095, l, { bulge: 0.035, at: 0.3 }), canvas);
      add(j, rbox(0.1, 0.24, 0.03, 0.01), steel, 0, -0.22, 0.12, -0.08);               // thigh plate
    } },
    { len: 0.46, rest: 0.45, build: (j, l) => {
      add(j, limb(0.1, 0.08, l, { bulge: 0.028, at: 0.2 }), canvas);
      add(j, rbox(0.15, 0.28, 0.05, 0.02), steel, 0, -0.2, 0.08);                    // shin guard
      add(j, rbox(0.14, 0.1, 0.05, 0.02), steelDark, 0, -0.01, 0.09, -0.2);          // knee plate
      add(j, limb(0.1, 0.094, 0.16), leather, 0, -l + 0.15, 0);                      // boot shaft
    } },
    { len: 0, rest: -0.2, build: (j) => {
      add(j, ellipsoid(0.095, 0.075, 0.17), leather, 0, -0.05, 0.06);
      add(j, rbox(0.18, 0.035, 0.35, 0.012), steelDark, 0, -0.1, 0.06);
    } },
  ];
  const hipY = legDrop(legSegs, 0.12);
  const hips = group(body, 0, hipY, 0);
  add(hips, ellipsoid(0.27, 0.15, 0.19), canvas, 0, 0.02, 0);
  add(hips, cyl(0.27, 0.28, 0.08).scale(1, 1, 0.74), leather, 0, 0.08, 0);          // heavy belt
  add(hips, rbox(0.1, 0.07, 0.02, 0.008), steel, 0, 0.08, 0.205);
  for (const side of [-1, 1]) add(hips, rbox(0.16, 0.2, 0.025, 0.01), steel, side * 0.24, -0.04, 0.05, 0, side * 1.2, side * 0.2);
  const legs = SIDES.map((side) => chain(hips, side * 0.17, -0.03, 0, legSegs));

  // Hunched, massive upper body: a canvas vest under an exo-frame, bare muscled arms.
  const upper = group(body, 0, hipY + 0.08, 0);
  add(upper, lathe([[0.24, 0], [0.25, 0.1], [0.3, 0.25], [0.35, 0.42], [0.37, 0.54], [0.34, 0.62], [0.27, 0.69], [0.15, 0.74], [0.1, 0.76], [0, 0.77]], 0.72, 32), canvas);
  for (const side of [-1, 1]) add(upper, ellipsoid(0.14, 0.12, 0.14), skin, side * 0.37, 0.55, 0);       // deltoids
  // Exo-frame: chest plate, spine pack with vents, shoulder yoke and layered shoulder plates.
  add(upper, rbox(0.52, 0.26, 0.06, 0.025), steel, 0, 0.48, 0.25, -0.18);
  add(upper, rbox(0.4, 0.04, 0.02, 0.008), steelDark, 0, 0.41, 0.285, -0.18);
  add(upper, rbox(0.34, 0.44, 0.15, 0.03), steelDark, 0, 0.42, -0.28);
  for (let i = 0; i < 4; i++) add(upper, rbox(0.22, 0.015, 0.02, 0.005), EYE_DARK(), 0, 0.3 + i * 0.05, -0.36);
  led(upper, glow, 0.12, 0.58, -0.355, 0.01);
  for (const side of [-1, 1]) {
    const pad = group(upper, side * 0.41, 0.7, 0);
    pad.rotation.z = side * -0.5;
    add(pad, rbox(0.3, 0.05, 0.34, 0.02), steel);
    add(pad, rbox(0.26, 0.04, 0.3, 0.02), steelDark, side * 0.06, -0.06, 0);
    add(upper, rbox(0.08, 0.06, 0.3, 0.02), steelDark, side * 0.2, 0.7, 0, 0, 0, side * -0.35); // yoke
  }

  // Head set forward of the shoulders, counter-tilted to look ahead.
  const head = group(upper, 0, 0.72, 0.16);
  head.rotation.x = -0.3;
  add(head, limb(0.085, 0.1, 0.12), skin, 0, 0.1, -0.02, 0.2);                     // thick neck
  buildHead(head, 0.175, skin, {
    w: 0.09, h: 0.122, d: 0.108, jaw: -0.12, brow: 0.18, socket: 0.12, nose: 0.2, noseW: 0.16,
    cheek: 0.07, chin: 0.15, back: 0.04, iris: '#3b3530', eyeR: 0.0105,
  });

  const armSegs = (side) => [
    { len: 0.44, rest: -0.36, build: (j, l) => add(j, limb(0.12, 0.088, l, { bulge: 0.035, at: 0.4 }), skin) },
    { len: 0.42, rest: -0.3, build: (j, l) => {
      add(j, limb(0.095, 0.075, l, { bulge: 0.035, at: 0.3 }), skin);
      add(j, limb(0.1, 0.09, 0.22), steel, 0, -0.18, 0);                             // forearm brace
      add(j, limb(0.082, 0.079, 0.06), leather, 0, -l + 0.06, 0);                    // wrist wrap
    } },
    { len: 0, rest: 0.1, build: (j) => hand(j, side, skin, { size: 1.6, thick: 0.013, len: 0.07, curl: 0.6 }) },
  ];
  const arms = SIDES.map((side) => arm(upper, side, 0.42, 0.52, 0, 0.22, armSegs(side)));
  upper.rotation.x = 0.3;

  return {
    hips, upper, legs, arms, scale: 1.12,
    gait: {
      ...DEFAULT_GAIT,
      stride: 0.45, cadence: 2.4, cadenceScale: 0.6, knee: 0.7, armSwing: 1.0, elbowRun: 0.35,
      bob: 0.08, sway: 0.06, runLean: 0.18, airArm: -1.2,
    },
  };
}

// ---- Lumen: tall, gaunt research caste with enlarged crania and temple implants.
function buildLumen({ body, accent, glow }) {
  const skin = skinMat('#cbbdb2');
  const coat = clothMat('#2f343d', { side: THREE.DoubleSide });
  const under = clothMat('#1d2027');
  const trim = clothMat('#40464f');
  const metal = mat('#8d9096', { roughness: 0.3, metalness: 0.8 });

  const legSegs = [
    { len: 0.5, rest: 0, build: (j, l) => add(j, limb(0.06, 0.04, l, { bulge: 0.008 }), under) },
    { len: 0.48, rest: 0.05, build: (j, l) => add(j, limb(0.04, 0.03, l, { bulge: 0.008, at: 0.2 }), under) },
    { len: 0, rest: -0.05, build: (j) => {
      add(j, ellipsoid(0.038, 0.032, 0.12), under, 0, -0.025, 0.04);
      add(j, rbox(0.075, 0.016, 0.24, 0.007), EYE_DARK(), 0, -0.052, 0.04);
    } },
  ];
  const hipY = legDrop(legSegs, 0.06);
  const hips = group(body, 0, hipY, 0);
  add(hips, ellipsoid(0.13, 0.09, 0.1), under, 0, 0.02, 0);
  // Long coat skirt, split at the back, that the legs move inside of.
  add(hips, lathe([[0.3, -0.64], [0.26, -0.42], [0.2, -0.16], [0.16, 0.03], [0.15, 0.08]], 0.82, 32,
    { start: Math.PI * 1.04, length: Math.PI * 1.92 }), coat);
  add(hips, cyl(0.155, 0.16, 0.04).scale(1, 1, 0.82), trim, 0, 0.06, 0);           // belt
  const legs = SIDES.map((side) => chain(hips, side * 0.08, 0, 0, legSegs));

  const upper = group(body, 0, hipY + 0.05, 0);
  add(upper, lathe([[0.135, 0], [0.122, 0.1], [0.13, 0.24], [0.148, 0.36], [0.148, 0.42], [0.128, 0.47], [0.085, 0.51], [0.05, 0.53], [0, 0.535]], 0.62), coat);
  add(upper, rbox(0.012, 0.48, 0.01, 0.004), trim, 0.025, 0.24, 0.088, -0.04);     // coat seam
  add(upper, lathe([[0.062, 0], [0.066, 0.05], [0.072, 0.1]], 1, 24), coat, 0, 0.5, 0); // stand collar
  for (const side of [-1, 1]) add(upper, ellipsoid(0.045, 0.04, 0.05), coat, side * 0.14, 0.45, 0);
  led(upper, glow, -0.06, 0.38, 0.09, 0.005);

  const head = group(upper, 0, 0.53, 0);
  add(head, limb(0.034, 0.04, 0.13), skin, 0, 0.13, 0);                              // long neck
  const h = buildHead(head, 0.19, skin, {
    w: 0.076, h: 0.114, d: 0.098, cranium: 0.3, jaw: 0.2, lips: skinMat('#b39e95'), brow: 0.03, socket: 0.11,
    nose: 0.15, noseW: 0.09, cheek: 0.07, chin: 0.07, iris: '#3d434a', ear: true,
  });
  // Temple implants: flush metal ports with a faint status light.
  for (const side of [-1, 1]) {
    const [x, y, z] = h.at(side * 0.92, 0.3);
    add(head, cyl(0.012, 0.012, 0.006).rotateZ(Math.PI / 2), metal, x + side * 0.001, y, z - 0.03);
    led(head, glow, x + side * 0.004, y, z - 0.03, 0.0035);
  }

  const armSegs = (side) => [
    { len: 0.33, rest: -0.05, build: (j, l) => add(j, limb(0.037, 0.03, l, { bulge: 0.005 }), coat) },
    { len: 0.31, rest: -0.25, build: (j, l) => {
      add(j, limb(0.03, 0.025, l), coat);
      add(j, lathe([[0.034, 0], [0.04, -0.06]], 1, 16), trim, 0, -l + 0.05, 0);      // cuff
    } },
    { len: 0, rest: 0.1, build: (j) => hand(j, side, skin, { size: 1.05, len: 0.095, thick: 0.008, curl: 0.25 }) },
  ];
  const arms = SIDES.map((side) => arm(upper, side, 0.16, 0.45, 0, 0.08, armSegs(side)));

  return {
    hips, upper, legs, arms, scale: 1,
    gait: {
      ...DEFAULT_GAIT,
      stride: 0.5, cadence: 2.8, cadenceScale: 0.6, armSwing: 0.45, elbowRun: 0.4, bob: 0.04, runLean: 0.2,
    },
  };
}

// ---- Kestrel: wiry scouts with gene-modded long springy legs, in light field gear.
function buildKestrel({ body, accent, glow }) {
  const skin = skinMat('#9a755b');
  const hair = clothMat('#1f1a17', { roughness: 0.85 });
  const suit = clothMat('#3a4038');
  const plate = mat('#565c52', { roughness: 0.65, metalness: 0.2 });
  const dark = clothMat('#212327', { roughness: 0.7 });
  const wrap = clothMat('#5c5245');

  // Reverse-jointed legs: thigh forward, shin back, long metatarsal forward.
  const legSegs = [
    { len: 0.4, rest: -0.6, build: (j, l) => add(j, limb(0.08, 0.048, l, { bulge: 0.022, at: 0.35 }), suit) },
    { len: 0.42, rest: 1.25, build: (j, l) => {
      add(j, limb(0.048, 0.032, l, { bulge: 0.014, at: 0.22 }), suit);
      add(j, limb(0.034, 0.028, 0.24, { sz: 0.55 }), plate, 0, -0.08, -0.03);         // calf guard
    } },
    { len: 0.28, rest: -0.95, build: (j, l) => add(j, limb(0.034, 0.03, l), dark) },
    { len: 0, rest: 0.3, build: (j) => {
      add(j, ellipsoid(0.036, 0.03, 0.085), dark, 0, -0.02, 0.04);
      add(j, rbox(0.07, 0.016, 0.16, 0.007), EYE_DARK(), 0, -0.037, 0.045);
    } },
  ];
  const hipY = legDrop(legSegs, 0.045);
  const hips = group(body, 0, hipY, 0);
  add(hips, ellipsoid(0.13, 0.085, 0.1), suit, 0, 0.02, 0);
  add(hips, cyl(0.13, 0.133, 0.035).scale(1, 1, 0.78), dark, 0, 0.06, 0);           // belt
  add(hips, rbox(0.07, 0.06, 0.04, 0.012), dark, 0.1, 0.02, -0.06, 0, -0.6, 0);     // hip pouch
  const legs = SIDES.map((side) => chain(hips, side * 0.095, 0, 0, legSegs));

  const upper = group(body, 0, hipY + 0.05, 0);
  add(upper, lathe([[0.12, 0], [0.108, 0.12], [0.125, 0.25], [0.145, 0.35], [0.142, 0.41], [0.12, 0.45], [0.08, 0.48], [0.05, 0.5], [0, 0.505]], 0.62), suit);
  add(upper, rbox(0.2, 0.18, 0.035, 0.012), plate, 0, 0.33, 0.075, -0.08);          // chest plate
  add(upper, rbox(0.15, 0.22, 0.06, 0.018), dark, 0, 0.29, -0.1);                    // slim pack
  led(upper, glow, 0.07, 0.38, 0.095, 0.005);
  for (const side of [-1, 1]) add(upper, ellipsoid(0.045, 0.04, 0.045), suit, side * 0.135, 0.41, 0);
  add(upper, torus(0.06, 0.028).rotateX(Math.PI / 2).scale(1, 1, 0.9), wrap, 0, 0.475, 0); // neck wrap

  const head = group(upper, 0, 0.48, 0.01);
  add(head, limb(0.04, 0.046, 0.1), skin, 0, 0.09, 0, -0.15);                        // neck
  const h = buildHead(head, 0.155, skin, {
    w: 0.073, h: 0.115, d: 0.097, jaw: 0.18, cheek: 0.09, brow: 0.08, socket: 0.1, nose: 0.2,
    noseW: 0.1, chin: 0.1, iris: '#5a4a33', brows: hair,
  });
  hairCap(head, 0.155, h, hair, { line: 0.66 });
  // Half-face respirator.
  const [mx, my, mz] = h.at(0, -0.48);
  add(head, rbox(0.075, 0.055, 0.04, 0.016), dark, mx, my, mz - 0.006);
  for (const side of [-1, 1]) {
    add(head, cyl(0.013, 0.013, 0.02).rotateX(Math.PI / 2), plate, mx + side * 0.03, my - 0.008, mz + 0.004, 0, side * 0.5, 0);
    const [sx, sy, sz] = h.at(side * 0.95, -0.25);
    add(head, rbox(0.006, 0.012, 0.05, 0.003), dark, sx, sy, sz - 0.01, 0, 0, side * 0.2); // strap
  }

  const armSegs = (side) => [
    { len: 0.28, rest: 0, build: (j, l) => add(j, limb(0.04, 0.032, l, { bulge: 0.009, at: 0.4 }), suit) },
    { len: 0.27, rest: -0.35, build: (j, l) => {
      add(j, limb(0.032, 0.025, l, { bulge: 0.008, at: 0.25 }), suit);
      add(j, limb(0.034, 0.029, 0.13), plate, 0, -0.12, 0);                           // bracer
    } },
    { len: 0, rest: 0.1, build: (j) => hand(j, side, dark, { len: 0.07, thick: 0.009, curl: 0.4 }) },
  ];
  const arms = SIDES.map((side) => arm(upper, side, 0.15, 0.41, 0, 0.08, armSegs(side)));
  upper.rotation.x = 0.12;

  return {
    hips, upper, legs, arms, scale: 1.0,
    gait: {
      ...DEFAULT_GAIT,
      stride: 0.75, cadence: 3.6, cadenceScale: 0.85, knee: 1.0, armSwing: 0.9, elbowRun: 1.0,
      bob: 0.07, runLean: 0.42, airHip: [-0.9, 0.5], airKnee: [1.1, 0.7], airArm: 0.6,
    },
  };
}

const BUILDERS = { terran: buildTerran, graven: buildGraven, lumen: buildLumen, kestrel: buildKestrel };

// ------------------------------------------------------------------ Name tags

function makeLabel(text, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 30px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.strokeText(text, 128, 32);
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.scale.set(2.8, 0.7, 1);
  return sprite;
}

// ------------------------------------------------------------------ Character

const _hand = new THREE.Vector3();
const _axis = new THREE.Vector3();

export class Character {
  /**
   * race: a race id from shared/races.js. color: the player's accent colour (lights, eyes,
   * gear trim). name: optional floating name tag. opts.faction: 'aurex' | 'unbound' | null; by default it is read from the
   * player colour (shared TEAM_SHADES are gold-ish for Aurex, ember-ish for the Unbound), see actor-look.js.
   */
  constructor(race, color, name, opts = {}) {
    this.race = getRace(race);
    this.faction = opts.faction !== undefined ? opts.faction : factionOf(color);
    this.look = null;
    this.accent = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6, roughness: 0.35 });
    this.glow = new THREE.MeshBasicMaterial({ color });

    this.group = new THREE.Group();
    this.root = group(this.group);
    this.body = group(this.root);
    const rig = BUILDERS[this.race.id]({ body: this.body, accent: this.accent, glow: this.glow });
    bake(this.root);
    this.rig = rig;
    this.gait = rig.gait;
    this.root.scale.setScalar(rig.scale);
    this.body.position.y = this.gait.hover;
    rig.upper.userData.rest = rig.upper.rotation.x;

    // Measured once in the rest pose: used for the name tag and the camera target.
    this.height = new THREE.Box3().setFromObject(this.root).max.y;

    if (name) {
      this.label = makeLabel(name, color);
      this.label.position.y = this.height + 0.4;
      this.group.add(this.label);
    }
    actorLooks.trackBlob(this.group, this.race.radius ?? 0.5, this);
    this.phase = 0;
    this.time = 0;
    this.gaitLook = opts.gait || loadGait();   // 'sprinter' | 'runner' (M.3e; the `starfall.gait` setting unless given)
    this.loco = new Locomotion(this.rigDims(), this.race.id, this.gaitLook);
    this.act = new ActionLayer(this.race.id);   // melee swing, recoil, flinch and death (action-anim.js)
    this._actPose = clonePose(this.loco.pose);
    this._tilt = new THREE.Quaternion();
    this.treadX = 0; this.treadZ = 0;

    // Swap in the realistic model as soon as it has loaded; the built-in one is the placeholder
    // (and the fallback if the file is missing).
    this.model = null;
    this.weapon = null;       // the weapon model carried in the right hand (setWeapon)
    this.weaponRig = null;
    this.disposed = false;
    if (!opts.skipModel) {   // Q.2: the Quaternius soldier brings its own body and only loads this one when its files fail
      loadRaceModel(this.race.id).then((gltf) => {
        if (gltf && !this.disposed) this.useModel(gltf);
      });
    }
  }

  useModel(gltf) {
    this.model = new HumanModel(gltf, this.faction);
    this.look = this.model.look;
    actorLooks.registerLook(this);
    if (this.lodTier) this.model.setLod(this.lodTier, getQuality().charLodRes);
    if (this.model.dims) this.loco = new Locomotion(this.model.dims, this.race.id, this.gaitLook);
    this.group.remove(this.root);
    this.disposeProcedural();
    this.hbody = group(this.group);
    this.hbody.add(this.model.scene);
    this.height = this.model.height;
    if (this.label) this.label.position.y = this.height + 0.35;
  }

  /** Level of detail 0 (full) .. 2 (far), chosen each frame by RenderBudget. */
  setLod(tier) {
    this.lodTier = tier;
    this.model?.setLod(tier, getQuality().charLodRes);
  }

  /** Leg measurements of the built-in rig, in metres (the joints sit in root space, which is scaled). */
  rigDims() {
    const rig = this.rig, k = rig.scale, leg = rig.legs[0];
    const thigh = -leg[1].position.y, shin = -(leg[2]?.position.y ?? 0.4);
    const a1 = leg[0].userData.rest, a2 = a1 + leg[1].userData.rest;
    const hipH = rig.hips.position.y + this.gait.hover;
    const ankle = Math.max(0.03, rig.hips.position.y - thigh * Math.cos(a1) - shin * Math.cos(a2));
    return {
      thigh: thigh * k, shin: shin * k, hipH: hipH * k, ankleH: ankle * k + this.gait.hover * k,
      hipHalf: Math.abs(rig.legs[0][0].position.x) * k, thighRest: a1, kneeRest: leg[1].userData.rest,
    };
  }

  /**
   * One frame of locomotion (locomotion.js): the legs reach for pinned feet, so they follow the ground, and the pose is
   * applied to whichever skeleton is in use. motion: { real: true, vy?, groundAt? } when group.position / rotation.y
   * are the real world position and aim (the game); without it the character walks on the spot at `speed`.
   */
  locomote(dt, speed, airborne, motion) {
    const g = this.group;
    let x = g.position.x, y = g.position.y, z = g.position.z;
    if (!motion?.real) {
      this.treadX += Math.sin(g.rotation.y) * speed * dt; this.treadZ += Math.cos(g.rotation.y) * speed * dt;
      x = this.treadX; z = this.treadZ; y = 0;
    }
    this.loco.carry = !!this.weapon;
    return this.loco.update(dt, { x, y, z, aim: g.rotation.y, airborne, vy: motion?.vy, groundAt: motion?.groundAt, pitch: motion?.pitch });
  }

  /**
   * Put a weapon (a gunModel group, barrel along -Z) in the right hand, or take it away (null). Each frame the weapon
   * is placed at the hand and points where the soldier aims (yaw and pitch), and the right arm holds the carry pose
   * (locomotion.js), so the grip stays in the hand whatever the arm does.
   */
  setWeapon(obj, scale = 1.5) {
    if (this.weaponRig) {
      this.group.remove(this.weaponRig);
      this.weaponRig.traverse((o) => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); });   // the gun kit's geometry is shared
      this.weaponRig = null;
    }
    this.weapon = obj;
    if (!obj) return;
    obj.scale.setScalar(scale);
    obj.position.set(0, 0, 0);
    this.weaponRig = new THREE.Group();
    this.weaponRig.rotation.order = 'YXZ';
    this.weaponRig.rotation.y = Math.PI;               // gun models point -Z; characters face +Z
    this.weaponRig.add(obj);
    this.group.add(this.weaponRig);
  }

  /** Move the weapon to the hand (after the pose is applied). */
  placeWeapon() {
    const rig = this.weaponRig;
    if (!rig) return;
    if (this.model && this.model.hands[1]) {
      const g = this.group;
      g.updateMatrixWorld(true);
      this.model.handWorld(1, _hand);
      g.worldToLocal(_hand);
      rig.position.copy(_hand);
    } else {
      rig.position.set(-0.28, this.height * 0.58, 0.35);   // the built-in rig has no hand to follow
    }
    rig.rotation.set(this.loco.aimPitch + (this.act.dead ? 0 : this.act.weaponPitch()), Math.PI, 0);
    if (this.act.dead) rig.quaternion.premultiply(this._tilt);   // the weapon lies where the body fell
  }

  /** Forget where the feet were planted (after being hidden or warped): they plant afresh under the body. */
  relocate() { this.loco.inited = false; }

  // ---------------------------------------------------------------- actions (action-anim.js)

  /** A melee swing of weapon `w`; `special` is the action id of a Lunge or Stagger ('melee.dash' / 'melee.stagger') or null. */
  swing(w, special = null, seconds = undefined) {   // seconds: the whole swing's time, instead of the weapon's own (guard.js)
    this.act.swing(w, SWING.specials[special] || null, seconds);
  }

  /** A ranged shot of weapon `w`: a small kick that settles back. */
  recoil(w) { this.act.recoil(w); }

  /** Took damage worth `frac` of the maximum health from world position `from` ([x, z] or null): a brief flinch. */
  flinch(frac, from = null) {
    const g = this.group.position;
    const a = from ? toLocal(this.group.rotation.y, from[0] - g.x, from[1] - g.z) : [null, null];
    this.act.flinch(frac, a[0], a[1]);
  }

  /** Die, falling away from the attacker at world position `from` ([x, z] or null: onto the back). */
  die(from = null) {
    if (this.act.dead) return;
    const g = this.group.position;
    const dir = from ? fallDirection(this.group.rotation.y, from[0] - g.x, from[1] - g.z) : null;
    this.act.die(dir, this.loco.pose);
    this._deadPose = clonePose(this.loco.pose);
  }

  /** Back in the game: stand up, forget the fall and where the feet were. */
  revive() {
    this.act.reset();
    this._tilt.identity();
    const n = this.hbody || this.root;
    n.quaternion.identity();
    this.root.position.y = 0;
    this.relocate();
  }

  /** The dead body folds down and topples away from where it was hit, then holds (dt from game.updateBodies). */
  animateDead(dt) {
    const a = this.act;
    a.update(dt);
    const p = a.applyDeath(this._deadPose);
    this.poseBody(p, 0, false);
    const n = this.hbody || this.root, d = a.fallDir;
    this._tilt.setFromAxisAngle(_axis.set(d[1], 0, -d[0]), a.view.tilt);
    n.quaternion.copy(this._tilt);
    n.position.y = (n === this.hbody ? p.pelvisY : 0) + a.P.lift * a.view.fall;
    this.placeWeapon();
  }

  /** speed: horizontal speed in units/s; airborne: true while jumping/falling. */
  animate(dt, speed, airborne, motion = null) {
    this.time += dt;
    if (this.act.dead) { this.animateDead(dt); return; }
    let p = this.locomote(dt, speed, airborne, motion);
    this.act.update(dt);
    if (this.act.active) { p = this.act.apply(copyPose(this._actPose, p)); }
    this.poseBody(p, speed, airborne);
    this.placeWeapon();
  }

  /** Put the skeleton in the pose `p` (locomotion.js pose + actions). */
  poseBody(p, speed, airborne) {
    if (this.model) {
      this.hbody.position.y = p.pelvisY;
      const dt = Math.min(0.1, Math.max(0, this.time - (this._coatT ?? this.time)));
      this._coatT = this.time;
      const a = this.group.rotation.y, l = this.loco;                  // the visual velocity, into the model's own axes
      this.model.apply(p, { dt, vx: l.vx * Math.cos(a) - l.vz * Math.sin(a), vz: l.vx * Math.sin(a) + l.vz * Math.cos(a) });
      return;
    }
    const g = this.gait, rig = this.rig, k = 1 / rig.scale;
    const set = (j, v) => { j.rotation.x = j.userData.rest + v; };
    rig.hips.rotation.y = p.legYaw;
    rig.hips.rotation.z = p.pelvisRoll;
    rig.upper.rotation.y = p.chestYaw;
    for (let side = 0; side < 2; side++) {
      const leg = rig.legs[side], L = p.legs[side], A = p.arms[side], armJ = rig.arms[side];
      set(leg[0], L.hip);
      set(leg[1], L.knee);
      for (let i = 2; i < leg.length - 1; i++) set(leg[i], 0);
      set(leg[leg.length - 1], L.ankle);
      leg[leg.length - 1].rotation.y = L.yaw || 0;
      set(armJ[0], A.shoulder);
      set(armJ[1], -A.elbow);
    }
    this.body.position.y = g.hover + p.pelvisY * k + (g.hoverBob ? Math.sin(this.time * 1.7) * g.hoverBob : 0);
    set(rig.upper, p.lean);
    rig.upper.rotation.z = p.sway;
    rig.update?.({ time: this.time, phase: this.time * 3, moveF: Math.min(speed / 8, 1.6), airborne, speed });
  }

  disposeProcedural() {
    this.root.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    this.accent.dispose();
    this.glow.dispose();
  }

  dispose() {
    this.disposed = true;
    this.setWeapon(null);
    actorLooks.untrackBlob(this.group);
    actorLooks.unregisterLook(this);
    if (this.model) this.model.dispose();
    else this.disposeProcedural();
    if (this.label) { this.label.material.map.dispose(); this.label.material.dispose(); }
  }
}
