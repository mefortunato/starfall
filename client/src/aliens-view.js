// How the Vey look: procedural alien models and their animation, nest mounds, health bars and
// the effects (death bursts, spit arcs, slam rings). Pure presentation: positions, hp and
// attacks all come from the match's snapshots and events (shared/game/systems/aliens.js).
//
// Cheap by design: every geometry is shared, materials are shared except the three "flesh"
// materials per alien (cloned so a hit can flash one alien), particles are one InstancedMesh,
// and effect counts scale with getQuality().particles.

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { organic, membrane } from './surface-detail.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bakeVertexColored, mergeByKey } from './actor-lod.js';
import { getHiveKit } from './hive-kit.js';
import { HIVE } from './hive-kit-data.js';
import { clusterDecimate, BUDGET_TUNING } from './render-budget.js';
import { getQuality } from './quality.js';
import { actorLooks } from './actor-look.js';
import { getCreatureKit } from './creatures.js';
import { creatureSpec } from './creature-models-logic.js';
import { ALIEN_TYPES } from '../../shared/game/aliens-data.js';

// ------------------------------------------------------------------ view tunables (presentation only)

export const TYPES = ALIEN_TYPES;   // the wire's type list (shared/game/aliens-data.js)

export const VIEW = {
  interpDelay: 110,      // ms: aliens are drawn slightly in the past, like other soldiers
  staleAfter: 500,       // ms without a snapshot before an alien is hidden (out of range)
  animRange: 170,        // m: beyond this distance legs and bob are not animated
  hurtFlash: 0.18,       // s
  attackTime: { skitter: 0.28, spitter: 0.45, carapace: 0.55, broodmother: 0.5, tyrant: 0.9, warden: 0.7, sporecap: 0.28, gloomtoad: 0.45, gravelmaw: 0.55, hoarfur: 0.7 },
  deathTime: 0.7,        // s the corpse takes to shrink away
  barSeconds: 0,         // health bars stay visible while damaged
  spitSpeed: 22,         // m/s of the visual projectile
  slamRadius: 7,         // m: ring size of a slam
  particleCap: 480,
  // Living surfaces of a hive (surface-detail.js organic / membrane).
  hide: Object.freeze({
    mound: Object.freeze({ color: '#4d6b46', deep: '#0c1a16', vein: '#9be83a', scale: 0.95, bump: 0.7, glow: 0.55, rim: 0.05 }),
    rib: Object.freeze({ color: '#5c5648', deep: '#0b0f0e', vein: '#7dff5a', scale: 1.3, bump: 0.45, glow: 0.05, rim: 0.05, wet: 0.24 }),
    sac: Object.freeze({ color: '#7aa81e', core: '#e8f59a', scale: 1.15, power: 1.0 }),
  }),
  nestRadius: { home: 4.5, flank: 6, lair: 10 },
  pipRadius: { skitter: 0.7, spitter: 0.9, carapace: 1.4, broodmother: 2, tyrant: 4, warden: 2.4, sporecap: 0.7, gloomtoad: 0.9, gravelmaw: 1.4, hoarfur: 2.4 }, // m: commander-view ground marker
  regrowTime: 3,         // s of the regrow animation
};

/** Per type: scale of the whole model, metres per leg step, bob amplitude, health bar height. */
const SPEC = {
  skitter: { scale: 1, step: 0.9, bob: 0.03, barY: 1.0, ichor: 5 },
  spitter: { scale: 1, step: 1.3, bob: 0.06, barY: 2.0, ichor: 8 },
  carapace: { scale: 1, step: 1.6, bob: 0.05, barY: 2.9, ichor: 14 },
  broodmother: { scale: 1, step: 1.6, bob: 0.05, barY: 3.6, ichor: 22 },
  tyrant: { scale: 1, step: 2.6, bob: 0.1, barY: 9.5, ichor: 50 },
  warden: { scale: 1, step: 2.1, bob: 0.07, barY: 5.4, ichor: 32 },   // the Brood camp boss (N.5), replaced by Hoarfur (Q.7b)
  // Camp creatures (Q.7b): same spec as the Vey they stand in for; the procedural fallback draws them as those Vey.
  sporecap: { scale: 1, step: 0.9, bob: 0.03, barY: 1.0, ichor: 5 },
  gloomtoad: { scale: 1, step: 1.3, bob: 0.06, barY: 2.0, ichor: 8 },
  gravelmaw: { scale: 1, step: 1.6, bob: 0.05, barY: 2.9, ichor: 14 },
  hoarfur: { scale: 1, step: 2.1, bob: 0.07, barY: 5.4, ichor: 32 },
};

