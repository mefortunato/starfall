// What Stronghold II and III add to the look of the two strongholds (DESIGN §17.19 D), so a team's tier can be read from across the
// field. Each tier adds to the one below. Only slender parts, above or on top of the solids of STRUCTURES.stronghold, which do not change.

import * as THREE from 'three';
import { Builder } from './cities/kit.js';
import { M as A } from './aurex-parts.js';
import { M as U, warBanner } from './unbound-parts.js';
import { loft, blade, hoop, vary } from './build-shapes.js';

const PI = Math.PI;
const CORNERS = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
const CYAN = '#7fefff', FIRE = '#ff7a2a';

const AUREX = [
  // II: each bastion carries a lit crystal in a gold ring, and a second ring runs through the blades.
  (b) => {
    for (const [sx, sz] of CORNERS) b.at(sx * 8.65, 0, sz * 8.65, 0, () => {
      loft(b, A.white, [[18.4, 0.45, 0.45, 0.14], [22.4, 0.2, 0.2, 0.06]]);
      b.geo(new THREE.OctahedronGeometry(1).scale(1.5, 3.2, 1.5), A.core, 0, 25.6, 0);
      hoop(b, A.gold, 2.1, 2.7, 0.45, 25.3, 16);
      b.glow(CYAN, 9, 0, 25.6, 0);
    });
    hoop(b, A.gold, 8.0, 9.0, 0.8, 22.4, b.full ? 48 : 24);
    hoop(b, A.goldGlow, 9.0, 9.1, 0.3, 22.65, b.full ? 48 : 24);
  },
  // III: four outer blades rise from the deck, and a wide halo hangs over the crown.
  (b) => {
    const wing = [[9.0, 12], [10.6, 20], [11.0, 27], [10.2, 34], [8.0, 40], [9.0, 33], [9.4, 27], [9.0, 20], [7.8, 12]];
    for (let k = 0; k < 4; k++) b.at(0, 0, 0, k * PI / 2, () => {
      blade(b, A.white, wing, 0.8, 0.16);
      b.beam(A.cyan, [10.65, 20, 0], [11.05, 27, 0], 0.22);
      b.beam(A.cyan, [11.05, 27, 0], [10.25, 34, 0], 0.22);
      b.glow(CYAN, 4, 8.0, 40.3, 0);
    });
    hoop(b, A.gold, 7.4, 8.4, 0.5, 43.5, b.full ? 48 : 24);
    hoop(b, A.goldGlow, 8.4, 8.5, 0.2, 43.65, b.full ? 48 : 24);
    b.glow(CYAN, 14, 0, 44, 0);
  },
];

const UNBOUND = [
  // II: a burning stack on each corner tower, and two more war banners.
  (b) => {
    for (const [x, z, h] of [[-8.5, 8.5, 13.2], [8.5, 8.5, 17.9], [8.5, -8.5, 12.6], [-8.5, -8.5, 14.2]]) {
      b.cyl(U.iron, 0.9, 1.3, 10, 8, x, h, z);
      for (const y of [3, 6.5]) b.cyl(U.pale, 1.35, 1.35, 0.4, 8, x, h + y, z);
      b.cyl(U.rust, 1.9, 1.0, 1.8, 8, x, h + 9.6, z);
      b.cyl(U.ember, 1.6, 1.6, 0.15, 8, x, h + 11.4, z);
      for (let k = 0; k < 4; k++) b.at(x, h + 11.2, z, k * PI / 2, () => blade(b, U.pale, [[1.4, 0], [2.0, 0], [2.6, 3.0]], 0.3, 0));
      b.glow(FIRE, 11, x, h + 13, z, true); b.glow('#ffcf6a', 5, x, h + 12.2, z, true);
    }
    warBanner(b, -9.8, 11.5, 3.5, 13, 3.6, 8.0); warBanner(b, 9.8, 11.5, -3.5, 13, 3.6, 8.0);
  },
  // III: four great horns of hull rib close over the furnace, holding a toothed crown.
  (b) => {
    const horn = [[8.6, 11.8], [11.4, 20], [11.6, 28], [9.4, 35], [4.6, 39.5], [7.6, 33.6], [9.2, 27.5], [8.8, 20], [6.4, 11.8]];
    for (let k = 0; k < 4; k++) b.at(0, 0, 0, k * PI / 2 + PI / 4, () => {
      blade(b, k % 2 ? U.rust : U.iron, horn, 1.3, 0.2);
      for (const [r, y] of [[11.4, 20], [11.6, 28], [9.4, 35]]) blade(b, U.pale, [[r, y - 0.8], [r + 2.2, y + 0.9], [r - 0.1, y + 0.8]], 0.5, 0);
      b.beam(U.dark, [4.6, 39.5, 0], [0, 37, 0], 0.3);
    });
    hoop(b, U.iron, 3.6, 4.6, 1.1, 36.4, 24);
    for (let k = 0; k < 8; k++) b.at(0, 37.4, 0, k * PI / 4, () => blade(b, U.pale, [[3.7, 0], [4.5, 0], [5.2 + vary(k), 2.4]], 0.4, 0));
    b.cyl(U.ember, 3.0, 3.0, 0.15, 10, 0, 37.0, 0);
    b.glow(FIRE, 15, 0, 39, 0, true); b.glow('#ffcf6a', 7, 0, 38, 0, true);
  },
];

/** The extra parts of a stronghold at `tier` (2 or 3) as a built model { group, update, dispose }, or null at tier 1. faction: 'aurex' | 'unbound'. */
export function tierDressing(faction, tier, full = true) {
  const steps = (faction === 'aurex' ? AUREX : UNBOUND).slice(0, Math.max(0, tier - 1));
  if (!steps.length) return null;
  const b = new Builder();
  b.full = full;
  for (const draw of steps) draw(b);
  return b.build();
}
