// The Aurex Consortium's buildings. Each fills the solids its type declares in shared/game/data.js, faces +Z, stands on y = 0, is
// mirror-symmetric in x and has a silhouette of its own from above. Parts shared by all of them: aurex-parts.js. `b.full` is
// false on Low: small parts are left out. The stronghold is in spire-aurex.js.

import * as THREE from 'three';
import { Builder, glowMat } from './cities/kit.js';
import { M, emblem, vent, plinth, cornice, slit, door, finial } from './aurex-parts.js';
import { loft, blade, hoop } from './build-shapes.js';
import { commandSpire } from './spire-aurex.js';

const PI = Math.PI, CYAN = '#7fefff', FLUX = '#5dffc8';
const M_FLUX = glowMat('#1fc78d', 0.75), M_ORB = glowMat('#4fd4ff', 1.5);
const HALF = PI / 2;
const sides = (b, n, fn, a0 = 0) => { for (let k = 0; k < n; k++) b.at(0, 0, 0, a0 + k * 2 * PI / n, () => fn(k)); };
const mirror = (fn) => { fn(-1); fn(1); };

/** Rotating gun house: a faceted wedge between armoured cheeks, `barrels` guns with sleeves and muzzle brakes, one thin eye. */
function gunHouse(y, s, len, barrels) {
  const h = new Builder();
  h.at(0, 0, 0, -HALF, () => {   // profile in (forward, height), as wide as the house
    blade(h, M.white, [[-1.15 * s, -0.5 * s], [0.75 * s, -0.5 * s], [1.15 * s, -0.12 * s], [0.95 * s, 0.32 * s], [0.1 * s, 0.68 * s], [-0.85 * s, 0.68 * s], [-1.3 * s, 0.2 * s]], 1.25 * s, 0.1 * s);
    mirror((k) => h.at(0, 0, k * 0.78 * s, 0, () => {
      blade(h, M.slate, [[-1.0 * s, -0.62 * s], [0.5 * s, -0.62 * s], [0.95 * s, -0.1 * s], [0.45 * s, 0.4 * s], [-0.75 * s, 0.4 * s]], 0.36 * s, 0.08 * s);
      h.box(M.gold, 0.9 * s, 0.07 * s, 0.4 * s, -0.12 * s, 0.1 * s, 0);
    }));
  });
  for (let i = 0; i < barrels; i++) {
    const x = barrels > 1 ? (i - 0.5) * 0.66 * s : 0, z = 0.9 * s;
    h.cyl(M.slate, 0.2 * s, 0.25 * s, len * 0.42, 8, x, 0, z, 0, HALF);
    h.cyl(M.panel, 0.11 * s, 0.13 * s, len * 0.92, 8, x, 0, z, 0, HALF);
    h.cyl(M.slate, 0.19 * s, 0.19 * s, len * 0.16, 8, x, 0, z + len * 0.84, 0, HALF);
    h.cyl(M.gold, 0.265 * s, 0.265 * s, 0.07 * s, 8, x, 0, z + len * 0.36, 0, HALF);
  }
  h.box(M.cyan, 0.62 * s, 0.07 * s, 0.05, 0, 0.42 * s, 0.86 * s, 0, 0.45);
  const pivot = h.build().group;
  pivot.position.y = y;
  return pivot;
}