// The Vey palette (V.3, DESIGN 17.6): grass is the backdrop, so bodies are DARK, saturated, blue-leaning greens
// (value contrast carries the read at 80 m), with pale bone spikes and WARM accents (amber eyes, orange core and
// egg sacs, lime acid). No purple or magenta anywhere on a Vey. Per-type hues below keep the five types apart.
const COL = {
  chitin: '#06381f', hide: '#0f5a32', plate: '#2a8052', bone: '#f3edd2',
  eye: '#ff9a2e', acid: '#b6ff3c', core: '#ff7a1f', ember: '#ff3b2e',
  fill: '#06201a', ichor: '#9dff4a', slime: '#c8ff7a',
  // nests
  mound: '#245640', rib: '#0b2a22', nestGlow: '#c2f02a',
  moundDead: '#4c4a47', ribDead: '#393a37', nestDead: '#292a28',
  pip: '#2ee6a6',                          // commander-view ground marker under each Vey
  mapAlien: '#eaffb0', mapHalo: '#04241b', mapNest: '#c2f02a', mapNestEdge: '#0b2a1c', mapDead: '#9a9a96', // minimap
};

/** Per-type body greens (override chitin/hide/plate): skitter teal, spitter emerald, carapace slate, brood deep jade, tyrant near-black. */
const TYPE_COL = {
  skitter: { chitin: '#06463a', hide: '#0d6654', plate: '#24957f' },
  spitter: { chitin: '#03261a', hide: '#07402a', plate: '#115a3a' },
  carapace: { chitin: '#052e32', hide: '#0b4448', plate: '#1c6368' },
  broodmother: { chitin: '#06381f', hide: '#0f5a32', plate: '#2a8052' },
  tyrant: { chitin: '#03211d', hide: '#073630', plate: '#10544a' },
};

// ------------------------------------------------------------------ shared geometry and materials

let G = null;
function geos() {
  if (G) return G;
  G = {
    sphere: new THREE.SphereGeometry(1, 14, 10),
    lowSphere: new THREE.IcosahedronGeometry(1, 0),
    box: new THREE.BoxGeometry(1, 1, 1),
    cone: new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0),         // base at origin, tip at +y
    limb: new THREE.CylinderGeometry(0.55, 1, 1, 6).translate(0, -0.5, 0), // top at origin, hangs down
    dome: new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    disc: new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2),
    ring: new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2),
    torus: new THREE.TorusGeometry(1, 0.14, 6, 16).rotateX(Math.PI / 2),
    plane: new THREE.PlaneGeometry(1, 1),
  };
  return G;
}

let M = null;
function sharedMats() {
  if (M) return M;
  const glow = (c, i = 1.2) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i, roughness: 0.35 });
  M = {
    eye: glow(COL.eye, 1.6),
    acid: glow(COL.acid, 1.3),
    core: glow(COL.core, 1.2),
    ember: glow(COL.ember, 1.3),
    bone: new THREE.MeshStandardMaterial({ color: COL.bone, roughness: 0.55, metalness: 0.05 }),
    // nests
    mound: organic(new MeshStandardNodeMaterial(), VIEW.hide.mound),
    moundDead: new THREE.MeshStandardMaterial({ color: COL.moundDead, roughness: 0.95 }),
    rib: organic(new MeshStandardNodeMaterial(), VIEW.hide.rib),
    ribDead: new THREE.MeshStandardMaterial({ color: COL.ribDead, roughness: 0.9 }),
    nestGlow: membrane(new MeshStandardNodeMaterial(), VIEW.hide.sac),
    nestDead: new THREE.MeshStandardMaterial({ color: COL.nestDead, roughness: 1 }),
    ringFx: new THREE.MeshBasicMaterial({ color: '#ffb35c', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, fog: true }),
    barBack: new THREE.MeshBasicMaterial({ color: '#10080c', transparent: true, opacity: 0.75, depthTest: false, depthWrite: false, fog: false }),
    barFill: new THREE.MeshBasicMaterial({ color: '#ff5a3c', depthTest: false, depthWrite: false, fog: false }),
    pip: new THREE.MeshBasicMaterial({ color: COL.pip, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }),
    spit: new THREE.MeshBasicMaterial({ color: COL.acid, fog: false }),
    particle: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
  };
  return M;
}

