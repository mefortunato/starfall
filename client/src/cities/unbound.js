// Cinderhold: free town of the Unbound, built in and around a crashed Aurex ore hauler.
// Visual language: rust, mismatched salvage, shipping containers, tarps, fire-light and
// string lights, crooked and hand-made. Every asset faces +Z and stands on y = 0.

import * as THREE from 'three';
import { mulberry32 } from '../../../shared/terrain.js';
import { Builder, mat, glowMat, canvasTexture, catenary } from './kit.js';
import { applyTrim } from '../structure-trim.js';
import { PROPKIT } from '../propkit-data.js';
import { pickName } from '../propkit-logic.js';
import { hash2 } from '../../../shared/terrain.js';

const DS = { side: THREE.DoubleSide };
export const M = {
  rust: mat('#6f3f2a', { roughness: 0.8, metalness: 0.35 }),
  rust2: mat('#8a5536', { roughness: 0.8, metalness: 0.35 }),
  scrap: mat('#5e5b57', { metalness: 0.7, roughness: 0.55 }),
  hull: mat('#6f6c68', { metalness: 0.6, roughness: 0.55 }),
  scorch: mat('#2e2826', { roughness: 1 }),
  dark: mat('#241f1c', { roughness: 0.9 }),
  wood: mat('#6b4a2e', { roughness: 1 }),
  concrete: mat('#7d7468', { roughness: 1 }),
  tire: mat('#1a1817', { roughness: 1 }),
  sand: mat('#8a6a48', { roughness: 1 }),
  tarp: mat('#b9a37a', { roughness: 1, ...DS }),
  tarpRed: mat('#8e2f28', { roughness: 1, ...DS }),
  tarpTeal: mat('#2f6466', { roughness: 1, ...DS }),
  aurexWhite: mat('#b9bcc0', { roughness: 0.7 }),    // stripped corporate panels, reused
  dish: mat('#c4c2bc', { roughness: 0.6, ...DS }),
  boxes: ['#a8432c', '#2f5d62', '#c9922e', '#5b6b3a', '#6e3b5c', '#3b4f7a', '#8a8f94']
    .map((c) => mat(c, { roughness: 0.8, metalness: 0.15 })),
  fire: glowMat('#ff8a2a', 2.6),
  ember: glowMat('#ff4a1a', 3),
  lamp: glowMat('#ffb560', 1.8),
  paint: glowMat('#ff6a3d', 0.5),
  screen: glowMat('#7dff9a', 1.2),
};
// Procedural trim and wear (V.2e-a): patched panels, rust streaks, base dirt and worn edges on the hull materials.
applyTrim([M.rust, M.rust2, M.scrap, M.hull, M.aurexWhite, ...M.boxes], 'unboundPlate');
applyTrim([M.concrete, M.sand], 'unboundGround');
applyTrim(M.wood, 'unboundWood');
const WARM = '#ffb060', FIRE = '#ff7a2a', LIGHTS = ['#ffcf6a', '#ff7a3a', '#9ff0ff', '#ff9adf', '#b7ff7a'];

/** Shared animation for fire materials (one per builder). */
function useFire(b) {
  if (b._fire) return;
  b._fire = true;
  b.animate((dt, t) => {
    M.fire.emissiveIntensity = 2.3 + Math.sin(t * 13) * 0.3 + Math.sin(t * 29) * 0.2;
    M.ember.emissiveIntensity = 2.6 + Math.sin(t * 9 + 1) * 0.5;
  });
}

// ------------------------------------------------------------------ emblem & paint

/** The Unbound mark: a broken chain link over a rising star, sprayed on. */
export function drawUnboundMark(ctx, cx, cy, s, color = '#ff6a3d') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  // Star.
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? s * 0.13 : s * 0.3;
    const a = -Math.PI / 2 + i * Math.PI / 5;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r - s * 0.12);
  }
  ctx.closePath();
  ctx.fill();
  // Broken chain: two links pulling apart.
  ctx.lineWidth = s * 0.07;
  for (const sx of [-1, 1]) {
    ctx.save();
    ctx.translate(sx * s * 0.25, s * 0.28);
    ctx.rotate(sx * 0.35);
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.16, s * 0.09, 0, sx > 0 ? Math.PI * 0.15 : Math.PI * 1.15, sx > 0 ? Math.PI * 1.85 : Math.PI * 2.85);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function clothTexture(text, { bg = '#5e1a16', fg = '#ff6a3d' } = {}) {
  return canvasTexture(256, 512, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    // Worn stripes and stains.
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.15})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 6 + Math.random() * 40, 2 + Math.random() * 30);
    }
    ctx.fillStyle = '#1b0f0c';
    ctx.fillRect(0, 0, w, 18);
    ctx.fillRect(0, h - 26, w, 26);
    drawUnboundMark(ctx, w / 2, h * 0.38, w * 0.8, fg);
    ctx.fillStyle = '#f3d9b0';
    ctx.font = 'bold 40px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, w / 2, h * 0.8, w - 20);
  });
}

function sprayTexture(text, color = '#ff6a3d') {
  return canvasTexture(512, 192, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.font = 'bold 92px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-0.06);
    ctx.fillText(text, 0, 0, w - 30);
    ctx.restore();
    // Drips.
    ctx.shadowBlur = 0;
    for (let i = 0; i < 14; i++) {
      const x = 40 + Math.random() * (w - 80);
      ctx.fillRect(x, h * 0.62, 3, 10 + Math.random() * 40);
    }
  });
}

/** Painted slogan decal, size w×h, on a surface facing +Z. */
export function mural(b, text, w = 8, color = '#ff6a3d') {
  const m = new THREE.MeshStandardMaterial({ map: sprayTexture(text, color), transparent: true, roughness: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 192 / 512), m);
  b.object(plane);
}

// ------------------------------------------------------------------ small props

// Q.10: the model of a repeated prop is a seeded pick from its position (same city, same props), and each keeps the
// collision box the procedural one declared.
const kitPick = (list, x, y, z, salt) => pickName(list, hash2(Math.round(x * 10) + Math.imul(Math.round(z * 10), 7919), Math.round(y * 10), salt));
export function crate(b, s = 1, x = 0, y = 0, z = 0, ry = 0) {
  b.solid(s, s, s, x, y, z, ry);
  if (b.kitProp(kitPick(PROPKIT.cityCrate, x, y, z, 0xc1), s, x, y, z, ry)) return;
  b.box(M.wood, s, s, s, x, y + s / 2, z, ry);
  b.box(M.dark, s * 1.02, s * 0.12, s * 1.02, x, y + s * 0.8, z, ry);
}
export function barrel(b, x = 0, y = 0, z = 0, color = 0) {
  b.solidCyl(0.47, 1.3, x, y, z);
  if (b.kitProp(kitPick(PROPKIT.cityBarrel.list, x, y, z, 0xba), PROPKIT.cityBarrel.size, x, y, z, hash2(Math.round(x * 10), Math.round(z * 10), 0xbb) * 6.28)) return;
  b.cyl(M.boxes[color % M.boxes.length], 0.45, 0.45, 1.3, 8, x, y, z);
  b.cyl(M.dark, 0.47, 0.47, 0.1, 8, x, y + 0.9, z);
}
export function tireStack(b, n = 3, x = 0, z = 0) {
  for (let i = 0; i < n; i++) b.cyl(M.tire, 0.8, 0.8, 0.45, 10, x + (i % 2) * 0.1, i * 0.45, z);
  b.solidCyl(0.85, n * 0.45, x, 0, z);
}