export const AUREX = {
  stronghold: commandSpire,

  // Four claws close over a standing column of flux; the pump collar rides up and down it.
  extractor(b) {
    plinth(b, 7, 7, 0.6, 0.9);
    loft(b, M.white, [[0.6, 2.9, 2.9, 0.9], [2.3, 2.55, 2.55, 0.8], [2.6, 2.2, 2.2, 0.7]]);
    loft(b, M.slate, [[2.6, 1.9, 1.9, 0.6], [3.1, 1.5, 1.5, 0.5]]);
    b.cyl(M_FLUX, 0.62, 0.62, 2.9, 8, 0, 3, 0);
    sides(b, 4, () => {
      blade(b, M.white, [[4.45, 0.4], [4.5, 1.3], [3.9, 3.3], [2.7, 5.2], [1.5, 6.3], [0.8, 6.5], [0.8, 5.9], [1.7, 5.2], [2.7, 3.6], [3.1, 1.8], [3.1, 0.4]], 0.75, 0.14);
      b.beam(M.gold, [4.42, 1.55, 0], [3.95, 3.15, 0], 0.14);
    }, PI / 4);
    loft(b, M.slate, [[5.8, 1.15, 1.15, 0.4], [6.3, 1.0, 1.0, 0.35]]);
    loft(b, M.gold, [[6.3, 0.85, 0.85, 0.3], [6.42, 0.85, 0.85, 0.3]]);
    finial(b, 0, 6.42, 0, 0.3, 1.8);
    for (const k of [0, 1, 2, 3]) b.at(0, 0, 0, k * HALF, () => {
      loft(b, M.panel, [[0.5, 1.25, 0.5, 0.15], [1.7, 1.25, 0.5, 0.15], [2.0, 1.0, 0.3, 0.12]], 0, 2.85);
      if (k === 0) emblem(b, M.gold, 0.46, 1.2, 3.36); else if (b.full) vent(b, 0, 0.8, 3.33, 1.7, 0.8);
    });
    const collar = new Builder();
    hoop(collar, M.gold, 0.7, 1.05, 0.28, 0, 16);
    const ring = b.object(collar.build().group);
    b.animate((dt, t) => { ring.position.y = 4.3 + Math.sin(t * 1.4) * 0.75; });
    ring.position.y = 4.3;
    b.glow(FLUX, 4.5, 0, 4.5, 0);
  },

  // A bunker between two leaning gate towers, racks of shells along both flanks.
  armory(b) {
    plinth(b, 12, 9, 0.6, 0.5);
    loft(b, M.white, [[0.6, 5.6, 4.1, 0.5], [2.2, 5.4, 3.95, 0.5], [6.3, 5.2, 3.75, 0.5]]);
    const deck = cornice(b, 11.2, 8.2, 6.1, 0.5);
    loft(b, M.glassDeep, [[deck, 2.9, 1.9, 0.4], [deck + 0.75, 2.9, 1.9, 0.4]], 0, -0.6);
    loft(b, M.white, [[deck + 0.75, 3.2, 2.2, 0.4], [deck + 1.05, 3.2, 2.2, 0.4], [deck + 1.3, 2.7, 1.7, 0.4]], 0, -0.6);
    mirror((s) => {
      loft(b, M.white, [[0.3, 1.15, 1.2, 0.3], [1.0, 1.15, 1.2, 0.3], [1.3, 1.0, 1.05, 0.3], [7.6, 0.8, 0.8, 0.25]], s * 4.6, 3.3);
      loft(b, M.slate, [[7.6, 0.68, 0.68, 0.2], [7.95, 0.68, 0.68, 0.2]], s * 4.6, 3.3);
      loft(b, M.white, [[7.95, 0.86, 0.86, 0.26], [8.5, 0.86, 0.86, 0.26], [8.9, 0.5, 0.5, 0.16]], s * 4.6, 3.3);
      finial(b, s * 4.6, 8.9, 3.3, 0.26, 1.6);
      slit(b, s * 4.6, 2.2, 4.3, 4.4, 0.035);
      // shells standing in a slate rack
      b.block(M.slate, 0.3, 3.3, 5.2, s * 5.35, 1.4, -0.9);
      b.block(M.panel, 0.7, 0.3, 5.4, s * 5.55, 1.3, -0.9);
      if (b.full) for (let k = 0; k < 6; k++) {
        const z = -3.05 + k * 0.86;
        b.cyl(M.panel, 0.27, 0.27, 1.9, 8, s * 5.62, 1.6, z);
        b.cyl(M.gold, 0.05, 0.27, 0.75, 8, s * 5.62, 3.5, z);
        b.cyl(M.gold, 0.29, 0.29, 0.12, 8, s * 5.62, 2.1, z);
      }
      b.block(M.panel, 0.7, 0.14, 5.4, s * 5.55, 2.7, -0.9);
    });
    door(b, 4.2, 3.4, 3.95, 0.45, 0.55);
    b.block(M.slate, 5.2, 1.9, 0.2, 0, 4.15, 3.85);
    emblem(b, M.gold, 0.72, 5.12, 4.02);
    if (b.full) { mirror((s) => { vent(b, s * 2.6, 1.3, -4.05, 2.2, 1.4); }); }
    b.glow(CYAN, 2.4, 0, 3.0, 4.8);
  },

  // A glass dome held by six white ribs that meet under a lit lantern.
  nanolab(b) {
    const oct = (r) => r * 0.5858;
    loft(b, M.slate, [[0, 4.9, 4.9, oct(4.9)], [0.6, 4.9, 4.9, oct(4.9)], [0.8, 4.7, 4.7, oct(4.7)]]);
    loft(b, M.white, [[0.8, 4.6, 4.6, oct(4.6)], [2.5, 4.4, 4.4, oct(4.4)], [2.8, 4.65, 4.65, oct(4.65)], [3.25, 4.65, 4.65, oct(4.65)]]);
    loft(b, M.gold, [[3.25, 4.5, 4.5, oct(4.5)], [3.37, 4.5, 4.5, oct(4.5)]]);
    b.geo(new THREE.SphereGeometry(4.25, b.full ? 20 : 12, b.full ? 8 : 5, 0, PI * 2, 0, HALF), M.glass, 0, 3.3, 0, 0, 0, 0, 1, 1.18, 1);
    const arc = [];
    for (let k = 0; k <= 6; k++) { const a = k / 6 * 1.36; arc.push([Math.cos(a) * 4.75, 3.2 + Math.sin(a) * 5.55]); }
    const inner = arc.map(([r, y]) => [r * 0.87, 3.2 + (y - 3.2) * 0.9]).reverse();
    sides(b, 6, () => {
      blade(b, M.white, [[5.05, 0.5], [5.05, 1.8], ...arc, ...inner, [4.2, 0.5]], 0.5, 0.1);
      b.beam(M.gold, [5.05, 0.7, 0], [5.05, 1.7, 0], 0.12);
    });
    loft(b, M.white, [[8.3, 1.3, 1.3, 0.55], [8.9, 1.3, 1.3, 0.55], [9.1, 1.0, 1.0, 0.4]]);
    loft(b, M.gold, [[9.1, 0.9, 0.9, 0.38], [9.2, 0.9, 0.9, 0.38]]);
    sides(b, 3, () => blade(b, M.white, [[1.0, 9.1], [1.05, 10.2], [0.55, 11.6], [0.45, 11.5], [0.7, 10.2], [0.7, 9.1]], 0.16, 0.03), HALF);
    door(b, 1.9, 2.3, 4.55, 0.35, 0.35);
    b.block(M.slate, 1.25, 1.05, 0.2, 0, 3.02, 4.75);
    emblem(b, M.gold, 0.42, 3.55, 4.9);
    if (b.full) sides(b, 4, (k) => { if (k) vent(b, 0, 1.2, 4.55, 2.2, 0.8); });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.42).scale(1, 1.7, 1), M_ORB);
    core.position.y = 10.1;
    b.object(core);
    b.animate((dt) => { core.rotation.y += dt * 0.8; });
    b.glow(CYAN, 3.5, 0, 10.1, 0);
  },

  // An assembly hall under a sawtooth roof; a crane bridge travels above it on two rails.
  works(b) {
    plinth(b, 11.2, 9.2, 0.5, 0.4);
    loft(b, M.white, [[0.5, 5.0, 4.1, 0.4], [1.6, 4.85, 4.0, 0.4], [4.4, 4.75, 3.9, 0.4]]);
    loft(b, M.gold, [[4.4, 4.7, 3.86, 0.4], [4.5, 4.7, 3.86, 0.4]]);
    loft(b, M.slate, [[4.5, 4.75, 3.9, 0.4], [4.8, 4.6, 3.8, 0.4]]);
    b.at(0, 0, 0, -HALF, () => {   // three north-light teeth: a glass face to the front, a stone slope behind
      for (const z of [-2.5, 0, 2.5]) {
        b.at(z, 4.8, 0, 0, () => {
          blade(b, M.white, [[1.12, 0], [1.12, 0.12], [0.92, 1.2], [0.75, 1.2], [-1.2, 0.18], [-1.2, 0]], 8.6, 0.05);
          b.box(M.glassDeep, 0.06, 0.92, 8.0, 1.06, 0.62, 0, 0, 0, 0.18);
        });
      }
    });
    mirror((s) => {
      for (const z of [-3.9, 0, 3.9]) loft(b, M.white, [[0.3, 0.5, 0.55, 0.12], [1.2, 0.5, 0.55, 0.12], [1.4, 0.4, 0.42, 0.1], [6.0, 0.32, 0.34, 0.08], [6.4, 0.45, 0.6, 0.1]], s * 5.1, z);
      b.block(M.slate, 0.5, 0.36, 9.0, s * 5.1, 6.4, 0);
      b.block(M.gold, 0.14, 0.1, 9.0, s * 5.1, 6.76, 0);
      if (b.full) for (const z of [-1.95, 1.95]) b.at(s * 4.88, 0, z, s * HALF, () => vent(b, 0, 1.6, 0, 2.2, 1.6));
      slit(b, s * 3.9, 1.5, 4.02, 2.4, 0.03);
    });
    door(b, 5.0, 3.1, 3.95, 0.45, 0.55);
    b.block(M.slate, 1.7, 1.1, 0.2, 0, 3.75, 4.35);
    emblem(b, M.gold, 0.42, 4.3, 4.5);
    const c = new Builder();
    loft(c, M.gold, [[0, 5.3, 0.4, 0.12], [0.45, 5.3, 0.4, 0.12]]);
    loft(c, M.slate, [[-0.5, 0.6, 0.55, 0.12], [0.62, 0.6, 0.55, 0.12]]);
    c.box(M.cyan, 0.7, 0.06, 0.06, 0, 0.1, 0.57);
    const crane = b.object(c.build().group);
    crane.position.set(0, 6.85, 1.3);
    b.animate((dt, t) => { crane.position.z = Math.sin(t * 0.25) * 2.9 + 0.2; });
  },

  // A foundry: an arched furnace hall between two heavy blocks, with twin stacks behind.
  siege(b) {
    plinth(b, 14, 10, 0.6, 0.5);
    const seg = b.full ? 14 : 8, vault = (r, y) => Array.from({ length: seg + 1 }, (_, k) => [Math.cos(k / seg * PI) * r, y + Math.sin(k / seg * PI) * r]);
    const arch = (R, r, y, foot) => [[R, foot], ...vault(R, y), [-R, foot], [-r, foot], ...vault(r, y).reverse(), [r, foot]];
    b.at(0, 0, -0.5, 0, () => blade(b, M.slate, [[3.6, 0.5], ...vault(3.6, 5), [-3.6, 0.5]], 7.6, 0.05));
    for (const z of [-3.6, -1.6, 0.4, 2.4]) b.at(0, 0, z, 0, () => blade(b, M.white, arch(4.05, 3.45, 5, 0.6), 0.7, 0.12));
    b.at(0, 0, 3.95, 0, () => {   // the front arch, doubled in gold
      blade(b, M.white, arch(4.3, 3.0, 5, 0), 1.3, 0.18);
      blade(b, M.gold, arch(3.12, 2.94, 5, 0.1), 1.42, 0.03);
    });
    mirror((s) => {
      loft(b, M.white, [[0.6, 1.5, 4.5, 0.45], [1.9, 1.4, 4.4, 0.45], [5.8, 1.25, 4.2, 0.45]], s * 5.45);
      cornice(b, 2.9, 8.8, 5.6, 0.4, s * 5.45);
      slit(b, s * 5.45, 1.8, 4.36, 3.4, 0.05);
      if (b.full) for (const z of [-2.2, 1.6]) b.at(s * 6.8, 0, z, s * HALF, () => vent(b, 0, 1.7, 0, 2.6, 2.2));
      // stacks
      loft(b, M.white, [[6.6, 1.05, 1.05, 0.35], [7.2, 0.8, 0.8, 0.3], [10.6, 0.62, 0.62, 0.25]], s * 5.45, -2.7);
      loft(b, M.slate, [[10.6, 0.75, 0.75, 0.3], [11.4, 0.75, 0.75, 0.3]], s * 5.45, -2.7);
      loft(b, M.goldGlow, [[11.4, 0.5, 0.5, 0.2], [11.46, 0.5, 0.5, 0.2]], s * 5.45, -2.7);
      loft(b, M.gold, [[8.8, 0.76, 0.76, 0.3], [8.95, 0.76, 0.76, 0.3]], s * 5.45, -2.7);
      b.glow('#ffb050', 3, s * 5.45, 11.8, -2.7);
      // deck guns' shells, waiting
      if (b.full) for (const z of [0.2, 1.3, 2.4]) { b.cyl(M.panel, 0.32, 0.32, 1.1, 8, s * 5.45, 6.68, z); b.cyl(M.gold, 0.06, 0.32, 0.7, 8, s * 5.45, 7.78, z); }
    });
    b.at(0, 0, 3.6, 0, () => {
      mirror((s) => {
        b.block(M.slate, 2.85, 4.9, 0.25, s * 1.45, 0.1, 0);
        if (b.full) for (let k = 0; k < 5; k++) b.beam(M.panel, [s * 2.75, 0.5 + k * 0.92, 0.18], [s * 0.3, 1.0 + k * 0.92, 0.18], 0.16);
        b.block(M.gold, 0.12, 4.9, 0.1, s * 0.13, 0.1, 0.16);
      });
      b.box(M.cyan, 5.9, 0.08, 0.08, 0, 5.06, 0.2);
      b.block(M.slate, 5.9, 2.4, 0.2, 0, 5.1, -0.05);
      emblem(b, M.gold, 0.95, 6.35, 0.12);
    });
    if (b.full) b.at(0, 0, -4.3, PI, () => { vent(b, -1.7, 1.2, 0.05, 2.4, 2.4); vent(b, 1.7, 1.2, 0.05, 2.4, 2.4); });
    b.glow(CYAN, 3, 0, 4.6, 4.6);
  },

  // Three tall leaves around a mast; the ring they carry turns, and marks the spawn point from afar.
  beacon(b) {
    loft(b, M.slate, [[0, 1.75, 1.75, 0.7], [0.35, 1.75, 1.75, 0.7], [0.5, 1.6, 1.6, 0.65]]);
    loft(b, M.white, [[0.5, 1.2, 1.2, 0.5], [0.9, 1.0, 1.0, 0.42]]);
    hoop(b, M.cyan, 1.32, 1.4, 0.05, 0.5, 24);
    loft(b, M.panel, [[0.9, 0.36, 0.36, 0.14], [7.4, 0.2, 0.2, 0.08]]);
    sides(b, 3, () => {
      blade(b, M.white, [[1.45, 0.45], [1.25, 1.6], [0.8, 4.2], [0.95, 6.6], [1.25, 8.0], [0.95, 7.7], [0.55, 6.4], [0.32, 4.2], [0.42, 0.45]], 0.3, 0.07);
      b.beam(M.gold, [1.27, 1.6, 0], [0.86, 4.0, 0], 0.08);
    }, HALF);
    loft(b, M.gold, [[7.4, 0.42, 0.42, 0.16], [7.55, 0.42, 0.42, 0.16]]);
    finial(b, 0, 7.55, 0, 0.16, 3.2);
    const r = new Builder();
    hoop(r, M.gold, 1.32, 1.52, 0.22, -0.11, 24);
    hoop(r, M.goldGlow, 1.52, 1.55, 0.08, -0.04, 24);
    const ring = b.object(r.build().group);
    b.animate((dt, t) => { ring.rotation.set(Math.sin(t * 0.8) * 0.28, t * 0.7, 0); ring.position.y = 9.1 + Math.sin(t * 1.5) * 0.12; });
    ring.position.y = 9.1;
    b.glow('#ffcf5a', 4, 0, 9.1, 0);
  },

  sentry(b, v) {
    loft(b, M.slate, [[0, 1.5, 1.5, 0.6], [0.35, 1.5, 1.5, 0.6], [0.55, 1.3, 1.3, 0.55]]);
    loft(b, M.white, [[0.55, 0.85, 0.85, 0.35], [1.9, 0.6, 0.6, 0.25]]);
    loft(b, M.slate, [[1.9, 0.72, 0.72, 0.3], [2.3, 0.72, 0.72, 0.3]]);
    loft(b, M.gold, [[1.72, 0.7, 0.7, 0.29], [1.82, 0.7, 0.7, 0.29]]);
    sides(b, 4, () => blade(b, M.white, [[1.45, 0.4], [1.4, 0.95], [0.75, 1.75], [0.55, 1.75], [0.55, 0.4]], 0.4, 0.08), PI / 4);
    slit(b, 0, 0.8, 0.86, 0.8, 0.18, 0.26);
    v.head = b.object(gunHouse(2.72, 0.62, 1.75, 1));
  },

  cannon(b, v) {
    loft(b, M.slate, [[0, 2.45, 2.45, 0.9], [0.5, 2.45, 2.45, 0.9], [0.9, 2.1, 2.1, 0.8]]);
    loft(b, M.white, [[0.9, 1.65, 1.65, 0.65], [2.7, 1.25, 1.25, 0.5], [3.0, 1.5, 1.5, 0.6], [3.25, 1.5, 1.5, 0.6]]);
    loft(b, M.gold, [[3.25, 1.42, 1.42, 0.58], [3.37, 1.42, 1.42, 0.58]]);
    sides(b, 4, () => {
      blade(b, M.white, [[2.75, 0.3], [2.7, 1.3], [1.75, 2.9], [1.2, 2.9], [1.2, 0.3]], 0.7, 0.13);
      b.beam(M.gold, [2.62, 1.52, 0], [1.98, 2.6, 0], 0.12);
    }, PI / 4);
    b.block(M.slate, 1.3, 1.3, 0.2, 0, 1.15, 1.5);
    emblem(b, M.gold, 0.42, 1.8, 1.65);
    if (b.full) sides(b, 4, (k) => { if (k) vent(b, 0, 1.15, 1.52, 1.2, 1.0); });
    v.head = b.object(gunHouse(4.05, 1.35, 3.1, 2));
  },

  // A battered curtain wall: slate foot, stone face with framed panels, a coping with a gold line, piers at both ends.
  wall(b) {
    b.at(0, 0, 0, HALF, () => {
      blade(b, M.slate, [[0.8, 0], [0.8, 0.5], [0.66, 0.75], [-0.66, 0.75], [-0.8, 0.5], [-0.8, 0]], 9.9, 0.03);
      blade(b, M.white, [[0.62, 0.7], [0.42, 3.75], [0.62, 4.0], [0.62, 4.35], [0.45, 4.6], [-0.45, 4.6], [-0.62, 4.35], [-0.62, 4.0], [-0.42, 3.75], [-0.62, 0.7]], 9.7, 0.04);
    });
    const lean = 0.0655;
    mirror((s) => {
      loft(b, M.white, [[0, 0.5, 0.8, 0.15], [0.9, 0.5, 0.8, 0.15], [1.1, 0.42, 0.7, 0.13], [4.7, 0.36, 0.58, 0.11], [4.95, 0.48, 0.72, 0.13], [5.15, 0.36, 0.58, 0.11]], s * 4.5);
      loft(b, M.white, [[0.6, 0.24, 0.74, 0.08], [3.9, 0.18, 0.6, 0.06]], s * 1.55);
      finial(b, s * 4.5, 5.15, 0, 0.17, 1.0);
      b.at(0, 0, 0, s > 0 ? 0 : PI, () => {   // both faces carry the same dressing
        b.box(M.gold, 9.3, 0.08, 0.06, 0, 4.17, 0.63);
        b.box(M.slate, 2.3, 2.5, 0.1, 0, 2.35, 0.5, 0, -lean);
        emblem(b, M.gold, 0.66, 2.45, 0.6);
        for (const x of [-3, 3]) {
          b.box(M.slate, 2.0, 2.5, 0.1, x, 2.35, 0.5, 0, -lean);
          b.box(M.cyan, 1.7, 0.06, 0.06, x, 3.42, 0.5, 0, -lean);
          if (b.full) for (const y of [1.6, 2.2, 2.8]) b.box(M.panel, 1.7, 0.2, 0.12, x, y, 0.55 - (y - 2.2) * lean, 0, -lean);
        }
      });
    });
  },

  // A three-pronged fork that cups the shield orb.
  pylon(b) {
    loft(b, M.slate, [[0, 1.2, 1.2, 0.48], [0.4, 1.2, 1.2, 0.48], [0.6, 1.0, 1.0, 0.4]]);
    loft(b, M.white, [[0.6, 0.62, 0.62, 0.25], [3.6, 0.32, 0.32, 0.13]]);
    loft(b, M.gold, [[3.6, 0.45, 0.45, 0.18], [3.75, 0.45, 0.45, 0.18]]);
    loft(b, M.slate, [[3.75, 0.36, 0.36, 0.14], [4.7, 0.16, 0.16, 0.06]]);
    sides(b, 3, () => {
      blade(b, M.white, [[1.05, 0.5], [0.95, 1.4], [0.5, 3.4], [0.75, 4.5], [1.35, 5.6], [1.4, 6.8], [0.95, 7.9], [1.05, 6.8], [0.98, 5.8], [0.4, 4.9], [0.15, 3.6], [0.4, 0.5]], 0.26, 0.055);
      b.beam(M.cyan, [1.42, 5.75, 0], [1.44, 6.7, 0], 0.07);
    }, HALF);
    slit(b, 0, 1.0, 0.6, 1.9, 0.1, 0.24);
    const orb = b.object(new THREE.Mesh(new THREE.IcosahedronGeometry(0.58, 1), M_ORB));
    const h = new Builder();
    hoop(h, M.gold, 0.78, 0.88, 0.09, -0.045, 20);
    const band = b.object(h.build().group);
    b.animate((dt, t) => { orb.position.y = band.position.y = 6.3 + Math.sin(t * 1.6) * 0.1; orb.rotation.y += dt; band.rotation.set(Math.sin(t) * 0.5, 0, Math.cos(t * 0.8) * 0.5); });
    orb.position.y = band.position.y = 6.3;
    b.glow(CYAN, 4, 0, 6.3, 0);
  },

  // An open hopper heaped with ore over a stone bay.
  depot(b) {
    plinth(b, 5.2, 4.4, 0.45, 0.35);
    loft(b, M.white, [[0.45, 2.3, 1.9, 0.35], [1.7, 2.05, 1.65, 0.35]]);
    loft(b, M.slate, [[1.7, 1.9, 1.5, 0.3], [1.95, 1.9, 1.5, 0.3]]);
    loft(b, M.white, [[1.95, 1.8, 1.4, 0.3], [2.95, 2.45, 2.05, 0.4], [3.3, 2.45, 2.05, 0.4]]);
    loft(b, M.gold, [[3.3, 2.4, 2.0, 0.4], [3.4, 2.4, 2.0, 0.4]]);
    b.block(M.slate, 4.2, 0.04, 3.4, 0, 3.4, 0);
    for (const [x, z, r, h, a] of [[0, 0, 0.75, 1.5, 0.3], [-1.0, 0.45, 0.55, 1.0, 1.1], [1.0, 0.45, 0.55, 1.0, 0.4], [-0.75, -0.75, 0.5, 0.85, 2], [0.75, -0.75, 0.5, 0.85, 0.9], [0, 0.95, 0.42, 0.7, 0.2], [-1.6, -0.4, 0.36, 0.55, 0.5], [1.6, -0.4, 0.36, 0.55, 1.3]]) {
      b.cyl(M_FLUX, 0.04, r, h, 5, x, 3.4, z, a, x * -0.08, x * -0.16);
    }
    mirror((s) => {
      for (const z of [-1.55, 1.55]) b.at(s * 2.0, 0, z, s > 0 ? 0 : PI, () => blade(b, M.white, [[0.6, 0.3], [0.45, 1.6], [0.62, 3.1], [0.2, 3.1], [0, 1.6], [0, 0.3]], 0.4, 0.07));
      if (b.full) b.at(s * 2.2, 0, 0, s * HALF, () => vent(b, 0, 0.65, 0, 1.6, 0.8));
    });
    b.block(M.slate, 1.7, 1.15, 0.25, 0, 0.45, 1.85);
    b.box(M.cyan, 1.6, 0.06, 0.06, 0, 1.52, 2.0);
    b.box(M.panel, 1.5, 0.12, 0.9, 0, 0.75, 1.95, 0, 0.5);
    b.block(M.slate, 1.0, 0.9, 0.2, 0, 2.2, 1.95);
    emblem(b, M.gold, 0.34, 2.68, 2.09);
    b.glow(FLUX, 3, 0, 4.2, 0);
  },

  // A strongbox with a round door taller than a soldier, and a dish that keeps the uplink.
  vault(b) {
    plinth(b, 5.4, 5.4, 0.5, 0.6);
    loft(b, M.white, [[0.5, 2.45, 2.45, 0.6], [1.2, 2.35, 2.35, 0.6], [3.0, 2.2, 2.2, 0.6]]);
    cornice(b, 5.0, 5.0, 2.95, 0.6);
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.at(x * 1.95, 0, z * 1.95, Math.atan2(-z, x), () => blade(b, M.white, [[0.95, 0.35], [0.9, 1.3], [0.45, 3.5], [-0.3, 3.5], [-0.3, 0.35]], 0.8, 0.14));
    b.at(0, 1.85, 2.15, 0, () => {
      b.cyl(M.slate, 1.38, 1.38, 0.3, 24, 0, 0, 0, 0, HALF);
      b.at(0, 0, 0.2, 0, () => hoop(b, M.gold, 1.1, 1.3, 0.2, 0, 24), HALF);
      b.cyl(M.panel, 0.98, 1.05, 0.42, 16, 0, 0, 0, 0, HALF);
      b.cyl(M.gold, 0.26, 0.3, 0.6, 8, 0, 0, 0, 0, HALF);
      for (let k = 0; k < 3; k++) b.box(M.slate, 1.7, 0.13, 0.12, 0, 0, 0.45, 0, 0, k * PI / 3 + HALF);
      if (b.full) for (let k = 0; k < 8; k++) b.cyl(M.panel, 0.08, 0.08, 0.42, 6, Math.cos((k + 0.5) * PI / 4) * 1.2, Math.sin((k + 0.5) * PI / 4) * 1.2, 0, 0, HALF);
    });
    mirror((s) => { b.at(s * 2.32, 0, 0, s * HALF, () => { slit(b, 0, 1.0, 0, 1.6, 0.09); if (b.full) mirror((k) => vent(b, k * 0.85, 1.1, -0.02, 0.9, 1.2)); }); });
    loft(b, M.slate, [[4.0, 0.9, 0.9, 0.35], [4.3, 0.6, 0.6, 0.25]]);
    loft(b, M.white, [[4.3, 0.3, 0.3, 0.12], [5.0, 0.2, 0.2, 0.08]]);
    const d = new Builder();
    d.at(0, 0, 0, 0, () => {
      const bowl = [[0.12, 0], [0.7, 0.14], [1.15, 0.42], [1.2, 0.42], [0.72, 0.05], [0.12, -0.12]].map(([r, y]) => new THREE.Vector2(r, y));
      d.geo(new THREE.LatheGeometry(bowl, 16), M.white);
      hoop(d, M.gold, 1.14, 1.24, 0.08, 0.4, 16);
      d.cyl(M.panel, 0.04, 0.05, 0.75, 6);
      d.cyl(M.cyan, 0.1, 0.1, 0.14, 8, 0, 0.75, 0);
    }, 0.75);
    const dish = b.object(d.build().group);
    dish.position.y = 5.25;
    b.animate((dt) => { dish.rotation.y += dt * 0.35; });
    b.glow(CYAN, 2, 0, 5.8, 0);
  },
};