/** Per-alien flesh materials: clones so one alien can flash without lighting up the rest. */
function fleshMats(type) {
  const T = { ...COL, ...(TYPE_COL[type] || null) };
  const mk = (c, r) => {
    const m = new THREE.MeshStandardMaterial({ color: c, roughness: r, emissive: COL.fill });
    m.userData.fill = new THREE.Color(COL.fill); // faint self-light so a Vey is never a black silhouette at dusk
    return m;
  };
  return { chitin: mk(T.chitin, 0.55), hide: mk(T.hide, 0.75), plate: mk(T.plate, 0.5) };
}

// ------------------------------------------------------------------ model building

function put(parent, geo, mat, x, y, z, sx, sy = sx, sz = sx, shadow = false) {
  const o = new THREE.Mesh(geo, mat);
  o.position.set(x, y, z);
  o.scale.set(sx, sy, sz);
  o.castShadow = shadow;
  parent.add(o);
  return o;
}

const legGeos = new Map();
/** Upper and lower segment of a leg baked into ONE geometry (cached per shape): a leg is one draw call, not two. */
function legGeometry(side, up, lo, th) {
  const key = `${side}|${up}|${lo}|${th}`;
  let g = legGeos.get(key);
  if (!g) {
    const phi = side * 1.75; // out and a little up
    const kx = Math.sin(phi) * up, ky = -Math.cos(phi) * up;
    const seg = (x, y, rz, sx, sy) => geos().limb.clone().applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rz), new THREE.Vector3(sx, sy, sx)));
    g = mergeGeometries([seg(0, 0, phi, th, up), seg(kx, ky, side * 0.18, th * 0.8, lo)]);
    legGeos.set(key, g);
  }
  return g;
}

/** A two-segment leg: hip pivot (animated) with an upper segment angled out and a lower one down (one mesh). */
function leg(parent, mat, x, y, z, side, up, lo, th) {
  const hip = new THREE.Group();
  hip.position.set(x, y, z);
  parent.add(hip);
  put(hip, legGeometry(side, up, lo, th), mat, 0, 0, 0, 1);
  hip.userData.base = { y };
  return hip;
}