/** Warm string lights hung between two points. */
export function stringLights(b, a, c, sag = 1.2) {
  const pts = catenary(a, c, sag, Math.max(4, Math.round(Math.hypot(c[0] - a[0], c[2] - a[2]) / 1.4)));
  for (let i = 0; i < pts.length - 1; i++) b.beam(M.dark, pts[i], pts[i + 1], 0.05);
  pts.forEach((p, i) => { if (i > 0 && i < pts.length - 1) b.glow(LIGHTS[i % LIGHTS.length], 1.4, p[0], p[1] - 0.15, p[2]); });
}

// ------------------------------------------------------------------ buildings

/** Corrugated shipping container, long axis along X. len 6 or 12. */
export function container(b, colorIdx = 0, { len = 12, doors = true } = {}) {
  const m = M.boxes[colorIdx % M.boxes.length];
  const H = 2.7, D = 2.5;
  b.block(m, len, H, D);
  b.solid(len + 0.1, H, D + 0.1);
  for (let x = -len / 2 + 0.5; x < len / 2 - 0.3; x += 0.9) b.block(m, 0.25, H - 0.3, D + 0.12, x, 0.15, 0);
  for (const sx of [-1, 1]) {
    b.block(M.dark, 0.3, H + 0.04, D + 0.06, sx * (len / 2 - 0.15), -0.02, 0);
    if (doors && sx > 0) for (const z of [-0.5, 0.5]) b.block(M.scrap, 0.35, H - 0.4, 0.08, len / 2 + 0.05, 0.2, z, 0);
  }
  b.block(M.dark, len + 0.04, 0.2, D + 0.06, 0, H - 0.1, 0);
}

/** One to three containers stacked into a home, with cut windows, ladder and awning. */
export function containerHome(b, rng = Math.random, { murals = true, maxLevels = 3 } = {}) {
  const levels = Math.min(maxLevels, 1 + Math.floor(rng() * 2.6));
  let y = 0;
  for (let i = 0; i < levels; i++) {
    const len = i === 0 || rng() < 0.5 ? 12 : 6;
    const ox = i === 0 ? 0 : (rng() - 0.5) * 5;
    const rot = i === 0 ? 0 : (rng() < 0.3 ? Math.PI / 2 : (rng() - 0.5) * 0.25);
    b.at(ox, y, 0, rot, () => {
      container(b, Math.floor(rng() * 7), { len });
      // Cut-out window with warm light and a scrap shutter.
      const wx = (rng() - 0.5) * (len - 4);
      b.box(M.lamp, 1.6, 0.9, 0.1, wx, 1.6, 1.29);
      b.box(M.scrap, 1.9, 0.15, 0.4, wx, 2.15, 1.4, 0, -0.4);
      b.glow(WARM, 2.5, wx, 1.6, 1.6);
    });
    y += 2.7;
  }
  // Ladder up the front.
  if (levels > 1) {
    const lx = 5;
    for (const dx of [-0.35, 0.35]) b.block(M.scrap, 0.1, y, 0.1, lx + dx, 0, 1.45);
    for (let ly = 0.4; ly < y; ly += 0.5) b.box(M.scrap, 0.7, 0.06, 0.06, lx, ly, 1.45);
  }
  // Tarp awning on poles over the door side.
  const tarp = [M.tarp, M.tarpRed, M.tarpTeal][Math.floor(rng() * 3)];
  for (const x of [-4, 0]) {
    b.block(M.wood, 0.15, 2.6, 0.15, x, 0, 3.6);
    b.solidCyl(0.15, 2.6, x, 0, 3.6);
  }
  b.box(tarp, 5.5, 0.05, 2.8, -2, 2.75, 2.5, 0, 0.22);
  b.glow(WARM, 2, -2, 2.4, 3.2);
  // Roof junk.
  if (rng() < 0.6) {
    b.cyl(M.rust2, 0.9, 0.9, 1.6, 8, -3, y, 0);
    b.solidCyl(0.9, 1.6, -3, y, 0);
  }
  if (rng() < 0.5) b.at(2.5, y, 0, rng() * 6, () => miniDish(b));
  barrel(b, 3.5, 0, 2.2, Math.floor(rng() * 7));
  if (rng() < 0.5) crate(b, 0.9, 2.5, 0, 2.6, rng());
  if (murals && rng() < 0.35) b.at((rng() - 0.5) * 4, 1.3, 1.32, 0, () => mural(b, SLOGANS[Math.floor(rng() * SLOGANS.length)], 5));
}

/** Bowl-shaped dish (concave side up) of radius r with its lowest point at the origin. */
function dishBowl(r, depth = 0.45) {
  return new THREE.SphereGeometry(r, 14, 4, 0, Math.PI * 2, Math.PI - 0.8, 0.8).translate(0, r, 0).scale(1, depth, 1);
}

function miniDish(b) {
  if (b.kitProp(PROPKIT.cityDish.model, PROPKIT.cityDish.size, 0, 0, 0, 0)) return;   // Q.10: the kit's dish on its own stand
  b.block(M.scrap, 0.15, 1.2, 0.15);
  b.at(0, 1.2, 0, 0, () => {
    b.geo(dishBowl(1.1), M.dish);
    b.beam(M.scrap, [0, 0, 0], [0, 0.9, 0], 0.06);
  }, 0.9);
}

