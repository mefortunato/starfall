// The Aurex stronghold, the Command Spire: a battered stone keep with corner bastions and a portal, and above it four white
// blades that lean in around a glass shaft, open into a crown and hold a lit core inside a gold ring.
//
// It fills the solids the simulation uses (shared/game/data.js: a 20 x 20 x 12 m box and a cylinder of radius 5.5 m, 28 m high):
// walls sit within a metre of them, and only slender parts (blade feet, finials, ring, mast) reach past. Faces +Z, stands on y = 0,
// mirror-symmetric in x. The target it is judged against is in artifacts/art-direction.md, "Command Spire".

import * as THREE from 'three';
import { M, emblem, vent } from './aurex-parts.js';
import { loft, blade, hoop } from './build-shapes.js';

const PI = Math.PI;
const SIDES = [0, 1, 2, 3];
const CYAN = '#7fefff';

function bastion(b) {
  // stands at a corner of the keep, leaning back as it rises; the outer faces carry a lit slit in a dark groove
  loft(b, M.slate, [[0, 1.75, 1.75, 0.5], [1.0, 1.75, 1.75, 0.5], [1.3, 1.6, 1.6, 0.45]]);
  loft(b, M.white, [[1.3, 1.56, 1.56, 0.45], [9.2, 1.25, 1.25, 0.4]]);
  loft(b, M.slate, [[9.2, 1.1, 1.1, 0.35], [9.7, 1.1, 1.1, 0.35]]);
  loft(b, M.white, [[9.7, 1.3, 1.3, 0.4], [10.2, 1.6, 1.6, 0.5], [12.3, 1.6, 1.6, 0.5], [12.9, 1.15, 1.15, 0.4]]);
  loft(b, M.gold, [[12.9, 0.9, 0.9, 0.3], [13.15, 0.9, 0.9, 0.3]]);
  loft(b, M.white, [[13.15, 0.72, 0.72, 0.25], [17.2, 0.2, 0.2, 0.07]]);
  loft(b, M.gold, [[17.2, 0.2, 0.2, 0.07], [18.6, 0.03, 0.03, 0.01]]);
  for (const ry of [0, PI / 2]) b.at(0, 0, 0, ry, () => {
    b.box(M.slate, 0.62, 6.6, 0.16, 0, 5.4, 1.39, 0, -0.039);
    b.box(M.cyan, 0.13, 6.0, 0.1, 0, 5.4, 1.46, 0, -0.039);
  });
}

/** Glazing between two bastions, seen from +Z: three bays between white pylons, slim grey fins, a floor band with a lit line. */
function bays(b) {
  for (const s of [-1, 1]) {
    loft(b, M.white, [[2.9, 0.6, 0.85, 0.2], [8.4, 0.45, 0.6, 0.15], [9.5, 0.45, 1.0, 0.15]], s * 2.45, 9.2);
    b.box(M.gold, 0.5, 0.12, 0.1, s * 2.45, 8.0, 9.85);
    for (const x of [0.62, 4.1, 5.2, 6.3]) loft(b, M.panel, [[3.0, 0.11, 0.6, 0.04], [9.5, 0.09, 0.5, 0.04]], s * x, 9.1);
  }
  b.block(M.slate, 14.2, 0.8, 0.45, 0, 5.8, 9.15);
  b.box(M.cyan, 14.2, 0.08, 0.06, 0, 5.74, 9.4);
  if (b.full) for (const s of [-1, 1]) vent(b, s * 4.9, 1.5, 9.93, 2.4);
}

/** Company banner hung in the bay beside the gate. */
function banner(b, x) {
  b.box(M.gold, 1.75, 0.12, 0.16, x, 9.05, 9.95);
  b.box(M.slate, 1.5, 5.0, 0.06, x, 6.5, 9.95);
  for (const s of [-1, 1]) b.box(M.gold, 0.07, 5.0, 0.08, x + s * 0.68, 6.5, 9.95);
  b.box(M.gold, 1.5, 0.1, 0.08, x, 4.02, 9.95);
  if (b.full) { b.at(x, 0, 0, 0, () => emblem(b, M.gold, 0.46, 7.7, 10.0)); for (const y of [5.0, 5.5, 6.0]) for (const s of [-1, 1]) b.beam(M.gold, [x + s * 0.4, y - 0.2, 10], [x, y + 0.12, 10], 0.07); }
}