const MODEL = {
  skitter(f, S) {
    // V.4 silhouette: a flat, wide, many-legged crawler (four leg pairs splayed out), the lowest thing on the field.
    const g = geos();
    const root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    put(body, g.sphere, f.chitin, 0, 0.3, 0.05, 0.3, 0.15, 0.58, true);          // thorax
    put(body, g.sphere, f.hide, 0, 0.34, 0.52, 0.2, 0.12, 0.3);                  // abdomen
    put(body, g.sphere, f.chitin, 0, 0.3, -0.52, 0.17, 0.11, 0.22);              // head
    put(body, g.cone, S.bone, -0.07, 0.3, -0.68, 0.035, 0.18, 0.035).rotation.x = -Math.PI / 2; // mandibles
    put(body, g.cone, S.bone, 0.07, 0.3, -0.68, 0.035, 0.18, 0.035).rotation.x = -Math.PI / 2;
    put(body, g.sphere, S.eye, -0.07, 0.35, -0.66, 0.035);
    put(body, g.sphere, S.eye, 0.07, 0.35, -0.66, 0.035);
    for (let i = 0; i < 3; i++) put(body, g.cone, f.plate, 0, 0.42 - i * 0.015, 0.1 + i * 0.22, 0.05, 0.1, 0.06); // back spines
    const legs = [];
    for (let i = 0; i < 4; i++) for (const side of [-1, 1]) {
      const h = leg(body, f.chitin, side * 0.2, 0.3, -0.34 + i * 0.26, side, 0.4, 0.4, 0.035);
      h.userData.ph = (i + (side > 0 ? 1 : 0)) * Math.PI; // alternating gait
      legs.push(h);
    }
    return { root, body, legs, amp: 0.55, lift: 0.04 };
  },

  spitter(f, S) {
    const g = geos();
    const root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    put(body, g.sphere, f.chitin, 0, 1.15, 0, 0.3, 0.45, 0.28, true);            // torso
    put(body, g.sphere, f.hide, 0, 0.85, 0.12, 0.26, 0.28, 0.3);                 // hips
    const neck = put(body, g.limb, f.hide, 0, 1.75, -0.08, 0.08, 0.35, 0.08);
    neck.rotation.x = 0.3;
    const head = new THREE.Group();
    head.position.set(0, 1.78, -0.16);
    body.add(head);
    put(head, g.sphere, f.chitin, 0, 0, 0, 0.17, 0.15, 0.26);
    put(head, g.cone, S.bone, 0, -0.05, -0.28, 0.05, 0.14, 0.05).rotation.x = -Math.PI / 2 - 0.3;
    put(head, g.sphere, S.eye, -0.1, 0.04, -0.17, 0.04);
    put(head, g.sphere, S.eye, 0.1, 0.04, -0.17, 0.04);
    put(body, g.cone, f.plate, 0, 1.55, 0.18, 0.1, 0.38, 0.1).rotation.x = 0.7; // dorsal crest
    const sac = put(body, g.sphere, S.acid, 0, 0.78, 0.42, 0.3, 0.3, 0.34);     // glowing acid sac
    put(body, g.limb, f.hide, 0, 1.05, 0.27, 0.08, 0.22, 0.08).rotation.x = -0.7; // tube from torso to sac
    for (const side of [-1, 1]) {
      const arm = put(body, g.limb, f.chitin, side * 0.3, 1.5, -0.04, 0.045, 0.55, 0.045); // arms held forward
      arm.rotation.set(-1.0, 0, side * 0.35);
      put(body, g.cone, S.bone, side * 0.38, 1.18, -0.38, 0.04, 0.2, 0.04).rotation.x = -Math.PI / 2;
    }
    const legs = [];
    for (const side of [-1, 1]) {
      const h = new THREE.Group();
      h.position.set(side * 0.2, 0.8, 0.1);
      body.add(h);
      put(h, g.limb, f.chitin, 0, 0, 0, 0.09, 0.45, 0.09).rotation.x = 0.35;
      const knee = new THREE.Group();
      knee.position.set(0, -0.43, 0.15);
      h.add(knee);
      put(knee, g.limb, f.chitin, 0, 0, 0, 0.07, 0.42, 0.07).rotation.x = -0.45;
      h.userData.ph = side > 0 ? Math.PI : 0;
      legs.push(h);
    }
    body.scale.set(1.2, 0.74, 1.1); // V.4 silhouette: a squat, hunched, wide-bodied thrower (about 1.4 m, half a Tyrant's knee)
    return { root, body, legs, amp: 0.5, lift: 0.05, kind: 'swing', sac, head };
  },

  carapace(f, S) {
    const g = geos();
    const root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    put(body, g.dome, f.plate, 0, 0.75, 0.15, 1.15, 1.15, 1.6, true);            // shell
    put(body, g.sphere, f.hide, 0, 0.78, 0.1, 1.05, 0.5, 1.45);                  // underbody
    for (let i = 0; i < 4; i++) {                                                // shell ridges
      const z = -0.4 + i * 0.5;
      put(body, g.cone, f.chitin, 0, 1.78 - Math.abs(i - 1.5) * 0.12, z, 0.14, 0.35, 0.14);
    }
    for (const side of [-1, 1]) {                                                // front plates
      const p = put(body, g.box, f.plate, side * 0.55, 0.95, -1.45, 0.75, 0.95, 0.12, true);
      p.rotation.set(0.1, side * 0.45, side * 0.1);
    }
    put(body, g.box, f.plate, 0, 0.7, -1.62, 0.55, 0.7, 0.1, true);
    const head = put(body, g.sphere, f.chitin, 0, 0.62, -1.5, 0.3, 0.26, 0.4);
    put(body, g.sphere, S.eye, -0.16, 0.72, -1.82, 0.06);
    put(body, g.sphere, S.eye, 0.16, 0.72, -1.82, 0.06);
    put(body, g.cone, S.bone, -0.15, 0.5, -1.86, 0.06, 0.3, 0.06).rotation.x = -Math.PI / 2;
    put(body, g.cone, S.bone, 0.15, 0.5, -1.86, 0.06, 0.3, 0.06).rotation.x = -Math.PI / 2;
    const legs = [];
    for (let i = 0; i < 2; i++) for (const side of [-1, 1]) {
      const h = leg(body, f.chitin, side * 0.85, 0.85, -0.7 + i * 1.3, side, 0.4, 0.6, 0.11);
      h.userData.ph = (i + (side > 0 ? 1 : 0)) * Math.PI;
      legs.push(h);
    }
    return { root, body, legs, amp: 0.35, lift: 0.06, head };
  },

  broodmother(f, S) {
    const g = geos();
    const root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    put(body, g.sphere, f.hide, 0, 1.3, 0.35, 1.5, 1.25, 1.8, true);             // bloated abdomen
    const core = put(body, g.sphere, S.core, 0, 1.45, 0.45, 0.8, 0.7, 1.0);       // glowing core, shows through
    core.material = S.core;
    put(body, g.sphere, f.chitin, 0, 1.15, -1.15, 0.7, 0.6, 0.75, true);          // thorax
    put(body, g.sphere, f.plate, 0, 1.1, -1.8, 0.4, 0.34, 0.42);                  // head
    put(body, g.sphere, S.eye, -0.2, 1.2, -2.1, 0.07);
    put(body, g.sphere, S.eye, 0.2, 1.2, -2.1, 0.07);
    put(body, g.cone, S.bone, -0.2, 0.95, -2.15, 0.07, 0.4, 0.07).rotation.x = -Math.PI / 2;
    put(body, g.cone, S.bone, 0.2, 0.95, -2.15, 0.07, 0.4, 0.07).rotation.x = -Math.PI / 2;
    const sacs = [];
    for (let i = 0; i < 6; i++) {                                                // egg sacs
      const a = i * 1.05 + 0.3;
      sacs.push(put(body, g.sphere, S.core, Math.cos(a) * 1.2, 0.9 + (i % 2) * 0.5, 0.5 + Math.sin(a) * 1.3, 0.28, 0.28, 0.28));
    }
    for (let i = 0; i < 5; i++) put(body, g.cone, f.chitin, 0, 2.5 - Math.abs(i - 2) * 0.2, -0.4 + i * 0.45, 0.14, 0.42, 0.14);
    const legs = [];
    for (let i = 0; i < 3; i++) for (const side of [-1, 1]) {
      const h = leg(body, f.chitin, side * 0.9, 1.0, -1.0 + i * 0.85, side, 0.7, 1.05, 0.13);
      h.userData.ph = (i + (side > 0 ? 1 : 0)) * Math.PI;
      legs.push(h);
    }
    return { root, body, legs, amp: 0.3, lift: 0.07, core, sacs };
  },

  tyrant(f, S) {
    const g = geos();
    const root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    const k = 2.4; // a stretched, horned cousin of the Carapace (placeholder until P2.6)
    put(body, g.dome, f.plate, 0, 2.0, 0.4, 3.2, 3.2, 4.2, true);
    put(body, g.sphere, f.hide, 0, 2.1, 0.2, 2.8, 1.4, 3.8);
    // V.4: the Tyrant's telegraph glow. Its own ember material (the shared one is also on the Warden); the glow rises with
    // the attack pose (body.rotation.x, set by the aliens system), so every slam or lunge is lit before it lands.
    const tele = S.ember.clone();
    const core = put(body, g.sphere, tele, 0, 3.3, 0.6, 1.0, 0.8, 1.3);
    core.onBeforeRender = () => { tele.emissiveIntensity = 1.3 + 4.2 * Math.min(1, Math.abs(body.rotation.x) / 0.5); };
    for (let i = 0; i < 6; i++) put(body, g.cone, f.chitin, 0, 5.4 - Math.abs(i - 2.5) * 0.25, -1.4 + i * 0.9, 0.35, 1.1, 0.35);
    put(body, g.sphere, f.chitin, 0, 2.2, -3.6, 0.85, 0.75, 1.1);
    for (const side of [-1, 1]) {
      const horn = put(body, g.cone, S.bone, side * 0.8, 2.9, -3.7, 0.22, 2.2, 0.22);
      horn.rotation.set(-0.2, 0, -side * 0.7);
      put(body, g.sphere, tele, side * 0.45, 2.5, -4.55, 0.15);
      put(body, g.cone, S.bone, side * 0.4, 1.6, -4.6, 0.14, 0.9, 0.14).rotation.x = -Math.PI / 2;
      const claw = put(body, g.cone, S.bone, side * 3.0, 1.2, -2.8, 0.18, 1.8, 0.18);
      claw.rotation.x = -Math.PI / 2;
    }
    const legs = [];
    for (let i = 0; i < 2; i++) for (const side of [-1, 1]) {
      const h = leg(body, f.chitin, side * 2.2, 2.2, -1.6 + i * 2.8, side, 1.1, 1.9, 0.3);
      h.userData.ph = (i + (side > 0 ? 1 : 0)) * Math.PI;
      legs.push(h);
    }
    for (let i = 0; i < 4; i++) put(body, g.sphere, tele, (i % 2 ? 1 : -1) * 1.5, 3.6 - Math.floor(i / 2) * 0.5, -0.2 + Math.floor(i / 2) * 1.6, 0.28); // glowing vents along the shell
    return { root, body, legs, amp: 0.25, lift: 0.18, core, k, tele };
  },
};