/** Scrap shack: mismatched plate walls, a slanted corrugated roof, a chimney and lit window. */
export function shack(b, rng = Math.random) {
  const w = 6 + rng() * 3, d = 5 + rng() * 2, h = 3 + rng() * 0.8;
  b.block(M.concrete, w + 0.6, 0.3, d + 0.6);
  b.solid(w + 0.6, 0.3, d + 0.6);
  b.solid(w + 0.4, h + 0.6, d + 0.4);
  // Walls from panels of random salvage.
  const panelMats = [M.rust, M.rust2, M.scrap, M.aurexWhite, ...M.boxes];
  const wall = (len, x, z, ry) => b.at(x, 0.3, z, ry, () => {
    let px = -len / 2;
    while (px < len / 2 - 0.2) {
      const pw = Math.min(1.2 + rng() * 1.8, len / 2 - px);
      b.box(panelMats[Math.floor(rng() * panelMats.length)], pw + 0.1, h + rng() * 0.3, 0.2, px + pw / 2, h / 2, 0, 0, 0, (rng() - 0.5) * 0.06);
      px += pw;
    }
  });
  wall(w, 0, d / 2, 0);
  wall(w, 0, -d / 2, Math.PI);
  wall(d, w / 2, 0, Math.PI / 2);
  wall(d, -w / 2, 0, -Math.PI / 2);
  // Door and lit window on the front.
  b.box(M.dark, 1.2, 2.1, 0.1, -w / 4, 1.35, d / 2 + 0.12);
  b.box(M.lamp, 1.3, 0.8, 0.1, w / 4, 1.9, d / 2 + 0.12);
  b.glow(WARM, 2.5, w / 4, 1.9, d / 2 + 0.4);
  // Slanted corrugated roof.
  const roof = [M.rust, M.rust2, M.scrap][Math.floor(rng() * 3)];
  b.at(0, h + 0.55, 0, 0, () => {
    b.box(roof, w + 1.4, 0.15, d + 1.4, 0, 0, 0, 0, -0.18);
    for (let x = -w / 2; x <= w / 2; x += 0.6) b.box(roof, 0.12, 0.12, d + 1.4, x, 0.1, 0, 0, -0.18);
  });
  // Chimney pipe with an ember glow.
  b.cyl(M.scrap, 0.25, 0.3, 2.2, 6, -w / 2 + 0.8, h, -d / 4);
  b.glow(FIRE, 1.2, -w / 2 + 0.8, h + 2.3, -d / 4, true);
  if (rng() < 0.6) b.at(w / 2 - 1, h + 0.9, 0, 0, () => miniDish(b));
  if (rng() < 0.6) barrel(b, w / 2 + 0.8, 0, d / 2 - 0.5, Math.floor(rng() * 7));
  if (rng() < 0.5) tireStack(b, 2 + Math.floor(rng() * 3), -w / 2 - 1, d / 2);
}

/** Market stall: posts, a counter, sloped tarp, crates of goods and a hanging lamp. */
export function marketStall(b, rng = Math.random) {
  const tarp = [M.tarp, M.tarpRed, M.tarpTeal][Math.floor(rng() * 3)];
  for (const x of [-2, 2]) {
    for (const z of [-1.5, 1.5]) {
      b.block(M.wood, 0.15, z < 0 ? 3.2 : 2.6, 0.15, x, 0, z);
      b.solidCyl(0.15, 2.6, x, 0, z);
    }
  }
  b.solid(4, 1.1, 1.1, 0, 0, 1.1); // counter
  b.box(tarp, 4.8, 0.05, 3.8, 0, 2.95, 0, 0, 0.16);
  b.block(M.wood, 3.8, 1, 0.9, 0, 0, 1.1);
  b.block(M.scrap, 4, 0.1, 1.1, 0, 1, 1.1);
  // Goods: glowing cells, ration tins, fruit-ish things.
  for (let i = 0; i < 6; i++) {
    const gm = [M.screen, M.boxes[2], M.boxes[3], M.fire][Math.floor(rng() * 4)];
    b.box(gm, 0.35, 0.3, 0.35, -1.5 + i * 0.6, 1.25, 1.1 + (rng() - 0.5) * 0.4);
  }
  crate(b, 0.9, -1.4, 0, -0.8, rng());
  crate(b, 0.7, -1.4, 0.9, -0.8, rng());
  barrel(b, 1.4, 0, -0.9, Math.floor(rng() * 7));
  b.kitCluster('cinderhold');
  b.block(M.dark, 0.05, 0.5, 0.05, 0, 2.4, 0);
  b.box(M.lamp, 0.3, 0.4, 0.3, 0, 2.25, 0);
  b.glow(WARM, 3.5, 0, 2.2, 0, true);
}

/** Scaffold watchtower with a sweeping searchlight. */
export function watchtower(b, { h = 13 } = {}) {
  const top = 2.2, base = 3.2;
  b.solid(6.4, h + 3.6, 6.4); // bracing on every side makes the base a closed cage
  const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  legs.forEach(([sx, sz]) => b.beam(M.scrap, [sx * base, 0, sz * base], [sx * top, h, sz * top], 0.35));
  // Cross bracing.
  for (let i = 0; i < 4; i++) {
    const [ax, az] = legs[i], [bx, bz] = legs[(i + 1) % 4];
    for (let y0 = 0; y0 < h - 1; y0 += 4) {
      const y1 = Math.min(h, y0 + 4);
      const w0 = base + (top - base) * (y0 / h), w1 = base + (top - base) * (y1 / h);
      b.beam(M.rust, [ax * w0, y0, az * w0], [bx * w1, y1, bz * w1], 0.14);
      b.beam(M.rust, [bx * w0, y0, bz * w0], [ax * w1, y1, az * w1], 0.14);
    }
  }
  // Platform with plate railing, a roof and a ladder.
  b.block(M.wood, 6, 0.4, 6, 0, h, 0);
  const plates = [M.rust, M.scrap, M.rust2, M.aurexWhite];
  for (let i = 0; i < 4; i++) {
    b.at(0, h + 0.4, 0, i * Math.PI / 2, () => {
      for (let k = -1; k <= 1; k++) b.box(plates[(i + k + 4) % 4], 2, 1.3 + ((i + k) % 2) * 0.2, 0.12, k * 1.95, 0.65, 2.95, 0, 0, (k * 0.04));
    });
  }
  for (const [sx, sz] of legs) b.block(M.scrap, 0.15, 3, 0.15, sx * 2.7, h + 0.4, sz * 2.7);
  b.box(M.rust2, 7, 0.15, 7, 0, h + 3.6, 0, 0, 0.12);
  for (let y = 0.4; y < h; y += 0.55) b.box(M.scrap, 0.8, 0.06, 0.06, 0, y, base + 0.4 - (y / h) * (base - top));
  b.beam(M.scrap, [-0.4, 0, base + 0.4], [-0.4, h, top + 0.4], 0.08);
  b.beam(M.scrap, [0.4, 0, base + 0.4], [0.4, h, top + 0.4], 0.08);
  b.glow(WARM, 2, 2.6, h + 1.6, 2.6, true);
  // Searchlight.
  const pivot = new THREE.Group();
  pivot.position.set(0, h + 2, 0);
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, 0.9, 10).rotateX(Math.PI / 2), M.scrap);
  lamp.castShadow = true;
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.42, 10), M.lamp);
  lens.position.z = 0.46;
  const beam = new THREE.Mesh(
    new THREE.ConeGeometry(5, 40, 16, 1, true).translate(0, -20, 0).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#ffe2a8', transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  beam.position.z = 0.5;
  const head = new THREE.Group();
  head.rotation.x = 0.28;
  head.add(lamp, lens, beam);
  pivot.add(head);
  b.object(pivot);
  const seed = Math.random() * 10;
  b.animate((dt, t) => { pivot.rotation.y = Math.sin(t * 0.35 + seed) * 1.6 + seed; });
}