function portal(b) {
  for (const s of [-1, 1]) {
    loft(b, M.white, [[0, 0.95, 1.1, 0.3], [1.0, 0.95, 1.1, 0.3], [1.3, 0.8, 0.95, 0.25], [8.9, 0.6, 0.75, 0.2], [9.7, 0.6, 1.0, 0.2]], s * 3.95, 9.95);
    b.box(M.cyan, 0.07, 4.0, 0.07, s * 2.98, 2.35, 10.35);
    b.box(M.gold, 0.7, 0.16, 0.1, s * 3.95, 7.4, 10.82);
    b.box(M.gold, 0.7, 0.16, 0.1, s * 3.95, 7.1, 10.84);
    // door leaf: slate with raised ribs that climb to the middle, a gold edge where the leaves meet
    b.block(M.slate, 2.95, 4.4, 0.3, s * 1.5, 0, 9.95);
    for (const y of [0.75, 1.55, 2.35, 3.15]) b.beam(M.panel, [s * 2.75, y, 10.12], [s * 0.35, y + 0.55, 10.12], 0.18);
    b.block(M.gold, 0.12, 4.3, 0.1, s * 0.16, 0, 10.14);
    banner(b, s * 5.95);
    if (b.full) vent(b, s * 5.95, 1.5, 9.93, 1.4);
  }
  b.box(M.cyan, 0.07, 4.3, 0.06, 0, 2.2, 10.14);
  // lintel, then the dark shield with the mark
  loft(b, M.white, [[4.4, 3.3, 0.6, 0.15], [4.75, 3.3, 0.95, 0.15], [5.35, 3.3, 0.95, 0.15], [5.6, 3.3, 0.7, 0.15]], 0, 9.8);
  b.box(M.cyan, 5.8, 0.07, 0.12, 0, 4.36, 10.3);
  b.block(M.slate, 6.7, 4.0, 0.5, 0, 5.5, 9.45);
  emblem(b, M.gold, 1.45, 7.45, 9.78);
  // steps, wide enough for a squad
  b.block(M.slate, 6.4, 0.16, 1.1, 0, 0, 10.5);
  b.block(M.white, 5.8, 0.3, 0.45, 0, 0, 10.35);
  b.glow(CYAN, 2.5, 0, 3.9, 10.7);
}