// The Brood Warden (N.5): a Carapace body scaled up, with an ember crest, horns and a glowing brood sac as its accent.
MODEL.warden = (f, S) => {
  const g = geos();
  const m = MODEL.carapace(f, S);
  m.body.scale.setScalar(1.5);
  for (let i = 0; i < 5; i++) put(m.body, g.cone, S.ember, 0, 1.75 + 0.14 - Math.abs(i - 2) * 0.1, -0.6 + i * 0.42, 0.11, 0.55, 0.11);
  for (const side of [-1, 1]) {
    const horn = put(m.body, g.cone, S.bone, side * 0.32, 0.9, -1.55, 0.09, 0.9, 0.09);
    horn.rotation.set(-0.5, 0, -side * 0.5);
    put(m.body, g.sphere, S.ember, side * 0.9, 1.15, 0.2, 0.17);
  }
  m.core = put(m.body, g.sphere, S.core, 0, 1.32, 0.5, 0.36, 0.3, 0.45);
  return m;
};

// Camp creatures (Q.7b) fall back to the procedural Vey they stand in for.
MODEL.sporecap = MODEL.skitter; MODEL.gloomtoad = MODEL.spitter; MODEL.gravelmaw = MODEL.carapace; MODEL.hoarfur = MODEL.warden;

