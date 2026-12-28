// What every Aurex building is made of: its materials and the parts that repeat (mark, vents, plinth, cornice, lit slit, door).
// Pale stone carries the mass, slate the plinths and recesses, gold only edges and the mark, cyan only thin lines in a dark groove.

import * as THREE from 'three';
import { M as AM } from './cities/aurex.js';
import { mat, glowMat } from './cities/kit.js';
import { applyTrim } from './structure-trim.js';
import { loft } from './build-shapes.js';

export const M = {
  ...AM,
  slate: applyTrim(mat('#39414e', { roughness: 0.55, metalness: 0.25 }), 'aurexSlate'),
  gold: mat('#e2ab45', { metalness: 0.6, roughness: 0.34, emissive: '#3d2705' }), // a little light of its own: pure metal goes olive in the shade
  core: glowMat('#4fd4ff', 1.7),
};

/** The Aurex mark in relief (ring, chevron, crossbar), radius r, centred at (0, y) on a wall at z. */
export function emblem(b, mat, r, y, z) {
  b.geo(new THREE.TorusGeometry(r, r * 0.09, 4, 24), mat, 0, y, z);
  const w = r * 0.2;
  for (const s of [-1, 1]) b.beam(mat, [s * r * 0.55, y - r * 0.52, z], [-s * r * 0.05, y + r * 0.6, z], w);
  b.beam(mat, [-r * 0.36, y - r * 0.12, z], [r * 0.36, y - r * 0.12, z], w * 0.7);
}

/** Louvred vent, w wide and h high, standing on y against a wall at z. */
export function vent(b, x, y, z, w, h = 1.1) {
  b.block(M.slate, w, h, 0.12, x, y, z);
  const n = Math.max(2, Math.round(h / 0.27));
  for (let k = 0; k < n; k++) b.box(M.panel, w - 0.2, 0.08, 0.2, x, y + (k + 0.7) * h / n, z + 0.05, 0, 0.6);
}

/** Slate footing with a splayed top edge. */
export function plinth(b, w, d, h = 0.6, c = 0.4) {
  loft(b, M.slate, [[0, w / 2, d / 2, c], [h * 0.7, w / 2, d / 2, c], [h, w / 2 - 0.15, d / 2 - 0.15, c]]);
}

/** Cornice from y up: flares over the wall, one gold line, slate deck. Returns the deck height. */
export function cornice(b, w, d, y, c = 0.4, x = 0, z = 0) {
  const W = w / 2, D = d / 2;
  loft(b, M.white, [[y, W - 0.35, D - 0.35, c], [y + 0.3, W, D, c], [y + 0.62, W, D, c]], x, z);
  loft(b, M.gold, [[y + 0.62, W - 0.06, D - 0.06, c], [y + 0.72, W - 0.06, D - 0.06, c]], x, z);
  loft(b, M.white, [[y + 0.72, W, D, c], [y + 0.95, W, D, c], [y + 1.05, W - 0.12, D - 0.12, c]], x, z);
  b.block(M.slate, w - 0.8, 0.04, d - 0.8, x, y + 1.05, z);
  return y + 1.07;
}

/** Thin cyan line in a slate groove, `h` high from y, on a wall at z that leans back by `lean` radians. */
export function slit(b, x, y, z, h, lean = 0, w = 0.36) {
  b.box(M.slate, w, h + 0.3, 0.12, x, y + h / 2, z, 0, -lean);
  b.box(M.cyan, 0.09, h, 0.1, x, y + h / 2, z + 0.04, 0, -lean);
}

/** Double door in a stone frame that stands `deep` proud of the wall at z: ribbed slate leaves, gold meeting edges, a lit outline. */
export function door(b, w, h, z, deep = 0.5, jamb = 0.5) {
  for (const s of [-1, 1]) {
    loft(b, M.white, [[0, jamb * 0.62, deep * 1.1, 0.1], [h * 0.2, jamb * 0.62, deep * 1.1, 0.1], [h * 0.25, jamb / 2, deep, 0.1], [h, jamb * 0.45, deep * 0.9, 0.1]], s * (w / 2 + jamb / 2), z);
    b.box(M.cyan, 0.06, h - 0.1, 0.06, s * (w / 2 - 0.02), h / 2, z + deep * 0.6);
    b.block(M.slate, w / 2, h, 0.2, s * w / 4, 0, z + 0.05);
    const n = Math.max(2, Math.round(h / 0.95));
    if (b.full) for (let k = 0; k < n; k++) b.beam(M.panel, [s * (w / 2 - 0.12), (k + 0.25) * h / n, z + 0.16], [s * 0.2, (k + 0.25) * h / n + w * 0.09, z + 0.16], 0.13);
    b.block(M.gold, 0.08, h, 0.08, s * 0.1, 0, z + 0.17);
  }
  loft(b, M.white, [[h, w / 2 + jamb * 0.9, deep * 0.9, 0.1], [h + 0.15, w / 2 + jamb * 1.1, deep * 1.15, 0.1], [h + 0.55, w / 2 + jamb * 1.1, deep * 1.15, 0.1], [h + 0.7, w / 2 + jamb * 0.8, deep * 0.8, 0.1]], 0, z);
  b.box(M.cyan, w, 0.06, 0.06, 0, h - 0.04, z + deep * 0.6);
}

/** Tapering finial with a gold tip: `h` high, half width r, standing on y. */
export function finial(b, x, y, z, r, h) {
  loft(b, M.gold, [[y, r * 1.25, r * 1.25, r * 0.4], [y + 0.12, r * 1.25, r * 1.25, r * 0.4]], x, z);
  loft(b, M.white, [[y + 0.12, r, r, r * 0.35], [y + h * 0.76, r * 0.3, r * 0.3, r * 0.1]], x, z);
  loft(b, M.gold, [[y + h * 0.76, r * 0.3, r * 0.3, r * 0.1], [y + h, 0.02, 0.02, 0.005]], x, z);
}
