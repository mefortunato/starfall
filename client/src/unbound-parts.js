// What every Unbound building is made of: salvage metals, overlapping plate walls, hull ribs off the wreck, chimneys, sandbags, banners.
// Iron carries the mass, rust and one faded orange paint break it up, sun-bleached canvas lightens it, ember glows only where
// something burns. Nothing is straight, nothing is symmetric; `vary(k)` makes the crookedness repeatable.

import * as THREE from 'three';
import { M as UM, drawUnboundMark } from './cities/unbound.js';
import { mat, glowMat, canvasTexture } from './cities/kit.js';
import { applyTrim } from './structure-trim.js';
import { loft, blade, vary } from './build-shapes.js';

const PI = Math.PI;
const salvage = (color, rough, metal) => applyTrim(mat(color, { roughness: rough, metalness: metal }), 'unboundSalvage');
export const M = {
  iron: salvage('#69635c', 0.62, 0.45),
  rust: salvage('#7d5340', 0.82, 0.25),
  paint: salvage('#b8642c', 0.7, 0.12),       // old hazard paint
  pale: salvage('#b3aca0', 0.7, 0.15),        // plates cut from Aurex wrecks
  dark: mat('#26211e', { roughness: 0.85, metalness: 0.2 }),
  concrete: UM.concrete,
  sand: mat('#a58a62', { roughness: 1 }),
  canvas: mat('#b79f74', { roughness: 1, side: THREE.DoubleSide }),
  tire: UM.tire, ember: UM.ember, lamp: UM.lamp, accent: UM.paint,
  green: glowMat('#59d96e', 0.9),
};
const ALLOYS = [M.iron, M.rust, M.iron, M.pale, M.rust, M.paint];

let markMat = null;
/** The sprayed mark (cell 0) or three chevrons (cell 1) on a quad facing +Z; left out on Low. */
export function mark(b, w, x, y, z, ry = 0, cell = 0) {
  if (!b.full) return;
  if (!markMat) {
    const col = '#ff6a3d';
    const map = canvasTexture(512, 256, (ctx) => {
      ctx.clearRect(0, 0, 512, 256);
      drawUnboundMark(ctx, 128, 128, 236, col);
      ctx.fillStyle = col;
      for (let k = 0; k < 3; k++) {
        const x0 = 284 + k * 72, y0 = 52;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + 44, y0 + 76); ctx.lineTo(x0, y0 + 152); ctx.lineTo(x0 + 28, y0 + 152); ctx.lineTo(x0 + 72, y0 + 76); ctx.lineTo(x0 + 28, y0); ctx.closePath(); ctx.fill();
      }
    });
    markMat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
  const g = new THREE.PlaneGeometry(w, w), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.5 + cell * 0.5);
  b.geo(g, markMat, x, y, z, ry);
}

/** Poured footing with a rough, uneven edge. */
export function footing(b, w, d, h = 0.5) {
  loft(b, M.concrete, [[0, w / 2, d / 2, 0.5], [h * 0.75, w / 2 - 0.05, d / 2 - 0.05, 0.6], [h, w / 2 - 0.25, d / 2 - 0.25, 0.6]]);
}

/** Wall of overlapping salvaged plates, w wide along x and about h high from y, its back at z. Straps hold it together. */
export function plateWall(b, w, h, y, z, seed, { rough = 0.16, straps = 2, wide = 1.9 } = {}) {
  let x = -w / 2;
  for (let k = 0; x < w / 2 - 0.05; k++) {
    let pw = wide * (0.7 + vary(seed + k) * 0.7);
    if (w / 2 - x - pw < 0.6) pw = w / 2 - x;
    const ph = h * (1 + (vary(seed + k + 40) - 0.6) * rough * 2), m = ALLOYS[Math.floor(vary(seed + k + 80) * ALLOYS.length)];
    b.box(m, pw + 0.12, ph, 0.14, x + pw / 2, y + ph / 2, z + 0.07 + (k % 3) * 0.07, 0, 0, (vary(seed + k + 120) - 0.5) * 0.05);
    if (b.full && vary(seed + k + 7) > 0.6) b.box(ALLOYS[(k + 3) % 6], pw * 0.7, h * 0.24, 0.1, x + pw / 2, y + h * (0.25 + vary(seed + k + 9) * 0.45), z + 0.3, 0, 0, (vary(seed + k + 11) - 0.5) * 0.25);
    x += pw;
  }
  for (let i = 0; i < straps; i++) b.box(M.iron, w + 0.1, 0.2, 0.14, 0, y + h * (i + 0.7) / (straps + 0.4), z + 0.36, 0, 0, (vary(seed + i + 60) - 0.5) * 0.03);
}

/** Curved hull rib off the wreck, standing along +x: foot at radius r0, top bending in to r1 at height h. */
export function rib(b, m, r0, r1, h, t = 0.45, deep = 0.7) {
  const out = [], inn = [];
  for (let k = 0; k <= 6; k++) {
    const f = k / 6, r = r0 + (r1 - r0) * f ** 2.6, w = deep * (1 - f * 0.75);
    out.push([r, h * f]); inn.push([r - w, h * f * 0.985]);
  }
  blade(b, m, [...out, ...inn.reverse()], t, Math.min(0.06, t / 5));
}