/**
 * Build one alien view. Origin on the ground, facing -Z (like soldiers; yaw turns it). With the creature kit loaded (Q.7) the
 * view is an animated ready-made model (`m.kit` is its rig, `m.flesh` is empty); otherwise, or with ?proccreatures, the
 * procedural model below.
 */
export function buildAlien(type, blob = true) {
  const kit = getCreatureKit();
  const rig = kit && creatureSpec(type) ? kit.create(type) : null;
  if (rig) {
    const m = { root: rig.root, body: rig.body, legs: [], flesh: {}, kit: rig, type, spec: SPEC[type] || SPEC.skitter };
    if (blob) actorLooks.trackBlob(m.root, (VIEW.pipRadius[type] ?? 0.7) * 0.8);
    return m;
  }
  const f = fleshMats(type);
  const m = (MODEL[type] || MODEL.skitter)(f, sharedMats());
  m.flesh = f;
  m.type = type;
  m.spec = SPEC[type] || SPEC.skitter;
  m.root.traverse((o) => { if (o.isMesh) o.matrixAutoUpdate = true; });
  if (blob) actorLooks.trackBlob(m.root, (VIEW.pipRadius[type] ?? 0.7) * 0.8); // V.4: contact blob on Low (batched, see actor-lod.js)
  return m;
}