function keep(b) {
  loft(b, M.slate, [[0, 9.95, 9.95, 0.8], [0.7, 9.95, 9.95, 0.8], [1.0, 9.7, 9.7, 0.8]]);
  loft(b, M.white, [[1.0, 9.95, 9.95, 0.8], [2.7, 9.8, 9.8, 0.8], [3.1, 9.3, 9.3, 0.8]]);
  loft(b, M.glassDeep, [[3.0, 9.05, 9.05, 0.5], [9.6, 9.05, 9.05, 0.5]]);
  // cornice: flares out over the glass, with a dark shadow line and one gold line
  loft(b, M.white, [[9.4, 9.2, 9.2, 0.8], [10.1, 10.05, 10.05, 0.8], [10.9, 10.05, 10.05, 0.8]]);
  loft(b, M.gold, [[10.9, 9.95, 9.95, 0.8], [11.08, 9.95, 9.95, 0.8]]);
  loft(b, M.white, [[11.08, 10.05, 10.05, 0.8], [11.8, 10.05, 10.05, 0.8], [12, 9.85, 9.85, 0.8]]);
  b.block(M.slate, 17.6, 0.06, 17.6, 0, 12, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.at(sx * 8.65, 0, sz * 8.65, 0, () => {
    // turn each bastion so its slits look outward
    b.at(0, 0, 0, sx > 0 ? (sz > 0 ? 0 : PI / 2) : (sz > 0 ? -PI / 2 : PI), () => bastion(b));
  });
  for (const k of SIDES) b.at(0, 0, 0, k * PI / 2, () => {
    if (k) bays(b);
    // parapet in three lengths
    for (const x of [-4.6, 0, 4.6]) loft(b, M.white, [[12, 2.0, 0.24, 0.08], [12.55, 2.0, 0.24, 0.08], [12.7, 1.9, 0.14, 0.06]], x, 9.5);
    if (b.full) for (const s of [-1, 1]) {   // cooling units on the deck
      loft(b, M.panel, [[12, 0.8, 0.6, 0.15], [12.8, 0.8, 0.6, 0.15], [13, 0.65, 0.45, 0.12]], s * 4.6, 7.9);
      b.block(M.slate, 1.1, 0.06, 0.7, s * 4.6, 13, 7.9);
    }
  });
  portal(b);
}

// Outline of one great blade (radius, height), foot to crown and back down the inside.
const BLADE = [[8.3, 12], [7.3, 14.2], [6.2, 17.5], [5.6, 21.5], [5.5, 25.5], [5.9, 29], [5.7, 32], [4.9, 34.8], [3.7, 34.4], [4.4, 31.6], [4.5, 29], [4.1, 26], [3.9, 20], [4.0, 12]];
const TIP = [[4.9, 34.8], [3.3, 38.2], [2.6, 39.2], [3.0, 37], [3.7, 34.4]];

function shaft(b) {
  loft(b, M.slate, [[12, 6.0, 6.0, 1.9], [13, 6.0, 6.0, 1.9], [13.3, 5.7, 5.7, 1.8]]);
  loft(b, M.glass, [[13.3, 4.1, 4.1, 1.35], [27, 3.6, 3.6, 1.2]]);
  // floors: three stone collars, thin steel lines between them
  for (const [y, w] of [[17.4, 4.25], [21.9, 4.05]]) {
    loft(b, M.white, [[y, w - 0.25, w - 0.25, 1.2], [y + 0.3, w, w, 1.3], [y + 0.7, w, w, 1.3], [y + 0.85, w - 0.2, w - 0.2, 1.2]]);
  }
  if (b.full) for (const y of [15.3, 19.9, 24.3]) loft(b, M.steel, [[y, 4.1, 4.1, 1.35], [y + 0.16, 4.1, 4.1, 1.35]]);
  loft(b, M.white, [[26.6, 3.6, 3.6, 1.2], [27.3, 3.95, 3.95, 1.3], [28, 3.95, 3.95, 1.3]]);
  loft(b, M.gold, [[28, 3.8, 3.8, 1.25], [28.15, 3.8, 3.8, 1.25]]);
  loft(b, M.slate, [[28.15, 2.6, 2.6, 0.9], [29.6, 0.7, 0.7, 0.25]]);
  for (const k of SIDES) {
    b.at(0, 0, 0, k * PI / 2 + PI / 4, () => {
      blade(b, M.white, BLADE, 1.2, 0.22);
      blade(b, M.gold, TIP, 0.7, 0.12);
      b.beam(M.cyan, [5.62, 21.5, 0], [5.52, 25.5, 0], 0.13);
      b.beam(M.cyan, [6.22, 17.5, 0], [5.62, 21.5, 0], 0.13);
      b.beam(M.steel, [4.3, 34.4, 0], [0, 36.3, 0], 0.26);   // stays that carry the mast
    });
    b.at(0, 0, 0, k * PI / 2, () => {
      loft(b, M.steel, [[13.3, 0.3, 0.3, 0.08], [26.8, 0.22, 0.22, 0.06]], 0, 3.95);   // mullion up the middle of each face
    });
  }
  // the ring runs through the blades
  hoop(b, M.gold, 5.9, 6.6, 0.55, 30, b.full ? 48 : 24);
  hoop(b, M.goldGlow, 6.6, 6.66, 0.16, 30.2, b.full ? 48 : 24);
}

const CORE_Y = 32.6;

function crown(b) {
  loft(b, M.steel, [[35.7, 0.42, 0.42, 0.12], [36.7, 0.42, 0.42, 0.12]]);
  loft(b, M.gold, [[36.7, 0.28, 0.28, 0.08], [41, 0.05, 0.05, 0.015]]);
  b.box(M.blink, 0.35, 0.35, 0.35, 0, 41.1, 0);
  b.glow('#ff5050', 3, 0, 41.1, 0);
  b.glow(CYAN, 11, 0, CORE_Y, 0);
  const spin = (geometry, material) => { const m = new THREE.Mesh(geometry, material); m.position.y = CORE_Y; b.object(m); return m; };
  const core = spin(new THREE.OctahedronGeometry(1).scale(1.35, 2.5, 1.35), M.core);
  const gimbal = spin(new THREE.TorusGeometry(2.7, 0.13, 4, 32), M.gold);
  b.animate((dt, t) => {
    core.rotation.y += dt * 0.5;
    core.position.y = CORE_Y + Math.sin(t * 0.9) * 0.15;
    gimbal.rotation.set(PI / 2 + Math.sin(t * 0.35) * 0.35, 0, t * 0.3);
  });
}

/** Draws the whole stronghold into a Builder (`b.full`: small parts and decals too). */
export function commandSpire(b) {
  keep(b);
  shaft(b);
  crown(b);
}