/** Smokestack with bands and a ragged cowl; embers in its mouth when `lit`. */
export function chimney(b, x, y, z, r, h, lit = true) {
  b.cyl(M.iron, r * 0.85, r, h, 8, x, y, z);
  b.cyl(M.rust, r * 1.2, r * 0.95, r * 0.9, 8, x, y + h - r * 0.4, z);
  for (const f of [0.3, 0.65]) b.cyl(M.rust, r * 1.08, r * 1.08, 0.16, 8, x, y + h * f, z);
  if (lit) { b.cyl(M.ember, r * 0.95, r * 0.95, 0.05, 8, x, y + h + r * 0.46, z); b.glow('#ff7a2a', r * 6, x, y + h + r, z, true); } else b.cyl(M.dark, r * 0.95, r * 0.95, 0.05, 8, x, y + h + r * 0.46, z);
}

/** Row of sandbags along an arc of radius r, from angle a0 to a1, `rows` high. */
export function sandbags(b, r, a0, a1, y, rows = 2) {
  const n = Math.max(2, Math.round(Math.abs(a1 - a0) * r / 0.72));
  for (let j = 0; j < rows; j++) for (let k = 0; k < n; k++) {
    const a = a0 + (k + 0.5 + (j % 2) * 0.4) / n * (a1 - a0);
    b.at(Math.sin(a) * r, y + j * 0.24, Math.cos(a) * r, a + (vary(k + j * 9) - 0.5) * 0.2, () => loft(b, M.sand, [[0, 0.36, 0.2, 0.12], [0.13, 0.41, 0.25, 0.14], [0.27, 0.34, 0.18, 0.12]]));
  }
}

/** Ragged war banner on a crooked pole; the cloth faces +Z before the turn. */
export function warBanner(b, x, y, z, h, w, len, ry = 0) {
  b.at(x, y, z, ry, () => {
    b.beam(M.iron, [0, 0, 0], [0.1, h, 0], 0.13);
    b.beam(M.iron, [-w / 2 - 0.15, h - 0.3, 0.05], [w / 2 + 0.25, h - 0.15, 0.05], 0.09);
    const top = h - 0.25;
    blade(b, M.dark, [[-w / 2, top], [w / 2, top + 0.06], [w * 0.48, top - len * 0.8], [w * 0.2, top - len], [0.02, top - len * 0.84], [-w * 0.22, top - len * 0.97], [-w * 0.5, top - len * 0.78]], 0.05, 0);
    b.box(M.accent, w * 0.98, 0.16, 0.08, 0, top - 0.22, 0);
    mark(b, w * 0.8, 0, top - len * 0.45, 0.04);
    b.beam(M.iron, [0.1, h, 0], [0.12, h + 0.5, 0], 0.07);
  });
}

/** Row of welded teeth along x, `up` or hanging, h long. */
export function teeth(b, m, w, h, y, z, n, up = true) {
  for (let k = 0; k < n; k++) {
    const x = -w / 2 + (k + 0.5) * w / n, q = h * (0.8 + vary(k + n) * 0.35), s = up ? 1 : -1, d = w / n * 0.44;
    b.at(x, y, z, 0, () => blade(b, m, [[-d, 0], [d, 0], [d * 0.25 * (vary(k) - 0.5), s * q]], 0.16, 0));
  }
}

/** Tilted lamp on a bracket. */
export function lamp(b, x, y, z, ry = 0) {
  b.at(x, y, z, ry, () => {
    b.beam(M.iron, [0, 0.2, -0.1], [0, 0.3, 0.45], 0.07);
    b.cyl(M.iron, 0.08, 0.26, 0.22, 6, 0, 0.04, 0.45);
    b.cyl(M.lamp, 0.17, 0.17, 0.05, 6, 0, 0.0, 0.45);
    b.glow('#ffb060', 1.8, 0, -0.05, 0.5, true);
  });
}

/** Plank crate with iron corners, s metres a side. */
export function box(b, s, x, y, z, ry = 0) {
  b.at(x, y, z, ry, () => {
    b.block(UM.wood, s, s, s);
    for (const f of [0.06, 0.82]) b.block(M.iron, s * 1.04, s * 0.12, s * 1.04, 0, s * f, 0);
    if (b.full) b.box(M.iron, s * 1.05, s * 0.1, s * 1.05, 0, s * 0.5, 0);
  });
}

/** Dented drum; k picks its paint. */
export function drum(b, x, y, z, k = 0) {
  b.at(x, y, z, k, () => {
    b.cyl([M.paint, M.iron, M.pale][k % 3], 0.42, 0.42, 1.2, 10);
    for (const f of [0.02, 0.4, 0.8, 1.14]) b.cyl(M.iron, 0.45, 0.45, 0.07, 10, 0, f, 0);
  }, 0, (vary(k) - 0.5) * 0.06);
}