/** Frees what a built alien owns (its own flesh materials, or the rig's cloned materials and mixer). */
export function disposeAlien(m) {
  actorLooks.untrackBlob(m.root);
  if (m.kit) m.kit.dispose();
  for (const f of Object.values(m.flesh)) f.dispose();
}

/** What far-away Vey of a type are drawn with: { geometry, material } (kit: the idle pose with the atlas; else null material = the caller's vertex-colour one). */
export function impostorFor(type) {
  const kit = getCreatureKit();
  if (kit && creatureSpec(type)) {
    const k = kitImpostors.get(type) ?? kit.impostor(type);
    if (k) { kitImpostors.set(type, k); return k; }
  }
  return { geometry: impostorGeometry(type), material: null };
}
const kitImpostors = new Map();

/** Forgets the cached impostors (the kit arrived after some were built). */
export function resetImpostors() {
  for (const k of kitImpostors.values()) { k.geometry.dispose(); k.material.dispose(); }
  kitImpostors.clear();
}

/** One merged, vertex-coloured copy of an alien type at rest: what far-away Vey are drawn with (see actor-lod.js). */
const impostors = new Map();
export function impostorGeometry(type) {
  let g = impostors.get(type);
  if (!g) {
    const m = buildAlien(type, false);
    const baked = bakeVertexColored(m.root);
    g = clusterDecimate(baked, BUDGET_TUNING.impostorRes);
    baked.dispose();
    for (const f of Object.values(m.flesh)) f.dispose();
    impostors.set(type, g);
  }
  return g;
}

// ------------------------------------------------------------------ nest model

/** A hive: the V.11 model when it is loaded, else a mound of primitives. Rebuilt meshes are tagged with userData.role so alive/cleared can swap materials. */
export function buildNest(kind) {
  const g = geos(), S = sharedMats();
  const R = VIEW.nestRadius[kind] || VIEW.nestRadius.home;
  const root = new THREE.Group();
  const tilt = new THREE.Group(); // scaled for regrow / sunken look
  root.add(tilt);
  const tag = (o, role) => { o.userData.role = role; return o; };
  const kit = getHiveKit();
  if (!kit) buildMound(tilt, kind, R, tag);
  const eggs = [];
  const nEggs = kind === 'lair' ? 9 : 6;
  for (let i = 0; i < nEggs; i++) {
    const a = (i / nEggs) * Math.PI * 2 + 0.4;
    const r = R * ((kit ? HIVE.eggRing : 1.02) + (i % 2) * 0.12);
    const e = tag(put(tilt, g.sphere, S.nestGlow, Math.cos(a) * r, R * 0.08, Math.sin(a) * r, R * 0.1, R * 0.13, R * 0.1), 'egg');
    eggs.push(e);
  }
  // Static parts merge into one mesh per role (mound, glow, rib, egg): ~25 draw calls become 4.
  mergeByKey(tilt, (o) => o.userData.role || 'part');
  if (kit) tilt.add(kit.build(R)); // after the merge: it has its own levels of detail
  root.userData = { tilt, R, eggs: [] };
  return root;
}