/** Lattice-mast wind turbine with mismatched salvaged blades. */
export function windTurbine(b, { h = 24 } = {}) {
  const legs = [0, 1, 2].map((i) => i * Math.PI * 2 / 3);
  b.solidCyl(2.2, h + 1.2);
  legs.forEach((a) => b.beam(M.scrap, [Math.sin(a) * 2.2, 0, Math.cos(a) * 2.2], [Math.sin(a) * 0.4, h, Math.cos(a) * 0.4], 0.25));
  for (let y = 0; y < h - 2; y += 3.5) {
    const r0 = 2.2 - 1.8 * (y / h), r1 = 2.2 - 1.8 * ((y + 3.5) / h);
    for (let i = 0; i < 3; i++) {
      const a = legs[i], c = legs[(i + 1) % 3];
      b.beam(M.rust, [Math.sin(a) * r0, y, Math.cos(a) * r0], [Math.sin(c) * r1, y + 3.5, Math.cos(c) * r1], 0.1);
    }
  }
  b.box(M.aurexWhite, 1.4, 1.4, 3.2, 0, h + 0.5, -0.2);
  b.box(M.tarpRed, 0.08, 1.8, 2.2, 0, h + 0.8, -2.8);         // tail vane
  b.glow('#ff5040', 1.5, 0, h + 1.4, 0, true);
  const rotor = new THREE.Group();
  rotor.position.set(0, h + 0.5, 1.6);
  const bladeMats = [M.aurexWhite, M.rust2, M.boxes[2]];
  rotor.add(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.55, 0.9, 8).rotateX(Math.PI / 2), M.scrap));
  for (let i = 0; i < 3; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.9 - i * 0.12, 8 + i * 0.6, 0.12).translate(0, 4.3 + i * 0.3, 0), bladeMats[i]);
    blade.rotation.z = i * Math.PI * 2 / 3;
    blade.rotation.y = 0.25;
    rotor.add(blade);
  }
  rotor.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  b.object(rotor);
  const speed = 0.9 + Math.random() * 0.6;
  b.animate((dt) => { rotor.rotation.z -= dt * speed; });
}

/** Barricade section along local X (length len), outside towards +Z. */
export function barricade(b, len, rng = Math.random) {
  b.block(M.sand, len + 2, 0.8, 4, 0, -0.3, 0);
  b.solid(len + 2, 0.5, 4);
  // Wall and outer spikes as one solid, so the spikes can't be used as a stair. It reaches
  // above the visible plates: high enough that no race can get on top of it, even with a
  // jump from a container or shack roof nearby (Kestrel: ~3.8 above where it stands).
  b.solid(len + 0.5, 9, 1.4);
  b.solid(len, 9, 3.4, 0, 0, 2.6);
  let x = -len / 2;
  const mats = [M.rust, M.rust2, M.scrap, M.aurexWhite, M.boxes[0], M.boxes[1]];
  while (x < len / 2) {
    const w = Math.min(2 + rng() * 3, len / 2 - x + 0.4);
    const h = 3.5 + rng() * 2;
    b.box(mats[Math.floor(rng() * mats.length)], w + 0.3, h, 0.35, x + w / 2, h / 2, (rng() - 0.5) * 0.6, (rng() - 0.5) * 0.2, (rng() - 0.3) * 0.18, (rng() - 0.5) * 0.15);
    // Bracing struts behind.
    b.beam(M.scrap, [x + w / 2, 0, -2], [x + w / 2, h * 0.75, -0.2], 0.18);
    x += w;
  }
  // Spikes (girders) angled outwards.
  for (let s = -len / 2 + 1.5; s < len / 2; s += 2.6 + rng() * 1.2) {
    b.beam(M.scrap, [s, 0, 0.6], [s + (rng() - 0.5), 2.2 + rng(), 3.2 + rng()], 0.22);
  }
  // Sandbags along the inside foot.
  for (let s = -len / 2 + 0.6; s < len / 2; s += 1.1) b.box(M.sand, 1, 0.45, 0.6, s, 0.22, -0.8, (rng() - 0.5) * 0.3);
  if (rng() < 0.5) tireStack(b, 3, (rng() - 0.5) * len * 0.6, -1.8);
}

/** Free-town gate: two containers stood on end, a girder lintel and a painted sign. */
export function rebelGate(b, { width = 14, name = 'CINDERHOLD' } = {}) {
  useFire(b);
  for (const sx of [-1, 1]) {
    b.at(sx * (width / 2 + 1.35), 6, 0, Math.PI / 2, () => b.at(0, 0, 0, 0, () => container(b, sx > 0 ? 0 : 1, { len: 12, doors: false }), 0, Math.PI / 2));
    b.at(sx * (width / 2 + 1.35), 0, 3.5, 0, () => burnBarrel(b));
    b.solid(2.8, 12.4, 2.8, sx * (width / 2 + 1.35), 0, 1.35);
  }
  b.box(M.rust, width + 6, 1, 1, 0, 11.4, 0);
  b.box(M.rust, width + 6, 0.3, 1.6, 0, 11.4, 0);
  // Hanging plate sign.
  const tex = canvasTexture(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#3a2a22';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = `rgba(120,60,30,${Math.random() * 0.4})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 20 + Math.random() * 80, 4 + Math.random() * 20);
    }
    ctx.font = 'bold 84px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ff8a4a';
    ctx.fillText(name, w / 2, h / 2 + 4, w - 40);
  });
  const signMat = new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.35, roughness: 1, side: THREE.DoubleSide });
  const sign = new THREE.Mesh(new THREE.BoxGeometry(width - 1, (width - 1) / 4, 0.15), signMat);
  const swing = new THREE.Group();
  swing.position.y = 10.9;
  sign.position.y = -(width - 1) / 8 - 0.6;
  swing.add(sign);
  for (const sx of [-1, 1]) {
    const chain = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.7, 0.06), M.dark);
    chain.position.set(sx * (width / 2 - 1.5), -0.35, 0);
    swing.add(chain);
  }
  b.object(swing);
  b.animate((dt, t) => { swing.rotation.x = Math.sin(t * 0.9) * 0.04; });
  b.glow(WARM, 3, 0, 10.6, 1);
  b.glow(WARM, 3, 0, 10.6, -1);
}

