// The Unbound's buildings: machines and wreckage put back to work, each one a thing you can name from across the field. Each fills
// the solids its type declares in shared/game/data.js, faces +Z and stands on y = 0. Parts shared by all of them: unbound-parts.js.
// `b.full` is false on Low: small parts are left out.

import * as THREE from 'three';
import { Builder, glowMat } from './cities/kit.js';
import { tireStack } from './cities/unbound.js';
import { M, mark, footing, plateWall, rib, chimney, sandbags, warBanner, teeth, lamp, box, drum } from './unbound-parts.js';
import { loft, blade, corrugated, cog, vary } from './build-shapes.js';

const PI = Math.PI, HALF = PI / 2, WARM = '#ffb060', FIRE = '#ff7a2a', FLUX = '#5dffc8';
const M_FLUX = glowMat('#1fc78d', 0.75), M_ORB = glowMat('#8fe04a', 1.1);

/** Moving part: its own small builder, added at (x, y, z). Returns the group. */
function part(b, x, y, z, draw) {
  const p = new Builder();
  p.full = b.full;
  draw(p);
  const g = p.build().group;
  g.position.set(x, y, z);
  return b.object(g);
}

/** Heap of glowing ore, spread over w x d. */
function oreHeap(b, w, d, y, n = 7) {
  for (let k = 0; k < n; k++) b.cyl(M_FLUX, 0.04, 0.32 + vary(k) * 0.3, 0.6 + vary(k + 5) * 0.8, 5, (vary(k + 11) - 0.5) * w, y, (vary(k + 17) - 0.5) * d, k, (vary(k + 2) - 0.5) * 0.7, (vary(k + 3) - 0.5) * 0.7);
}

/** Turret head: a scrap casemate behind a raked shield, drum on one side, `n` heavy guns; `maw` rings the muzzles with teeth. */
function gunHouse(y, s, len, n, maw) {
  const h = new Builder();
  h.at(0, 0, 0, -HALF, () => {
    blade(h, M.iron, [[-1.1 * s, -0.5 * s], [0.8 * s, -0.5 * s], [0.9 * s, 0.5 * s], [-0.7 * s, 0.62 * s], [-1.2 * s, 0.2 * s]], 1.5 * s, 0.05 * s);
    blade(h, M.rust, [[0.75 * s, -0.62 * s], [1.0 * s, -0.62 * s], [1.25 * s, -0.1 * s], [0.95 * s, 0.85 * s], [0.75 * s, 0.8 * s], [1.0 * s, -0.1 * s]], 1.95 * s, 0.04 * s);
  });
  h.box(M.pale, 0.5 * s, 0.55 * s, 0.07 * s, 0.68 * s, 0.35 * s, 1.18 * s, 0, -0.32, 0.12);
  h.cyl(M.paint, 0.42 * s, 0.42 * s, 0.5 * s, 10, -0.75 * s, 0, -0.2 * s, 0, 0, HALF);   // ammunition drum
  h.beam(M.dark, [-1.0 * s, 0.2 * s, -0.1 * s], [-0.4 * s, 0.35 * s, 0.7 * s], 0.16 * s);
  h.beam(M.iron, [0.5 * s, 0.5 * s, -0.7 * s], [0.62 * s, 1.5 * s, -0.8 * s], 0.05 * s);
  for (let i = 0; i < n; i++) {
    const x = n > 1 ? (i - 0.5) * 0.8 * s : 0, z = 0.9 * s;
    h.cyl(M.dark, 0.17 * s, 0.2 * s, len, 8, x, 0, z, 0, HALF);
    h.cyl(M.iron, 0.29 * s, 0.29 * s, len * 0.3, 8, x, 0, z + len * 0.12, 0, HALF);
    h.cyl(M.rust, (maw ? 0.42 : 0.27) * s, 0.2 * s, len * 0.22, 8, x, 0, z + len * 0.78, 0, HALF);
    if (maw) { h.cyl(M.dark, 0.35 * s, 0.35 * s, 0.02, 8, x, 0, z + len * 1.0, 0, HALF); h.cyl(M.ember, 0.15 * s, 0.15 * s, 0.03, 8, x, 0, z + len * 1.0, 0, HALF); }
  }
  if (maw) for (let k = 0; k < 5; k++) h.at((k - 2) * 0.36 * s, 0.78 * s, 1.0 * s, 0, () => blade(h, M.pale, [[-0.13 * s, 0], [0.13 * s, 0], [0, 0.42 * s]], 0.09 * s, 0), 0.5);
  h.box(M.lamp, 0.55 * s, 0.09 * s, 0.05, 0, 0.42 * s, 1.17 * s, 0, -0.32);
  const pivot = h.build().group;
  pivot.position.y = y;
  return pivot;
}