/** The procedural mound (no model file, or ?proccreatures). */
function buildMound(tilt, kind, R, tag) {
  const g = geos(), S = sharedMats();
  tag(put(tilt, g.dome, S.mound, 0, 0, 0, R, R * 0.5, R, true), 'mound');
  tag(put(tilt, g.dome, S.mound, 0, R * 0.2, 0, R * 0.55, R * 0.45, R * 0.55), 'mound');
  tag(put(tilt, g.torus, S.nestGlow, 0, R * 0.66, 0, R * 0.26, R * 0.26, R * 0.26), 'glow');
  tag(put(tilt, g.disc, S.nestGlow, 0, R * 0.64, 0, R * 0.2, 1, R * 0.2), 'glow');
  const spikes = kind === 'lair' ? 14 : 9;
  for (let i = 0; i < spikes; i++) {
    const a = (i / spikes) * Math.PI * 2 + (i % 2) * 0.2;
    const r = R * (0.78 + (i % 3) * 0.08);
    const s = tag(put(tilt, g.cone, S.rib, Math.cos(a) * r, R * 0.05, Math.sin(a) * r, R * 0.07, R * (0.35 + (i % 3) * 0.14), R * 0.07), 'rib');
    s.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
  }
}

/** Alive nests glow and bristle; cleared nests are dull husks (eggs gone, sunken). */
export function setNestLook(root, alive) {
  const S = sharedMats();
  root.traverse((o) => {
    const role = o.userData?.role;
    if (!role) return;
    if (role === 'hive') o.material = alive ? getHiveKit().alive : getHiveKit().dead;
    else if (role === 'mound') o.material = alive ? S.mound : S.moundDead;
    else if (role === 'rib') o.material = alive ? S.rib : S.ribDead;
    else if (role === 'glow') o.material = alive ? S.nestGlow : S.nestDead;
    else if (role === 'egg') { o.visible = alive; }
  });
  root.userData.alive = alive;
}

// ------------------------------------------------------------------ particles (one InstancedMesh)

export class Particles {
  constructor(scene) {
    const g = geos();
    this.mesh = new THREE.InstancedMesh(g.lowSphere, sharedMats().particle, VIEW.particleCap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new THREE.Color('#ffffff'));
    scene.add(this.mesh);
    this.list = [];
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.pos = new THREE.Vector3();
    this.sc = new THREE.Vector3();
    this.col = new THREE.Color();
  }

  /** n scaled by quality; color hex string. speed m/s, size m. */
  burst(x, y, z, n, color, speed, size, life = 0.7, up = 0.6) {
    const count = Math.max(2, Math.round(n * getQuality().particles));
    for (let i = 0; i < count && this.list.length < VIEW.particleCap; i++) {
      const a = Math.random() * Math.PI * 2, e = Math.random() * 0.9 + up * 0.4;
      const s = speed * (0.35 + Math.random() * 0.75);
      this.list.push({
        x, y, z, vx: Math.cos(a) * s * (1 - e * 0.4), vy: e * s, vz: Math.sin(a) * s * (1 - e * 0.4),
        size: size * (0.5 + Math.random() * 0.8), life, age: 0, c: color, g: 14,
      });
    }
  }

  /** A single drifting droplet (spit trail). */
  drip(x, y, z, color, size) {
    if (this.list.length >= VIEW.particleCap || Math.random() > getQuality().particles) return;
    this.list.push({ x, y, z, vx: (Math.random() - 0.5) * 0.8, vy: Math.random() * 0.6, vz: (Math.random() - 0.5) * 0.8, size, life: 0.45, age: 0, c: color, g: 5 });
  }

  update(dt) {
    const L = this.list;
    let n = 0;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      p.vy -= p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      L[n++] = p;
    }
    L.length = n;
    for (let i = 0; i < n; i++) {
      const p = L[i], k = 1 - p.age / p.life;
      this.pos.set(p.x, p.y, p.z);
      this.sc.setScalar(p.size * (0.25 + k * 0.75));
      this.m.compose(this.pos, this.q, this.sc);
      this.mesh.setMatrixAt(i, this.m);
      this.mesh.setColorAt(i, this.col.set(p.c));
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(scene) { scene.remove(this.mesh); this.mesh.dispose(); }
}

export { COL, TYPE_COL, SPEC, sharedMats, geos };