/** Burning oil drum. */
export function burnBarrel(b) {
  useFire(b);
  b.cyl(M.rust, 0.5, 0.45, 1.2, 8);
  b.solidCyl(0.5, 2);
  b.cyl(M.ember, 0.42, 0.42, 0.05, 8, 0, 1.15, 0);
  flames(b, 0.4, 1.15);
  b.glow(FIRE, 4, 0, 1.6, 0, true);
}

function flames(b, size, y) {
  const group = new THREE.Group();
  group.position.y = y;
  const cones = [];
  for (let i = 0; i < 4; i++) {
    const c = new THREE.Mesh(new THREE.ConeGeometry(size * (0.5 + (i % 2) * 0.3), size * 2.6, 5).translate(0, size * 1.3, 0), i % 2 ? M.ember : M.fire);
    const a = i * 1.7;
    c.position.set(Math.cos(a) * size * 0.35, 0, Math.sin(a) * size * 0.35);
    group.add(c);
    cones.push(c);
  }
  b.object(group);
  const seed = Math.random() * 10;
  b.animate((dt, t) => {
    cones.forEach((c, i) => {
      const s = 0.8 + Math.sin(t * (9 + i * 2.3) + seed + i) * 0.2 + Math.sin(t * 23 + i) * 0.08;
      c.scale.set(1, s, 1);
      c.rotation.y += dt * (1 + i);
    });
  });
}

/** Communal bonfire: a ring of stones and scrap around a big fire, with benches. */
export function bonfire(b, rng = Math.random) {
  useFire(b);
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2;
    b.geo(new THREE.DodecahedronGeometry(0.5, 0), M.concrete, Math.cos(a) * 2, 0.2, Math.sin(a) * 2, a, 0, 0, 1, 0.7, 1);
  }
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2 + 0.3;
    b.box(M.wood, 0.3, 0.3, 2.2, Math.cos(a) * 0.6, 0.35, Math.sin(a) * 0.6, a, 0.4);
  }
  b.cyl(M.ember, 1.2, 1.4, 0.2, 8);
  b.solidCyl(2.4, 2.4); // stones and flames
  flames(b, 0.9, 0.2);
  b.glow(FIRE, 9, 0, 1.6, 0, true);
  b.glow('#ffcf6a', 4, 0, 1.1, 0, true);
  // Benches: salvaged girders and crates in a ring.
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + rng() * 0.4;
    b.at(Math.sin(a) * 5, 0, Math.cos(a) * 5, a, () => {
      b.block(M.wood, 2.6, 0.2, 0.6, 0, 0.5, 0);
      b.solid(2.6, 0.7, 0.6);
      b.block(M.scrap, 0.2, 0.5, 0.5, -1, 0, 0);
      b.block(M.scrap, 0.2, 0.5, 0.5, 1, 0, 0);
    });
  }
}

/** Banner on a leaning pole, cloth that ripples. */
export function banner(b, { h = 9, w = 2.6, len = 5, text = 'UNBOUND' } = {}) {
  b.cyl(M.scrap, 0.12, 0.18, h, 6);
  b.solidCyl(0.2, h);
  b.box(M.scrap, w + 0.4, 0.12, 0.12, w / 2, h - 0.2, 0);
  b.glow(WARM, 1.5, 0, h + 0.1, 0);
  const geo = new THREE.PlaneGeometry(w, len, 6, 10);
  geo.translate(w / 2, h - 0.3 - len / 2, 0);
  const base = geo.attributes.position.array.slice();
  const m = new THREE.MeshStandardMaterial({ map: clothTexture(text), roughness: 1, side: THREE.DoubleSide });
  const cloth = new THREE.Mesh(geo, m);
  cloth.castShadow = true;
  b.object(cloth);
  const seed = Math.random() * 10;
  const pos = geo.attributes.position;
  b.animate((dt, t) => {
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3], y = base[i * 3 + 1];
      const k = (h - 0.3 - y) / len; // 0 at the top bar, 1 at the bottom
      pos.array[i * 3 + 2] = Math.sin(t * 2.2 + x * 1.5 + y * 0.6 + seed) * 0.22 * (0.3 + k);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  });
}

/** Tilted salvage dish on a scaffold tripod: the Unbound's pirate radio. */
export function salvageDish(b, { s = 1 } = {}) {
  const H = 6 * s;
  [0, 1, 2].forEach((i) => {
    const a = i * Math.PI * 2 / 3;
    b.beam(M.scrap, [Math.sin(a) * 2.4 * s, 0, Math.cos(a) * 2.4 * s], [0, H, 0], 0.22 * s);
    b.solidCyl(0.3 * s, H * 0.5, Math.sin(a) * 2.1 * s, 0, Math.cos(a) * 2.1 * s);
  });
  // Bowl tilted up towards the +Z horizon, with a feed horn held on three struts.
  b.at(0, H, 0, 0, () => {
    const R = 4.2 * s;
    b.geo(dishBowl(R), M.dish);
    b.cyl(M.rust, 0.8 * s, 0.5 * s, 0.6 * s, 8, 0, -0.5 * s, 0);
    const rimY = R * 0.45 * (1 - Math.cos(0.8)), rimR = R * Math.sin(0.8);
    const focus = [0, 3 * s, 0];
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3;
      b.beam(M.scrap, [Math.sin(a) * rimR * 0.95, rimY, Math.cos(a) * rimR * 0.95], focus, 0.1 * s);
    }
    b.box(M.dark, 0.5 * s, 0.7 * s, 0.5 * s, focus[0], focus[1], focus[2]);
    b.glow('#ff5040', 2 * s, 0, focus[1] + 0.5 * s, 0, true);
  }, 0.75);
  b.block(M.dark, 1.2 * s, 1 * s, 0.8 * s, 1.5 * s, 0, 0.5 * s);
  b.solid(1.2 * s, 1 * s, 0.8 * s, 1.5 * s, 0, 0.5 * s);
  b.box(M.screen, 0.8 * s, 0.4 * s, 0.05 * s, 1.5 * s, 0.6 * s, 0.92 * s);
}