export const UNBOUND = {
  // The War Hall: a ring fort of plate and hull ribs around a roaring furnace stack, a toothed gate, towers of unequal height.
  stronghold(b) {
    footing(b, 20.2, 20.2, 0.9);
    loft(b, M.dark, [[0.8, 9.3, 9.3, 1.2], [11.2, 9.0, 9.0, 1.2]]);
    b.block(M.iron, 18.8, 0.5, 18.8, 0, 11.3, 0);
    for (let k = 0; k < 4; k++) b.at(0, 0, 0, k * HALF, () => {
      if (k === 0) {
        for (const s of [-1, 1]) b.at(s * 5.9, 0, 0, 0, () => plateWall(b, 4.6, 10.4, 0.6, 9.2, 10 + s * 5, { rough: 0.12, straps: 3 }));
        b.at(0, 0, 0, 0, () => plateWall(b, 7.4, 3.6, 7.6, 9.2, 31, { rough: 0.1, straps: 1 }));
      } else plateWall(b, 16.4, 10.6, 0.6, 9.2, 50 * k, { rough: 0.13, straps: 3, wide: 2.3 });
      for (const x of k === 0 ? [-3.9, 3.9] : [-4.7, 0.6, 5.2]) b.at(x, 0, 0, -HALF, () => rib(b, x > 0 ? M.iron : M.rust, 10.7, 9.3, 12.6 + vary(k * 7 + x) * 1.6, 0.55, 1.1));
      if (b.full && k) { b.at(k === 2 ? 2.8 : -2.4, 0.6, 9.9, 0, () => { b.box(M.dark, 1.7, 0.9, 0.12, 0, 5.6, 0); b.box(M.lamp, 1.4, 0.55, 0.1, 0, 5.6, 0.05); b.at(0, 6.4, 0.5, 0, () => corrugated(b, M.rust, 2.3, 1.1), 0.45); b.glow(WARM, 3, 0, 5.5, 0.5, true); }); }
    });
    // gate: a black mouth with teeth above and below, the mark on a plate over it
    b.block(M.dark, 6.8, 7.0, 0.3, 0, 0.6, 9.35);
    b.box(M.ember, 5.6, 0.3, 0.1, 0, 0.95, 9.52);
    b.glow(FIRE, 6, 0, 2.4, 10.2, true);
    for (const s of [-1, 1]) b.block(M.iron, 2.4, 5.0, 0.22, s * 1.6, 0.9, 9.5 + s * 0.05, 0);
    b.block(M.rust, 7.6, 0.8, 1.1, 0, 7.0, 9.9);
    teeth(b, M.pale, 6.4, 1.5, 7.05, 10.3, 7, false);
    teeth(b, M.pale, 6.4, 0.9, 0.8, 10.3, 8, true);
    b.box(M.dark, 3.8, 3.0, 0.2, 0, 9.4, 9.9, 0, 0, 0.03);
    mark(b, 2.8, 0, 9.4, 10.03, 0);
    lamp(b, -3.3, 6.1, 10.1); lamp(b, 3.3, 6.3, 10.1);
    // corner towers, none like another
    for (const [x, z, r, h, m, top] of [[-8.5, 8.5, 1.75, 13.2, M.rust, 0], [8.5, 8.5, 1.9, 15.4, M.iron, 1], [8.5, -8.5, 1.7, 12.6, M.rust, 0], [-8.5, -8.5, 1.85, 14.2, M.paint, 2]]) {
      b.cyl(m, r * 0.86, r, h, 8, x, 0.2, z, PI / 8);
      for (const f of [0.22, 0.5, 0.78]) b.cyl(M.iron, r * 1.02, r * 1.04, 0.35, 8, x, h * f, z, PI / 8);
      if (top === 1) {   // lookout with a tin roof
        b.cyl(M.iron, r * 1.25, r * 0.9, 0.5, 8, x, h, z, PI / 8);
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.beam(M.rust, [x + i * 1.1, h + 0.4, z + j * 1.1], [x + i * 1.0, h + 2.6 + i * 0.2, z + j * 1.0], 0.16);
        b.at(x, h + 2.55, z, 0.2, () => corrugated(b, M.rust, 3.6, 3.4), 0.05, 0.14);
        b.glow(WARM, 3, x, h + 1.8, z, true);
      } else { b.cyl(M.dark, r * 1.12, r * 0.86, 0.9, 8, x, h, z, PI / 8); b.cyl(M.ember, r * 0.85, r * 0.85, 0.06, 8, x, h + 0.88, z); b.glow(FIRE, 5, x, h + 1.4, z, true); }
    }
    // furnace stack
    loft(b, M.iron, [[11.8, 5.6, 5.6, 1.9], [13.6, 5.3, 5.3, 1.8], [14.2, 4.7, 4.7, 1.6]]);
    b.cyl(M.rust, 3.7, 4.8, 10, 10, 0, 14.0, 0);
    b.cyl(M.iron, 4.9, 3.6, 3.2, 10, 0, 24.0, 0);
    b.cyl(M.dark, 4.5, 4.5, 0.1, 10, 0, 27.15, 0);
    b.cyl(M.ember, 3.6, 3.9, 0.2, 10, 0, 27.2, 0);
    for (const [y, r] of [[15.5, 4.85], [18.4, 4.55], [21.3, 4.25]]) b.cyl(M.iron, r, r + 0.05, 0.5, 10, 0, y, 0);
    for (let k = 0; k < 9; k++) b.at(0, 0, 0, k * 2 * PI / 9 + 0.2, () => blade(b, k % 3 ? M.iron : M.paint, [[4.2, 25.4], [4.95, 26.6], [5.3, 28.6 + vary(k) * 1.8], [4.5, 27.4]], 0.9, 0.08));
    for (const [a, h, m] of [[0.6, 9.5, M.rust], [2.0, 11.6, M.iron], [3.5, 8.6, M.paint], [4.9, 11.0, M.iron]]) b.at(0, 11.7, 0, a, () => rib(b, m, 8.4, 4.3, h, 0.6, 1.2));
    for (const [a, t] of [[1.25, 21], [2.8, 23], [5.7, 19]]) b.at(0, 0, 0, a, () => { b.beam(M.dark, [5.2, 12, 0], [4.35, t, 0], 0.5); b.beam(M.dark, [4.35, t, 0], [3.4, t + 0.5, 0], 0.5); });
    for (let k = 0; k < (b.full ? 5 : 2); k++) b.at(0, 0, 0, k * 1.3 + 0.3, () => b.box(M.ember, 0.1, 1.4, 0.7, 4.32, 16.9, 0));
    b.glow(FIRE, 13, 0, 28.6, 0, true); b.glow('#ffcf6a', 6, 0, 28, 0, true);
    // raised parapet scraps, a winch wheel, banners
    for (let k = 0; k < 10; k++) { const s = k % 4, x = -6.5 + vary(k + 3) * 13; b.at(0, 0, 0, s * HALF, () => b.box([M.rust, M.iron, M.pale][k % 3], 1.8, 1.5 + vary(k), 0.16, x, 12.3, 9.1, 0, 0, (vary(k + 8) - 0.5) * 0.2)); }
    const wheel = part(b, 7.0, 13.3, 3.4, (p) => { cog(p, M.rust, 1.5, 12, 0.35); p.cyl(M.iron, 0.4, 0.4, 0.7, 8, 0, 0, -0.35, 0, HALF); });
    b.animate((dt) => { wheel.rotation.z += dt * 0.3; });
    warBanner(b, -5.6, 9.6, 9.95, 8.4, 2.6, 5.4); warBanner(b, 6.3, 11.6, 9.0, 8.8, 2.0, 4.0, 0.12);
  },

  // A pumpjack: the walking beam nods over the well while the crank turns behind it.
  extractor(b) {
    footing(b, 7, 7, 0.5);
    b.cyl(M.iron, 0.75, 0.95, 1.6, 8, 0, 0.5, 2.0);
    b.cyl(M_FLUX, 0.5, 0.5, 1.2, 8, 0, 2.0, 2.0);
    b.cyl(M.rust, 0.72, 0.72, 0.25, 8, 0, 3.1, 2.0);
    b.glow(FLUX, 3.5, 0, 2.6, 2.1);
    for (const s of [-1, 1]) {   // the samson post
      b.beam(M.rust, [s * 1.5, 0.4, 1.3], [s * 0.3, 5.3, 0], 0.32);
      b.beam(M.rust, [s * 1.5, 0.4, -1.3], [s * 0.3, 5.3, 0], 0.32);
      b.beam(M.iron, [s * 1.2, 1.9, 0.95], [s * 1.2, 1.9, -0.95], 0.16);
    }
    b.beam(M.iron, [-1.2, 1.9, 0.95], [1.2, 1.9, 0.95], 0.16);
    b.cyl(M.iron, 0.24, 0.24, 1.3, 8, -0.65, 5.35, 0, 0, 0, -HALF);
    // engine house behind, storage tank beside it
    b.at(1.0, 0.5, -2.2, PI, () => plateWall(b, 3.4, 2.6, 0, 0.85, 5, { straps: 1, wide: 1.2 }));
    b.block(M.iron, 3.4, 2.5, 1.7, 1.0, 0.5, -2.1);
    b.at(1.0, 3.0, -2.1, 0, () => corrugated(b, M.rust, 3.9, 2.4), 0.05, 0.1);
    chimney(b, 2.2, 2.8, -2.4, 0.22, 2.2, false);
    b.cyl(M.paint, 1.05, 1.05, 2.7, 10, -2.2, 0.5, -1.9);
    b.cyl(M.iron, 0.3, 1.1, 0.45, 10, -2.2, 3.2, -1.9);
    for (const y of [1.1, 2.4]) b.cyl(M.iron, 1.1, 1.1, 0.14, 10, -2.2, y, -1.9);
    b.beam(M.dark, [-2.2, 1.0, -0.9], [-0.5, 0.9, 2.0], 0.22);
    // skirt plates between the legs keep the base solid
    b.at(0, 0.4, 0, HALF, () => plateWall(b, 4.6, 1.5, 0, 2.7, 9, { straps: 0, wide: 1.4 }));
    b.at(0, 0.4, 0, -HALF, () => plateWall(b, 4.0, 1.4, 0, 2.7, 19, { straps: 0, wide: 1.4 }));
    if (b.full) { drum(b, 2.6, 0.5, 2.5, 2); b.box(M.dark, 1.7, 1.5, 0.14, -1.9, 1.3, 2.9, 0, -0.1); mark(b, 1.3, -1.9, 1.3, 2.99); b.box(M.dark, 1.7, 1.5, 0.1, -1.9, 1.3, 2.88); }
    warBanner(b, 3.0, 0.5, -3.0, 6.6, 1.1, 2.0, 0.3);
    const beam = part(b, 0, 5.6, 0, (p) => {
      p.block(M.paint, 0.42, 0.55, 5.6, 0, -0.2, 0.1);
      p.at(0, 0, 2.7, -HALF, () => blade(p, M.rust, [[-0.3, 0.55], [0.35, 0.6], [0.62, 0], [0.4, -0.9], [0.1, -0.9], [-0.3, -0.25]], 0.55, 0.07));   // horse head
      p.block(M.iron, 1.2, 0.8, 0.8, 0, -0.35, -2.5);
    });
    const crank = part(b, 0, 2.1, -1.0, (p) => { p.cyl(M.iron, 0.28, 0.28, 1.1, 8, -0.55, 0, 0, 0, 0, -HALF); p.block(M.rust, 0.25, 1.4, 0.7, -0.62, -1.1, 0); });
    const rod = part(b, 0, 3.0, 2.0, (p) => p.cyl(M.dark, 0.06, 0.06, 2.4, 5));
    const pose = (t) => { beam.rotation.x = Math.sin(t * 1.5) * 0.2; crank.rotation.x = t * 1.5; rod.position.y = 2.75 - Math.sin(t * 1.5) * 0.45; };
    pose(0);
    b.animate((dt, t) => pose(t));
  },

  // A tin barrel-vault gun shop; one huge dud hangs over the door as the shop sign.
  armory(b) {
    footing(b, 12, 9, 0.4);
    const n = b.full ? 14 : 8, vault = (rx, ry) => Array.from({ length: n + 1 }, (_, k) => [Math.cos(k / n * PI) * rx, 0.4 + Math.sin(k / n * PI) * ry]);
    b.at(0, 0, -0.5, 0, () => blade(b, M.iron, vault(5.5, 6.6), 7.0, 0));
    for (let k = 0; k < 5; k++) b.at(0, 0, -3.6 + k * 1.55, 0, () => blade(b, [M.rust, M.iron, M.paint, M.rust, M.iron][k], [...vault(5.75, 6.9), ...vault(5.4, 6.45).reverse()], k % 2 ? 0.5 : 0.95, 0.05));
    // front: plates fitted to the arch, open shutter door
    for (const [x, w, h] of [[-4.3, 1.5, 3.4], [-3.0, 1.4, 5.0], [3.0, 1.5, 5.0], [4.3, 1.4, 3.3]]) b.block([M.pale, M.rust, M.iron, M.rust][Math.round(x + 5) % 4], w, h, 0.2, x, 0.4, 3.1 + vary(x) * 0.12);
    b.block(M.dark, 4.4, 3.5, 0.16, 0, 0.4, 3.08);
    b.box(M.lamp, 3.8, 0.12, 0.1, 0, 3.72, 3.3);
    b.glow(WARM, 4, 0, 2.6, 3.8, true);
    b.at(0, 4.0, 3.5, 0, () => corrugated(b, M.rust, 5.0, 1.7), 0.35);
    for (const x of [-2.3, 2.35]) b.beam(M.iron, [x, 0.4, 4.2], [x * 0.98, 3.8, 4.15], 0.15);
    b.at(0, 5.6, 3.7, 0, () => {   // the dud
      b.cyl(M.paint, 0.62, 0.62, 2.5, 10, -1.1, 0, 0, 0, 0, -HALF);
      b.cyl(M.pale, 0.1, 0.62, 1.0, 10, 1.4, 0, 0, 0, 0, -HALF);
      b.cyl(M.iron, 0.66, 0.66, 0.18, 10, 0.6, 0, 0, 0, 0, -HALF);
      for (let k = 0; k < 4; k++) b.at(-1.3, 0, 0, 0, () => b.box(M.iron, 0.9, 0.9, 0.07, 0, 0.5, 0), k * HALF + PI / 4);
      for (const x of [-0.6, 0.7]) b.beam(M.dark, [x, 0.5, 0], [x * 0.7, 1.35, -0.6], 0.07);
    }, 0, -0.06);
    // back wall: patched, with a roller door and a vent
    b.at(0, 0.4, -4.0, PI, () => {
      plateWall(b, 6.4, 3.4, 0, 0, 90, { straps: 1, wide: 1.5 });
      b.box(M.dark, 2.2, 1.0, 0.14, 0.4, 4.6, 0.06);
      for (let k = 0; k < (b.full ? 4 : 2); k++) b.box(M.iron, 2.2, 0.08, 0.2, 0.4, 4.25 + k * 0.24, 0.12, 0, 0.5);
    });
    // racks and stock outside
    b.at(-4.4, 0.4, 3.9, 0.12, () => { b.beam(M.iron, [-0.9, 1.3, 0], [0.9, 1.3, 0], 0.09); for (const s of [-0.9, 0.9]) b.beam(M.iron, [s, 0, 0.2], [s, 1.4, -0.05], 0.09); if (b.full) for (let k = 0; k < 5; k++) { b.beam(M.dark, [-0.7 + k * 0.35, 0.05, 0.28], [-0.7 + k * 0.35, 1.75, 0], 0.1); b.box(M.rust, 0.1, 0.45, 0.2, -0.7 + k * 0.35, 0.3, 0.25, 0, 0.15); } });
    box(b, 1, 3.7, 0.4, 3.9, 0.2); if (b.full) { box(b, 0.8, 4.8, 0.4, 3.8, -0.3); box(b, 0.7, 3.9, 1.4, 3.8, 0.5); }
    chimney(b, -2.6, 5.6, -2.2, 0.36, 2.8);
    b.box(M.dark, 1.9, 1.9, 0.12, 0, 6.0, 3.12);
    mark(b, 1.5, -3.75, 2.35, 3.42);
    warBanner(b, 5.2, 0.4, 2.6, 9.2, 1.8, 3.4, -0.15);
  },

  // Three old boilers plumbed together, something green cooking behind the portholes.
  nanolab(b) {
    b.cyl(M.concrete, 4.9, 5.0, 0.5, 12);
    const tank = (x, z, r, h, m, ports) => {
      b.cyl(m, r, r, h, 12, x, 0.5, z);
      b.geo(new THREE.SphereGeometry(r, 12, 4, 0, PI * 2, 0, HALF), M.iron, x, h + 0.5, z, 0, 0, 0, 1, 0.55, 1);
      for (const f of [0.08, 0.5, 0.94]) b.cyl(M.iron, r * 1.05, r * 1.05, 0.22, 12, x, 0.5 + h * f, z);
      b.cyl(M.iron, 0.3, 0.3, 0.5, 8, x, h + 0.4 + r * 0.5, z);
      for (const [a, y, s] of ports) b.at(x, y, z, a, () => {
        b.cyl(M.iron, s * 1.35, s * 1.35, 0.22, 10, 0, 0, r * 0.96, 0, HALF);
        b.cyl(M.green, s, s, 0.26, 10, 0, 0, r * 0.96, 0, HALF);
        b.box(M.iron, s * 2, 0.07, 0.08, 0, 0, r * 0.96 + 0.27);
        b.glow('#7dff9a', 1.8, 0, 0, r + 0.4, true);
      });
    };
    tank(-1.9, -1.0, 2.75, 7.4, M.rust, [[-0.5, 5.4, 0.55], [0.35, 4.0, 0.42]]);
    tank(2.35, -1.3, 2.2, 5.6, M.paint, [[0.6, 4.3, 0.5]]);
    tank(1.2, 2.3, 1.75, 4.0, M.pale, [[0.15, 3.3, 0.42]]);
    // pipework between the domes
    const pipe = (pts, t) => { for (let k = 0; k + 1 < pts.length; k++) b.beam(M.dark, pts[k], pts[k + 1], t); };
    pipe([[-1.9, 9.8, -1.0], [-1.9, 10.4, -1.0], [2.35, 9.6, -1.3], [2.35, 7.6, -1.3]], 0.34);
    pipe([[1.2, 5.6, 2.3], [1.2, 6.6, 2.3], [2.2, 6.8, 0.2], [2.2, 6.3, -0.4]], 0.26);
    pipe([[-3.4, 0.8, 1.9], [-3.4, 3.4, 1.6], [-2.6, 3.8, 1.2]], 0.24);
    // lean-to entrance in front of the big tank
    b.at(-2.2, 0.5, 2.9, -0.35, () => {
      b.block(M.iron, 2.7, 2.6, 1.7, 0, 0, 0);
      b.block(M.dark, 1.2, 2.0, 0.12, -0.35, 0, 0.85);
      plateWall(b, 0.75, 2.6, 0, 0.82, 71, { straps: 0, wide: 0.8 });
      b.box(M.rust, 0.7, 2.5, 0.14, 1.0, 1.25, 0.95, 0, 0, 0.05);
      b.at(0, 2.7, 0.15, 0, () => corrugated(b, M.rust, 3.2, 2.5), 0.2);
      lamp(b, -0.35, 2.1, 0.9);
    });
    b.cyl(M.iron, 0.07, 0.1, 3.4, 5, 2.35, 6.8, -1.6, 0, 0.05, 0.05);
    if (b.full) { b.box(M.dark, 1.6, 1.6, 0.1, 1.3, 1.8, 4.08, 0.1); mark(b, 1.3, 1.31, 1.8, 4.15, 0.1); drum(b, 3.6, 0.5, 1.6, 3); drum(b, 4.1, 0.5, 0.6, 1); }
    warBanner(b, -4.3, 0.5, -1.6, 9.6, 1.4, 2.6, 0.3);
  },

  // A forge with a drop hammer that never stops, under one fat chimney.
  works(b) {
    footing(b, 11.2, 9.2, 0.5);
    b.block(M.dark, 7.0, 4.9, 6.0, -1.7, 0.5, -1.2);
    b.at(-1.7, 0.5, -1.2, 0, () => {
      for (const s of [-1, 1]) b.at(s * 2.75, 0, 0, 0, () => plateWall(b, 1.6, 4.9, 0, 2.95, 20 + s, { straps: 2, wide: 1.0 }));
      for (const [ry, w, d] of [[HALF, 6, 3.45], [-HALF, 6, 3.45], [PI, 7, 2.95]]) b.at(0, 0, 0, ry, () => plateWall(b, w, 5.0, 0, d, 30 + d + ry, { straps: 2 }));
      b.at(0, 5.0, 0, 0, () => corrugated(b, M.rust, 8.0, 7.2), 0.06, 0.09);
      // the furnace mouth
      const m = 10, arc = (r) => Array.from({ length: m + 1 }, (_, k) => [Math.cos(k / m * PI) * r, 1.7 + Math.sin(k / m * PI) * r]);
      b.at(0, 0, 3.15, 0, () => { blade(b, M.iron, [[2.2, 0], ...arc(2.2), [-2.2, 0], [-1.55, 0], ...arc(1.55).reverse(), [1.55, 0]], 0.7, 0.1); });
      b.block(M.ember, 2.9, 0.5, 0.2, 0, 0.1, 2.95);
      for (let k = 0; k < 5; k++) b.cyl(M.ember, 0.05, 0.3, 0.5 + vary(k) * 0.7, 5, -1.1 + k * 0.55, 0.5, 2.98);
      if (b.full) teeth(b, M.pale, 2.6, 0.8, 3.0, 3.4, 5, false);
      b.glow(FIRE, 6, 0, 1.4, 3.6, true);
    });
    chimney(b, -4.0, 4.6, -2.8, 0.85, 4.2);
    // hammer bay on the east side
    for (const z of [-1.4, 1.4]) { b.beam(M.paint, [2.7, 0.5, z], [3.2, 6.8, z * 0.7], 0.42); b.beam(M.paint, [5.1, 0.5, z], [4.6, 6.8, z * 0.7], 0.42); }
    b.block(M.iron, 2.2, 0.7, 2.8, 3.9, 6.5, 0);
    loft(b, M.iron, [[0.5, 1.0, 1.0, 0.2], [1.3, 0.8, 0.8, 0.2], [1.7, 1.0, 0.9, 0.2]], 3.9);
    b.block(M.ember, 0.9, 0.14, 0.5, 3.9, 1.7, 0);
    const wheel = part(b, 3.9, 7.9, 0, (p) => { cog(p, M.rust, 1.25, 10, 0.4); p.cyl(M.iron, 0.3, 0.3, 0.9, 8, 0, 0, -0.45, 0, HALF); });
    const ram = part(b, 3.9, 0, 0, (p) => { p.block(M.rust, 1.3, 1.3, 1.2, 0, 0, 0); p.cyl(M.dark, 0.2, 0.2, 3.4, 8, 0, 1.3, 0); });
    const pose = (t) => { const f = (t * 0.6) % 1; ram.position.y = 1.9 + (f < 0.75 ? f / 0.75 : Math.max(0, 1 - ((f - 0.75) / 0.12) ** 2)) * 1.6; wheel.rotation.z = t * 0.9; };
    pose(0);
    b.animate((dt, t) => pose(t));
    box(b, 1.2, 3.0, 0.5, 3.5, 0.3); if (b.full) { box(b, 0.9, 4.4, 0.5, 3.6, -0.2); b.at(4.6, 0.5, -3.3, 0, () => tireStack(b, 3)); }
    b.box(M.dark, 1.9, 1.7, 0.12, -1.7, 5.1, 2.32, 0, -0.05); mark(b, 1.5, -1.7, 5.1, 2.42);
    warBanner(b, -5.2, 0.5, 3.4, 7.6, 1.3, 2.6, 0.1);
  },

  // A breaker's yard: crushed hulls in stacks, a tower crane swinging its ball over them.
  siege(b) {
    footing(b, 14, 10, 0.5);
    // main shed across the back
    b.block(M.dark, 12.4, 5.9, 4.6, -0.2, 0.5, -2.3);
    b.at(-0.2, 0.5, -2.3, 0, () => {
      plateWall(b, 12.4, 6.0, 0, 2.25, 200, { straps: 2, wide: 2.2 });
      for (const [ry, w, d] of [[HALF, 4.6, 6.15], [-HALF, 4.6, 6.15], [PI, 12.4, 2.25]]) b.at(0, 0, 0, ry, () => plateWall(b, w, 6.0, 0, d, 210 + d * 3 + ry, { straps: 2, wide: 2.2 }));
      b.at(0, 6.1, 0, 0, () => corrugated(b, M.rust, 13.4, 5.6, 0.55, 0.12), 0.1, -0.03);
      b.block(M.dark, 4.6, 4.2, 0.2, -1.2, 0, 2.62);
      b.box(M.ember, 3.8, 0.18, 0.1, -1.2, 0.35, 2.75);
      b.block(M.paint, 5.4, 0.5, 0.5, -1.2, 4.2, 2.7);
      if (b.full) teeth(b, M.pale, 4.4, 0.9, 4.25, 2.95, 6, false);
      b.glow(FIRE, 5, -1.2, 1.8, 3.4, true);
    });
    // crushed hulls
    let k = 0;
    for (const [x, z, n] of [[-5.4, 1.9, 3], [-5.2, 3.9, 2], [5.6, 3.7, 3], [3.6, 3.9, 1]]) for (let j = 0; j < n; j++, k++) {
      const m = [M.paint, M.pale, M.iron, M.rust][k % 4];
      b.at(x + (vary(k) - 0.5) * 0.25, 0.5 + j * 1.25, z, (vary(k + 4) - 0.5) * 0.3, () => {
        loft(b, m, [[0, 1.0, 0.8, 0.12], [0.5, 1.08, 0.88, 0.2], [1.2, 0.96, 0.8, 0.1]]);
        if (b.full) { b.box(M.dark, 2.1, 0.1, 1.5, 0.05, 0.45, 0.06, 0.1, 0.1); b.box(M.dark, 1.9, 0.08, 1.6, 0, 0.85, 0, -0.08, -0.08); }
      });
    }
    // cog off some dead machine, leaning on the shed
    b.at(3.6, 2.6, 0.75, 0, () => { cog(b, M.rust, 2.0, 14, 0.45); b.cyl(M.iron, 0.6, 0.6, 0.7, 10, 0, 0, -0.35, 0, HALF); for (let q = 0; q < 3; q++) b.box(M.dark, 2.9, 0.3, 0.5, 0, 0, 0, 0, 0, q * PI / 3); }, -0.16);
    // crane: lattice mast, swinging jib with counterweight
    const mx = 2.6, mz = -2.4;
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.beam(M.paint, [mx + i * 0.55, 6.3, mz + j * 0.55], [mx + i * 0.4, 10.6, mz + j * 0.4], 0.17);
    for (let y = 6.8; y < 10.4; y += 0.95) { b.beam(M.iron, [mx - 0.5, y, mz + 0.5], [mx + 0.5, y + 0.85, mz + 0.5], 0.09); b.beam(M.iron, [mx + 0.5, y, mz - 0.5], [mx - 0.5, y + 0.85, mz - 0.5], 0.09); }
    const jib = part(b, mx, 10.7, mz, (p) => {
      p.block(M.iron, 1.4, 1.0, 1.4, 0, -0.1, 0); p.block(M.lamp, 0.9, 0.35, 0.05, 0, 0.3, 0.71);
      for (const s of [-1, 1]) p.beam(M.paint, [s * 0.4, 0.4, -1.4], [s * 0.12, 1.7, 5.2], 0.2);
      for (let q = 0; q < 5; q++) p.beam(M.iron, [-0.36 + q * 0.05, 0.75 + q * 0.2, 0.3 + q], [0.3 - q * 0.05, 0.85 + q * 0.2, 0.8 + q], 0.09);
      p.block(M.rust, 1.5, 1.1, 0.9, 0, -0.2, -1.7);
    });
    const ball = new Builder(); ball.beam(M.dark, [0, 0, 0], [0, -3.6, 0], 0.09); ball.geo(new THREE.IcosahedronGeometry(0.75, 1), M.iron, 0, -4.2, 0); ball.cyl(M.rust, 0.25, 0.4, 0.4, 8, 0, -3.6, 0);
    const swing = ball.build().group; swing.position.set(0, 1.7, 5.2); jib.add(swing);
    const pose = (t) => { jib.rotation.y = -0.45 + Math.sin(t * 0.35) * 0.4; swing.rotation.z = Math.sin(t * 1.3) * 0.18; };
    pose(0);
    b.animate((dt, t) => pose(t));
    chimney(b, -5.0, 6.0, -3.0, 0.55, 3.8);
    b.box(M.dark, 2.0, 1.8, 0.12, -1.4, 5.75, 0.5); mark(b, 1.6, -1.4, 5.75, 0.6);
    warBanner(b, -6.4, 0.5, 0.6, 10.5, 1.7, 3.6, 0.15);
  },

  // Two hull ribs lashed into an arch, a fire basket hung between their tips.
  beacon(b) {
    b.cyl(M.concrete, 1.6, 1.8, 0.45, 9);
    sandbags(b, 1.35, 0.9, 5.4, 0.45, 2);
    b.at(0, 0.3, 0, 0.35, () => b.at(0.25, 0, 0, 0, () => rib(b, M.rust, 1.1, -0.35, 9.6, 0.42, 0.75)));
    b.at(0, 0.3, 0, 0.35 + PI, () => b.at(0.25, 0, 0, 0, () => rib(b, M.iron, 1.15, 0.1, 8.4, 0.42, 0.75)));
    b.at(0, 0, 0, 0.35, () => {
      for (const y of [2.4, 4.6]) b.box(M.dark, 2.1, 0.28, 0.6, 0.05, y, 0, 0, 0, 0.12);
      b.box(M.pale, 1.7, 1.2, 0.12, 0, 3.5, 0.32, 0, 0, -0.06);
      mark(b, 1.15, 0, 3.5, 0.4);
      b.box(M.paint, 1.2, 0.5, 0.1, 0.1, 5.4, 0.3, 0, 0, 0.1);
      b.beam(M.dark, [-0.05, 9.5, 0], [0, 7.7, 0], 0.07);
    });
    b.cyl(M.iron, 0.62, 0.34, 0.6, 8, 0, 6.9, 0);
    b.cyl(M.ember, 0.52, 0.52, 0.06, 8, 0, 7.48, 0);
    for (let k = 0; k < 4; k++) b.cyl(M.ember, 0.02, 0.17, 0.5 + vary(k) * 0.5, 5, Math.cos(k * 1.7) * 0.2, 7.5, Math.sin(k * 1.7) * 0.2);
    b.glow(FIRE, 6, 0, 7.9, 0, true); b.glow('#ffcf6a', 2.5, 0, 7.7, 0, true);
    for (const [y, a] of [[8.6, 0.5], [7.7, 0.1]]) b.at(-0.5, y, 0, a, () => blade(b, M.canvas, [[0, 0], [-0.95, -0.12], [-0.85, -0.5], [-1.3, -0.95], [-0.5, -0.75], [0, -0.55]], 0.04, 0));
    b.beam(M.dark, [0.4, 7.6, 0], [1.6, 0.4, -0.8], 0.06);
  },

  // Tripod of girders in a sandbag ring.
  sentry(b, v) {
    b.cyl(M.concrete, 1.45, 1.55, 0.3, 9);
    sandbags(b, 1.28, 0.55, 5.75, 0.3, 3);
    for (let k = 0; k < 3; k++) { const a = k * 2.1 + 0.5; b.beam(M.rust, [Math.sin(a) * 0.95, 0.25, Math.cos(a) * 0.95], [Math.sin(a) * 0.2, 2.2, Math.cos(a) * 0.2], 0.26); }
    b.cyl(M.iron, 0.3, 0.42, 1.9, 8, 0, 0.3, 0);
    b.cyl(M.dark, 0.6, 0.45, 0.35, 8, 0, 2.05, 0);
    b.box(M.pale, 0.9, 0.8, 0.09, 0.1, 1.25, 0.72, 0, -0.25, 0.08);
    mark(b, 0.62, 0.1, 1.27, 0.79);
    v.head = b.object(gunHouse(2.72, 0.62, 1.75, 1, false));
  },

  // The Hellmouth: a drum bunker ringed with teeth, two furnace-fed bores.
  cannon(b, v) {
    b.cyl(M.concrete, 2.3, 2.5, 0.7, 10);
    b.cyl(M.iron, 1.5, 1.95, 2.3, 10, 0, 0.7, 0);
    b.cyl(M.rust, 1.75, 1.55, 0.5, 10, 0, 2.9, 0);
    for (let k = 0; k < 6; k++) b.at(0, 0, 0, k * PI / 3 + 0.25, () => rib(b, k % 2 ? M.rust : M.paint, 2.55, 1.75, 3.0 + vary(k) * 0.5, 0.36, 0.7));
    for (let k = 0; k < 3; k++) b.at(0, 0, 0, k * PI / 3 - PI / 3 + 0.02, () => { b.box(M.dark, 0.85, 0.75, 0.14, 0, 1.7, 1.72, 0, -0.17); b.box(M.ember, 0.6, 0.12, 0.08, 0, 1.45, 1.84, 0, -0.17); if (b.full) for (const x of [-0.2, 0.05, 0.27]) b.box(M.iron, 0.07, 0.75, 0.07, x, 1.7, 1.82, 0, -0.17); });
    b.glow(FIRE, 2.5, 0, 1.7, 2.3, true);
    if (b.full) { b.at(-1.9, 0.6, -1.3, 0.4, () => { b.cyl(M.paint, 0.3, 0.3, 0.9, 8); b.cyl(M.pale, 0.04, 0.3, 0.45, 8, 0, 0.9, 0); }); }
    v.head = b.object(gunHouse(4.05, 1.35, 3.1, 2, true));
  },

  // Plates, tin and girder behind a row of spikes.
  wall(b) {
    loft(b, M.concrete, [[0, 5, 0.8, 0.15], [0.45, 4.95, 0.75, 0.2], [0.6, 4.9, 0.6, 0.2]]);
    b.block(M.dark, 9.6, 3.6, 0.3, 0, 0.5, 0);
    plateWall(b, 9.9, 3.9, 0.45, 0.12, 301, { rough: 0.13, straps: 2, wide: 1.7 });
    b.at(0, 0, 0, PI, () => {
      plateWall(b, 9.9, 3.7, 0.45, 0.12, 340, { rough: 0.13, straps: 1, wide: 2.1 });
      for (const x of [-3.6, -0.2, 3.3]) b.beam(M.rust, [x, 0.4, 0.75], [x, 3.4, 0.3], 0.2);
    });
    for (let k = 0; k < 7; k++) { const x = -4.4 + k * 1.45 + vary(k) * 0.3; b.beam(k % 3 ? M.iron : M.paint, [x, 0.9 + vary(k + 2) * 0.3, 0.35], [x + 0.1, 2.0 + vary(k + 5) * 0.5, 1.25], 0.15); }
    for (let k = 0; k < 6; k++) b.at(-4.2 + k * 1.7, 4.2, 0.1, 0, () => blade(b, M.iron, [[-0.16, 0], [0.16, 0], [0.05 * (k % 3 - 1), 0.75 + vary(k) * 0.5]], 0.1, 0));
    b.box(M.dark, 1.8, 1.7, 0.1, 0.9, 2.9, 0.52, 0, 0, 0.04); mark(b, 1.4, 0.9, 2.9, 0.58);
    if (b.full) for (const x of [-4.1, 2.9]) b.at(x, 0.5, 0.62, 0, () => { b.cyl(M.tire, 0.42, 0.42, 0.26, 10, 0, 0.4, 0, 0, HALF); b.cyl(M.dark, 0.2, 0.2, 0.28, 8, 0, 0.4, 0, 0, HALF); });
  },

  // A home-made coil: stacked insulators, a cage of bent bar and a ball of green static inside it.
  pylon(b) {
    b.cyl(M.concrete, 1.1, 1.25, 0.45, 8);
    b.cyl(M.iron, 0.26, 0.5, 4.6, 8, 0, 0.4, 0);
    for (let k = 0; k < 6; k++) { const r = 0.74 - k * 0.06; b.cyl(k % 2 ? M.pale : M.rust, r * 0.72, r, 0.22, 10, 0, 2.1 + k * 0.42, 0); }
    for (let k = 0; k < 4; k++) { const a = k * HALF + 0.4; b.beam(M.rust, [Math.sin(a) * 1.1, 0.35, Math.cos(a) * 1.1], [Math.sin(a) * 0.35, 2.1, Math.cos(a) * 0.35], 0.16); }
    for (let k = 0; k < 5; k++) b.at(0, 0, 0, k * 2 * PI / 5, () => blade(b, k === 2 ? M.paint : M.iron, [[0.25, 4.6], [0.95, 5.3], [1.1, 6.3], [0.8, 7.3 + vary(k) * 0.5], [0.72, 7.1], [0.95, 6.3], [0.8, 5.45], [0.2, 4.85]], 0.12, 0));
    b.box(M.pale, 0.8, 0.8, 0.08, 0, 1.4, 0.66, 0, -0.2, 0.06); mark(b, 0.62, 0, 1.4, 0.73);
    b.beam(M.dark, [0.3, 4.4, 0], [1.15, 0.3, 0.5], 0.08);
    const orb = b.object(new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), M_ORB));
    orb.position.y = 6.1;
    b.animate((dt, t) => { orb.position.y = 6.1 + Math.sin(t * 2.3) * 0.1; orb.rotation.y -= dt * 1.4; orb.rotation.x += dt * 0.7; });
    b.glow('#b7ff7a', 4, 0, 6.1, 0, true);
  },

  // An ore skip off its rails, heaped full, with the winch that dragged it here.
  depot(b) {
    footing(b, 5.2, 4.4, 0.4);
    b.at(-0.35, 0, 0, 0, () => {
      loft(b, M.rust, [[0.85, 1.45, 1.2, 0.15], [2.75, 2.0, 1.75, 0.2]]);
      loft(b, M.iron, [[2.65, 2.1, 1.85, 0.2], [2.95, 2.1, 1.85, 0.2]]);
      b.block(M.dark, 3.7, 0.05, 3.2, 0, 2.94, 0);
      b.at(0, 0, 0, 0, () => oreHeap(b, 2.6, 2.2, 2.9, 9));
      for (const x of [-1.1, 0, 1.1]) for (const s of [-1, 1]) b.beam(x ? M.iron : M.paint, [x * 1.0, 0.8, s * 1.22], [x * 1.35, 2.75, s * 1.82], 0.16);
      for (const s of [-1, 1]) for (const x of [-0.95, 0.95]) { b.cyl(M.iron, 0.46, 0.46, 0.18, 10, x, 0.85, s * 1.25 - 0.09, 0, HALF); b.cyl(M.rust, 0.18, 0.18, 0.26, 8, x, 0.85, s * 1.25 - 0.13, 0, HALF); }
      b.box(M.dark, 1.15, 1.1, 0.08, 0.02, 1.95, 1.62, 0, 0.28); mark(b, 0.9, 0.02, 1.85, 1.78);
    });
    b.block(M.iron, 0.9, 1.0, 1.5, 2.0, 0.4, -1.0);
    b.cyl(M.dark, 0.42, 0.42, 0.9, 10, 2.0, 1.55, -1.45, 0, HALF);
    for (const z of [-1.55, -0.5]) b.cyl(M.paint, 0.58, 0.58, 0.1, 10, 2.0, 1.55, z, 0, HALF);
    box(b, 0.9, 2.0, 0.4, 0.9, 0.25);
    b.beam(M.iron, [2.35, 0.4, 1.75], [2.25, 4.4, 1.65], 0.12); lamp(b, 2.25, 4.0, 1.6);
    b.glow(FLUX, 2.5, -0.35, 3.6, 0);
  },

  // A drop pod that came down hard and never left: chained shut, its hatch the team's stash.
  vault(b) {
    footing(b, 5.4, 5.4, 0.4);
    b.at(0, 0.3, 0, 0, () => {
      b.cyl(M.dark, 2.15, 2.5, 0.5, 8, 0, 0, 0, PI / 8);
      b.cyl(M.pale, 2.0, 2.35, 1.5, 8, 0, 0.45, 0, PI / 8);
      b.cyl(M.paint, 1.92, 2.02, 0.5, 8, 0, 1.95, 0, PI / 8);
      b.cyl(M.iron, 1.2, 1.9, 1.5, 8, 0, 2.45, 0, PI / 8);
      b.cyl(M.rust, 0.7, 1.15, 0.5, 8, 0, 3.95, 0, PI / 8);
      b.cyl(M.dark, 0.4, 0.4, 0.35, 8, 0, 4.4, 0);
      for (let k = 0; k < 4; k++) b.at(0, 0, 0, k * HALF + PI / 4, () => blade(b, k === 1 ? M.rust : M.iron, [[3.0, 0], [2.9, 0.7], [2.0, 2.7], [1.5, 3.3], [1.5, 2.4], [1.9, 0]], 0.34, 0.05));
      // hatch with a wheel, warm light round its edge
      b.box(M.lamp, 1.55, 1.75, 0.1, 0, 1.25, 2.02, 0, -0.2);
      b.box(M.iron, 1.4, 1.6, 0.2, 0, 1.25, 2.08, 0, -0.2);
      b.at(0, 1.3, 2.2, 0, () => { b.geo(new THREE.TorusGeometry(0.36, 0.06, 5, 12), M.paint); for (const a of [0, HALF]) b.box(M.paint, 0.7, 0.07, 0.07, 0, 0, 0, 0, 0, a); }, -0.2);
      // chains
      for (const [y, r, t] of [[2.2, 2.12, 0.12], [1.1, 2.35, -0.1]]) b.at(0, y, 0, 0, () => { const n = b.full ? 20 : 8; for (let k = 0; k < n; k++) { const a = k / n * 2 * PI, c = (k + 1) / n * 2 * PI; if (Math.cos(a) > 0.9 && Math.cos(c) > 0.9 && y < 2) continue; b.beam(M.dark, [Math.sin(a) * r, 0, Math.cos(a) * r], [Math.sin(c) * r, k % 2 ? 0.05 : -0.05, Math.cos(c) * r], 0.14); } }, 0, t);
      // its parachute, dragged over one shoulder
      b.at(-0.5, 3.15, -0.7, 0.4, () => blade(b, M.canvas, [[-1.9, -1.7], [-1.75, -0.6], [-1.2, 0.5], [-0.3, 1.1], [0.7, 1.0], [0.6, 0.8], [-0.2, 0.75], [-1.0, 0.2], [-1.45, -0.7], [-1.6, -1.6]], 2.2, 0.04));
    }, 0.03, -0.04);
    b.box(M.dark, 1.0, 0.9, 0.08, 1.5, 2.1, 1.75, 0.75, -0.2); mark(b, 0.75, 1.55, 2.12, 1.83, 0.75);
    box(b, 0.9, 2.1, 0.4, 0.5, 0.2); if (b.full) box(b, 0.7, -2.1, 0.4, 1.0, 0.5);
    b.beam(M.iron, [-0.1, 4.8, 0], [-0.25, 6.2, 0], 0.07); b.box(M.accent, 0.5, 0.3, 0.04, 0.02, 6.0, 0);
    b.glow(WARM, 2.5, 0, 1.6, 2.8, true);
  },
};