/** The Wreck: the crashed Aurex ore hauler at the heart of Cinderhold, now its town hall. */
export function crashedHauler(b) {
  useFire(b);
  // Nose dug into the ground at -X, stern raised at +X.
  const OCT = 8, ROLL = Math.PI / 8; // octagonal hull, flat side on top
  const hullGeo = (rTop, rBot, len) => new THREE.CylinderGeometry(rTop, rBot, len, OCT, 1).rotateY(ROLL).rotateZ(Math.PI / 2);
  b.at(0, 3.5, 0, 0, () => {
    const sections = [
      { x: -34, r: 6.5, len: 10, m: M.scorch, nose: true },
      { x: -24, r: 9, len: 10, m: M.hull },
      { x: -13, r: 10, len: 12, m: M.hull, broken: false },
      { x: -1, r: 10.5, len: 12, m: M.aurexWhite, ribs: true },
      { x: 11, r: 10.5, len: 12, m: M.hull },
      { x: 23, r: 10, len: 12, m: M.hull },
    ];
    for (const s of sections) {
      if (s.ribs) {
        // Hull plating stripped: ribs show, with a lit hall inside.
        for (let k = -2; k <= 2; k++) {
          const g = new THREE.TorusGeometry(s.r, 0.5, 4, 6, Math.PI * 1.35).rotateY(Math.PI / 2).rotateX(Math.PI * 0.82);
          b.geo(g, M.scrap, s.x + k * 2.6, 0, 0);
        }
        b.cyl(M.dark, s.r - 0.8, s.r - 0.8, s.len, 6, s.x - s.len / 2, 0, 0, 0, 0, -Math.PI / 2);
        b.box(M.wood, s.len, 0.4, s.r * 1.4, s.x, -3.5, 0);
        for (let k = -1; k <= 1; k++) b.glow(WARM, 5, s.x + k * 4, -1, 0, true);
        b.cyl(M.aurexWhite, s.r, s.r, s.len * 0.35, 6, s.x - s.len / 2, 0, 0, 0, 0, -Math.PI / 2);
        continue;
      }
      if (s.nose) {
        // Crumpled nose: tapered and bent down into the dirt it ploughed up.
        b.geo(hullGeo(3.5, 9, s.len), s.m, s.x, 0, 0);
        b.geo(hullGeo(1.5, 3.5, 5), M.scorch, s.x - 7, -1.2, 0, 0.15, 0, -0.35);
        for (let k = 0; k < 7; k++) {
          const a = k / 7 * Math.PI * 2;
          b.geo(new THREE.DodecahedronGeometry(2.2 + (k % 3), 0), M.sand, s.x - 6 + Math.cos(a) * 4, -3.5, Math.sin(a) * 9, a, 0, 0, 1.4, 0.6, 1.2);
        }
        continue;
      }
      b.geo(hullGeo(s.r, s.r, s.len), s.m, s.x, 0, 0);
      // Plate seams and armour bands.
      b.geo(hullGeo(s.r + 0.25, s.r + 0.25, 0.7), M.scrap, s.x + s.len / 2 - 0.35, 0, 0);
      // Portholes turned into homes: warm windows along both flanks.
      for (let k = -1; k <= 1; k++) {
        for (const sz of [-1, 1]) {
          b.box(M.lamp, 1.4, 1, 0.2, s.x + k * 3.5, 1.5, sz * s.r * 0.87);
          b.glow(WARM, 2.5, s.x + k * 3.5, 1.5, sz * (s.r * 0.87 + 0.4));
        }
      }
    }
    // Dorsal spine and side sponsons (cargo bays) running down the hull.
    b.box(M.scrap, 56, 1.4, 3, 2, 10.4, 0);
    b.box(M.hull, 50, 1, 1.6, 4, 11.4, 0);
    for (const sz of [-1, 1]) {
      b.box(M.hull, 40, 5, 3, 6, -1.5, sz * 10.8);
      b.box(M.rust, 40, 0.5, 3.2, 6, 1.2, sz * 10.8);
    }
    // Scorched patches and rust runs.
    b.box(M.scorch, 8, 0.3, 7, -20, 9.4, 1, 0, 0, 0.08);
    b.box(M.rust, 5, 0.3, 4, 14, 9.9, -2, 0.4, 0, 0);
    // Bridge tower on the back, AUREX lettering burned away.
    b.block(M.hull, 10, 6, 8, 20, 9, 0);
    b.block(M.aurexWhite, 7, 3, 6, 20, 15, 0);
    b.box(M.lamp, 6, 1, 6.1, 20, 16.1, 0);
    b.glow(WARM, 4, 20, 16.1, 3.6);
    b.glow(WARM, 4, 20, 16.1, -3.6);
    // Engines at the stern: three nacelles, one still faintly burning.
    for (const [y, z, live] of [[3, -6, false], [3, 6, true], [-4, 0, false]]) {
      b.geo(new THREE.CylinderGeometry(3, 3.6, 9, 8).rotateZ(Math.PI / 2), M.scrap, 33, y, z);
      b.geo(new THREE.CylinderGeometry(2.5, 2.5, 0.3, 8).rotateZ(Math.PI / 2), live ? M.ember : M.dark, 37.6, y, z);
      if (live) b.glow(FIRE, 6, 38.2, y, z, true);
    }
    // Torn plating hanging off the flank.
    b.box(M.hull, 6, 4, 0.3, -18, -1, 9.6, 0.2, 0, 0.5);
    b.box(M.hull, 4, 5, 0.3, 6, -2, -10.8, -0.3, 0.2, -0.3);
  }, 0, 0.1);
  // Solids. The hull is tilted 0.1 rad (nose down) about its centre 3.5 up, so heights
  // along it rise by ~0.1 per unit of x. Octagonal hull, radius ~10: flat roof 7.7 wide,
  // 45° chamfers down to the flanks. Climb on via the nose, or the stairs and gangway.
  const T = 0.1, Y = 3.5, AP = 9.24, HS = 3.83;
  b.solid(58, Y + AP, HS * 2, 0, 0, 0, 0, T, 0);                       // roof
  for (const sz of [-1, 1]) {
    b.solid(58, Y + AP - 2.7, 5.41, 0, 0, sz * 6.53, 0, T, -sz);       // chamfers
    b.solid(40, Y + 0.6 + 1, 3.1, 6, 0, sz * 10.8, 0, T, 0);           // sponsons
  }
  b.solid(15, (Y + AP - 2.9) / 2, 12, -36.5, 0, 0, 0, (Y + AP - 2.9) / 15, 0); // crumpled nose: a slope up from the dirt
  b.solid(56, Y + 0.2 + 11.9, 3, 2, 0, 0, 0, T, 0);                    // dorsal spine
  b.solid(10, Y + 2 + 18, 8, 20, 0, 0);                                // bridge tower
  b.solid(9.5, 13.4, 19.2, 33.3, 0, 0);                                // engines

  // Entrance ramp and scaffold stair up the flank to the roof.
  const rampLen = Math.hypot(7.6, 4.4);
  b.box(M.wood, 3, 0.4, rampLen, -1, 2.0, 16.2, 0, Math.atan2(4.4, 7.6));
  b.ramp(3, 7.6, 4.4, 0, -1, 0, 16.2);
  for (const x of [-3, 1]) b.block(M.scrap, 0.2, 5, 0.2, x, 0, 12.6);
  switchbackStair(b);
  // Gangway from the top landing across to the roof.
  const gy0 = 12.8, gy1 = Y + 0.5 + AP, gz0 = 13.2, gz1 = 3.4;
  const gRun = gz0 - gz1, gLen = Math.hypot(gRun, gy1 - gy0);
  b.box(M.wood, 1.6, 0.25, gLen, 5, (gy0 + gy1) / 2 - 0.12, (gz0 + gz1) / 2, 0, Math.atan2(gy1 - gy0, gRun));
  for (const sx of [-0.75, 0.75]) b.box(M.scrap, 0.08, 0.08, gLen, 5 + sx, (gy0 + gy1) / 2 + 0.9, (gz0 + gz1) / 2, 0, Math.atan2(gy1 - gy0, gRun));
  b.ramp(1.6, gRun, gy1 - 12, gy0 - 12, 5, 12, (gz0 + gz1) / 2);
  // Dish and banners on the roof.
  b.at(-8, 12, 0, 0.3, () => salvageDish(b, { s: 1.3 }));
  b.at(4, 12.3, 4.6, 0, () => banner(b, { h: 10, w: 3, len: 6, text: 'FREE K-7' }));
  b.at(4, 12.3, -4.6, Math.PI, () => banner(b, { h: 10, w: 3, len: 6, text: 'UNBOUND' }));
  b.at(-14, 1.5, 12.4, 0, () => mural(b, 'NO MASTERS', 12));
  b.at(-14, 1.5, -12.4, Math.PI, () => mural(b, 'WE FELL. WE STAYED.', 13, '#ffd06a'));
}

/**
 * Scaffold switchback stair against the Wreck's flank: four flights of 3.2 up, alternating
 * between two lanes, with landings at each end, to a top landing 12.8 up. Gentle enough
 * for every race to walk, with head room for the tallest under each flight above.
 * Lane A (z 12.4-14.2) touches the sponson so there's no gap to get wedged in.
 */
function switchbackStair(b) {
  const LA = 13.3, LB = 15.3, LW = 1.8, X0 = 6, X1 = 12, RISE = 3.2, T = 0.3;
  const run = X1 - X0, len = Math.hypot(run, RISE), tilt = Math.atan2(RISE, run);
  const flights = [
    [LA, 0, 1], [LB, RISE, -1], [LA, 2 * RISE, 1], [LB, 3 * RISE, -1], // [lane z, low height, direction]
  ];
  flights.forEach(([z, y, dir], i) => {
    const cx = (X0 + X1) / 2;
    b.box(M.wood, len, T, LW, cx, y + RISE / 2 - T / 2, z, 0, 0, dir * tilt);
    for (const s of [-1, 1]) b.box(M.scrap, len, 0.08, 0.08, cx, y + RISE / 2 + 0.9, z + s * LW / 2, 0, 0, dir * tilt);
    // Solid wedge from just under the flight's low end: open space under it stays open.
    const base = i === 0 ? 0 : y - 0.4;
    const lo = y - base, hi = y + RISE - base;
    b.ramp(LW, run, dir > 0 ? lo : hi, dir > 0 ? hi : lo, cx, base, z, Math.PI / 2);
  });
  // Landings (both lanes) at the east end (3.2, 9.6) and west end (6.4, 12.8).
  const landing = (x, y) => {
    b.block(M.wood, 2, T, 3.8, x, y - T, 14.3);
    b.solid(2, 0.4, 3.8, x, y - 0.4, 14.3);
    b.box(M.scrap, 0.08, 0.08, 3.8, x + (x > 9 ? 1 : -1), y + 0.9, 14.3);
  };
  landing(13, RISE);
  landing(13, 3 * RISE);
  landing(5, 2 * RISE);
  landing(5, 4 * RISE);
  // Scaffold posts at the outer corners, and props under the flights.
  for (const x of [4.1, 13.9]) {
    for (const z of [12.5, 16.1]) {
      b.block(M.scrap, 0.2, 4 * RISE + 1, 0.2, x, 0, z);
      b.solidCyl(0.15, 4 * RISE + 1, x, 0, z);
    }
  }
  for (const x of [8, 10]) for (const z of [LA, LB]) b.beam(M.rust, [x, 0, z], [x, RISE * (z === LA ? 0.3 : 1.3), z], 0.12);
}

// ------------------------------------------------------------------ city layout

const SLOGANS = ['NO MASTERS', 'FREE K-7', 'AUREX LIES', 'UNBOUND', 'BURN THE CHARTER', 'DUST IS FREE'];

/** Builds the whole of Cinderhold around (0, 0, 0). */
export function buildCinderhold() {
  const b = new Builder();
  const rng = mulberry32(0xc1d3);
  const R = 116;
  const PLAZA = [0, 0, 36];

  crashedHauler(b);
  b.at(PLAZA[0], 0, PLAZA[2], 0, () => bonfire(b, rng));

  // Gates at irregular angles; streets run from the plaza to each gate.
  const gateAngles = [0.05, 2.25, -2.05];
  const gates = gateAngles.map((a) => [Math.sin(a) * R, Math.cos(a) * R]);
  gateAngles.forEach((a, i) => b.at(gates[i][0], 0, gates[i][1], a, () => rebelGate(b)));

  // Barricade ring, a little wobbly, closed right up to each gate's pillars.
  const angleDist = (a, c) => Math.abs(Math.atan2(Math.sin(a - c), Math.cos(a - c)));
  const GATE_HALF = 9.4 / R;
  const sorted = gateAngles.map((g) => (g + Math.PI * 2) % (Math.PI * 2)).sort((p, q) => p - q);
  sorted.forEach((g, i) => {
    const start = g + GATE_HALF;
    const end = (i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + Math.PI * 2) - GATE_HALF;
    const n = Math.ceil((end - start) / 0.2), step = (end - start) / n;
    // Wobble in and out, but meet the gates squarely. Sections run between consecutive
    // points, so neighbours share their end points and the ring has no gaps.
    const point = (a) => {
      const fade = Math.min(1, Math.min(...sorted.map((q) => angleDist(a, q))) * R / 30);
      const r = R + (Math.sin(a * 3) * 3 + Math.sin(a * 7) * 1.5) * fade;
      return [Math.sin(a) * r, Math.cos(a) * r];
    };
    for (let k = 0; k < n; k++) {
      const [x0, z0] = point(start + k * step), [x1, z1] = point(start + (k + 1) * step);
      const dx = x1 - x0, dz = z1 - z0;
      // Local x runs along the chord, local +z faces outwards.
      b.at((x0 + x1) / 2, 0, (z0 + z1) / 2, Math.atan2(-dz, dx), () => barricade(b, Math.hypot(dx, dz) + 1.5, rng));
    }
  });

  // Watchtowers between the gates, wind turbines just inside.
  const occupied = [];
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * Math.PI * 2 + 0.45;
    if (gateAngles.some((g) => angleDist(a, g) * R < 22)) continue;
    const r = R - 9;
    b.at(Math.sin(a) * r, 0, Math.cos(a) * r, a + Math.PI, () => watchtower(b, { h: 12 + rng() * 3 }));
    occupied.push([Math.sin(a) * r, Math.cos(a) * r, 8]);
  }
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2 + 1.1;
    if (gateAngles.some((g) => angleDist(a, g) * R < 20)) continue;
    const r = R - 24;
    b.at(Math.sin(a) * r, 0, Math.cos(a) * r, a + Math.PI, () => windTurbine(b, { h: 20 + rng() * 8 }));
    occupied.push([Math.sin(a) * r, Math.cos(a) * r, 7]);
  }

  // Streets: keep a clear lane from the plaza to each gate.
  const segDist = (px, pz, ax, az, cx, cz) => {
    const vx = cx - ax, vz = cz - az;
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz)));
    return Math.hypot(px - ax - vx * t, pz - az - vz * t);
  };
  const inStreet = (x, z, pad) => gates.some(([gx, gz]) => segDist(x, z, PLAZA[0], PLAZA[2], gx, gz) < 6 + pad);
  // The hull's footprint (rotated by the same tilt as above: none around Y).
  const inHull = (x, z, pad) => Math.abs(x) < 50 + pad && Math.abs(z) < 18 + pad;
  const free = (x, z, pad) => !inHull(x, z, pad) && !inStreet(x, z, pad)
    && Math.hypot(x - PLAZA[0], z - PLAZA[2]) > 12 + pad
    && occupied.every(([ox, oz, or]) => Math.hypot(x - ox, z - oz) > or + pad);

  // Dwellings and stalls, scattered by rejection sampling, facing the plaza.
  const stalls = [];
  for (let tries = 0; tries < 2500 && occupied.length < 90; tries++) {
    const r = 18 + Math.sqrt(rng()) * (R - 32);
    const a = rng() * Math.PI * 2;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    const toPlaza = Math.hypot(x - PLAZA[0], z - PLAZA[2]);
    const stall = toPlaza < 30 && rng() < 0.7;
    const size = stall ? 3.2 : 7;
    if (!free(x, z, size)) continue;
    const face = Math.atan2(PLAZA[0] - x, PLAZA[2] - z) + (rng() - 0.5) * 0.5;
    if (stall) {
      b.at(x, 0, z, face, () => marketStall(b, rng));
      stalls.push([x, z]);
    } else if (rng() < 0.55) {
      // Stacked homes stay well back from the wall: their roofs would be a springboard over it.
      b.at(x, 0, z, face, () => containerHome(b, rng, { maxLevels: Math.hypot(x, z) > R - 30 ? 1 : 3 }));
    } else {
      b.at(x, 0, z, face, () => shack(b, rng));
    }
    occupied.push([x, z, size]);
  }

  // String lights over the market and from the plaza to nearby homes.
  for (let i = 0; i < stalls.length; i++) {
    const [x, z] = stalls[i];
    let best = null, bd = 18;
    for (let j = 0; j < stalls.length; j++) {
      if (j === i) continue;
      const d = Math.hypot(stalls[j][0] - x, stalls[j][1] - z);
      if (d < bd && j > i) { bd = d; best = stalls[j]; }
    }
    if (best) stringLights(b, [x, 3.3, z], [best[0], 3.3, best[1]], 0.8);
  }
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    const p = [PLAZA[0] + Math.sin(a) * 11, PLAZA[2] + Math.cos(a) * 11];
    b.block(M.scrap, 0.2, 6, 0.2, p[0], 0, p[1]);
    b.solidCyl(0.2, 6, p[0], 0, p[1]);
    stringLights(b, [PLAZA[0], 7.5, PLAZA[2]], [p[0], 6, p[1]], 0.6);
  }
  b.block(M.scrap, 0.3, 7.6, 0.3, PLAZA[0], 0, PLAZA[2] + 0.01);

  // More fires and banners in open spots; banners at the gates.
  let fires = 0;
  for (let tries = 0; tries < 400 && fires < 6; tries++) {
    const r = 25 + rng() * (R - 40), a = rng() * Math.PI * 2;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (!free(x, z, 2.5)) continue;
    b.at(x, 0, z, 0, () => burnBarrel(b));
    occupied.push([x, z, 2]);
    fires++;
  }
  gateAngles.forEach((a) => {
    for (const s of [-1, 1]) {
      const ga = a + s * 13 / R;
      b.at(Math.sin(ga) * (R - 7), 0, Math.cos(ga) * (R - 7), a, () => banner(b, { h: 8, w: 2.2, len: 4.4, text: SLOGANS[(fires + s + 3) % SLOGANS.length] }));
    }
  });
  b.at(PLAZA[0] - 8, 0, PLAZA[2] + 8, 0.5, () => banner(b, { text: 'CINDERHOLD' }));
  return b.build();
}

/** Single assets for the gallery: name -> draw(b). */
export const UNBOUND_ASSETS = {
  'The Wreck (town hall)': (b) => crashedHauler(b),
  'Container home': (b) => containerHome(b, mulberry32(7)),
  'Container home (tall)': (b) => containerHome(b, mulberry32(3)),
  'Scrap shack': (b) => shack(b, mulberry32(11)),
  'Market stall': (b) => marketStall(b, mulberry32(5)),
  'Watchtower': (b) => watchtower(b),
  'Wind turbine': (b) => windTurbine(b),
  'Gate': (b) => rebelGate(b),
  'Barricade': (b) => barricade(b, 24, mulberry32(9)),
  'Salvage dish': (b) => salvageDish(b),
  'Bonfire': (b) => bonfire(b, mulberry32(2)),
  'Burn barrel': (b) => burnBarrel(b),
  'Banner': (b) => banner(b),
  'Shipping container': (b) => container(b, 0),
  'String lights': (b) => { b.block(M.scrap, 0.2, 5, 0.2, -6, 0, 0); b.block(M.scrap, 0.2, 5, 0.2, 6, 0, 0); stringLights(b, [-6, 5, 0], [6, 5, 0]); },
};
