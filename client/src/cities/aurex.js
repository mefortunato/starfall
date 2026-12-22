// Aurex Prime: capital of the Aurex Consortium, the megacorp that owns the K-7 charter.
// Visual language: clean white panels, blue glass, gold trim, cyan light, strict grid,
// everything symmetrical and lit. Every asset faces +Z and stands on y = 0.

import * as THREE from 'three';
import { mulberry32 } from '../../../shared/terrain.js';
import { Builder, mat, glowMat, canvasTexture } from './kit.js';
import { applyTrim } from '../structure-trim.js';
import { facade } from '../surface-detail.js';

export const M = {
  white: mat('#d5d6d6', { roughness: 0.42, metalness: 0.12 }),
  panel: mat('#8f97a3', { roughness: 0.5, metalness: 0.3 }),
  steel: mat('#7d8593', { metalness: 0.8, roughness: 0.34 }),
  dark: mat('#20242d', { metalness: 0.55, roughness: 0.5 }),
  glass: facade(mat('#22405f'), { glass: '#466074', frame: '#4a535f', lit: '#ffd9a0', cool: '#bfe9ff', storey: 0.8, bay: 1.1, on: 0.3, power: 0.8 }),
  glassDeep: facade(mat('#16273d'), { glass: '#384f61', frame: '#3b434e', lit: '#ffd39a', cool: '#bfe9ff', storey: 1.0, bay: 1.4, on: 0.3, power: 0.8 }),
  gold: mat('#d9a648', { metalness: 0.95, roughness: 0.28 }),
  road: mat('#303542', { roughness: 0.9 }),
  paving: mat('#c2c8d3', { roughness: 0.75 }),
  leaf: mat('#3fb8a0', { roughness: 0.75 }),
  window: glowMat('#bfefff', 0.9),
  cyan: glowMat('#2fc4f0', 1.25), // was 2.2: white-out of the Spire doorway under ACES (V.2c)
  goldGlow: glowMat('#ffcf5a', 1.8),
  blink: glowMat('#ff3b3b', 3),
  water: new THREE.MeshStandardMaterial({ color: '#4fd6ff', emissive: '#0a5a7a', transparent: true, opacity: 0.75, roughness: 0.05, metalness: 0.3 }),
};
// Procedural trim and wear (V.2e-a): panel seams, base dirt and edge highlights on the hull materials.
applyTrim([M.white, M.panel], 'aurexHull');
applyTrim([M.steel, M.dark, M.gold], 'aurexMetal');
const CYAN = '#7fefff', GOLD = '#ffd77a', WARM = '#fff2d6';

function holoMaterial(color, opacity = 0.55) {
  return new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
}

/** Aviation lights on tall things blink together across the whole city. */
function useBlink(b) {
  if (b._blink) return;
  b._blink = true;
  b.animate((dt, t) => { M.blink.emissiveIntensity = (t % 2) < 0.25 ? 5 : 0.15; });
}

// ------------------------------------------------------------------ logo & signs

/** The Aurex mark: a gold chevron (Λ) under a crossbar, inside a ring. */
export function drawAurexMark(ctx, cx, cy, s, color = '#ffcf5a') {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = s * 0.09;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.48, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = s * 0.12;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.26, cy + s * 0.24);
  ctx.lineTo(cx, cy - s * 0.28);
  ctx.lineTo(cx + s * 0.26, cy + s * 0.24);
  ctx.stroke();
  ctx.lineWidth = s * 0.07;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.17, cy + s * 0.06);
  ctx.lineTo(cx + s * 0.17, cy + s * 0.06);
  ctx.stroke();
  ctx.restore();
}

function signTexture(title, sub, { w = 512, h = 256, color = '#ffcf5a', bg = 'rgba(10,30,60,0.0)', mark = true } = {}) {
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(127,239,255,0.8)';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    // scanlines
    ctx.fillStyle = 'rgba(127,239,255,0.08)';
    for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);
    const left = mark ? h * 0.95 : 0;
    if (mark) drawAurexMark(ctx, h * 0.5, h * 0.5, h * 0.62, color);
    ctx.textAlign = mark ? 'left' : 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.font = `bold ${Math.round(h * 0.26)}px ui-monospace, Menlo, Consolas, monospace`;
    const tx = mark ? left : w / 2;
    ctx.fillText(title, tx, sub ? h * 0.4 : h * 0.5, w - left - 16);
    if (sub) {
      ctx.fillStyle = '#bff6ff';
      ctx.font = `${Math.round(h * 0.11)}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.fillText(sub, tx, h * 0.68, w - left - 16);
    }
  });
}

// ------------------------------------------------------------------ assets

/**
 * Stepped glass office tower with white corner columns and lit floor bands.
 * w: base width, h: total height, tiers: 1-3, crown: 'antenna' | 'ring' | 'flat'.
 */
export function spireTower(b, { w = 14, h = 70, tiers = 3, crown = 'antenna' } = {}) {
  useBlink(b);
  const shares = [[1], [0.62, 0.38], [0.5, 0.3, 0.2]][tiers - 1];
  let y = 0, cw = w;
  b.block(M.white, w + 3, 2, w + 3, 0, 0, 0); // plinth
  b.solid(w + 3, 2, w + 3);
  b.solid(w + 1.4, h, w + 1.4);
  b.block(M.cyan, w + 3.1, 0.25, w + 3.1, 0, 1.6, 0);
  y = 2;
  for (let i = 0; i < tiers; i++) {
    const th = (h - 2) * shares[i] - 0.8;
    const glass = i % 2 ? M.glassDeep : M.glass;
    b.block(glass, cw, th, cw, 0, y, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.block(M.white, 1.3, th, 1.3, sx * cw / 2, y, sz * cw / 2);
    // Floor bands: one box per pair of facing sides.
    for (let yy = y + 2.2; yy < y + th - 1; yy += 3.4) {
      b.box(M.window, cw - 1.6, 0.35, cw + 0.12, 0, yy, 0);
      b.box(M.window, cw + 0.12, 0.35, cw - 1.6, 0, yy, 0);
    }
    // Central vertical fin on each face.
    b.block(M.white, 0.6, th, cw + 0.5, 0, y, 0);
    b.block(M.white, cw + 0.5, th, 0.6, 0, y, 0);
    y += th;
    b.block(M.white, cw + 1.4, 0.8, cw + 1.4, 0, y, 0);
    b.block(M.gold, cw + 1.5, 0.2, cw + 1.5, 0, y + 0.3, 0);
    y += 0.8;
    cw *= 0.74;
  }
  if (crown === 'antenna') {
    b.block(M.steel, cw * 0.6, 2.5, cw * 0.6, 0, y, 0);
    b.cyl(M.steel, 0.12, 0.45, 16, 6, 0, y + 2.5, 0);
    b.box(M.blink, 0.6, 0.6, 0.6, 0, y + 18.6, 0);
    b.glow('#ff5050', 3, 0, y + 18.6, 0);
  } else if (crown === 'ring') {
    b.cyl(M.white, cw * 0.45, cw * 0.55, 3, 8, 0, y, 0);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(cw * 0.75, 0.35, 6, 28), M.goldGlow);
    ring.rotation.x = Math.PI / 2;
    const pivot = new THREE.Group();
    pivot.position.y = y + 5;
    pivot.add(ring);
    b.object(pivot);
    b.animate((dt, t) => { ring.rotation.y = Math.sin(t * 0.6) * 0.35; pivot.rotation.y += dt * 0.3; });
    b.box(M.blink, 0.5, 0.5, 0.5, 0, y + 3.3, 0);
  } else {
    // Flat roof with a helipad mark and rooftop plant.
    b.block(M.dark, cw * 0.9, 0.3, cw * 0.9, 0, y, 0);
    b.block(M.goldGlow, cw * 0.5, 0.05, 0.4, 0, y + 0.3, 0);
    b.block(M.steel, 2, 1.6, 3, cw * 0.25, y + 0.3, -cw * 0.25);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.glow('#ff5050', 2, sx * cw * 0.45, y + 0.6, sz * cw * 0.45);
  }
  return y;
}

/** Low, wide residential/office slab with balcony ribs and a roof garden. */
export function habBlock(b, { w = 18, d = 12, h = 18 } = {}) {
  b.block(M.white, w, h, d, 0, 0, 0);
  b.solid(w + 0.2, 4.5, d + 0.2);
  b.solid(w, h - 3.9, d + 1.4, 0, 4.5, 0); // balconies stick out above the ground floor
  // Recessed glass ground floor.
  b.block(M.glassDeep, w + 0.1, 3, d + 0.1, 0, 0, 0);
  b.block(M.cyan, w + 0.2, 0.2, d + 0.2, 0, 3, 0);
  for (let y = 4.5; y < h - 1; y += 3.2) {
    b.box(M.window, w - 2, 1.1, d + 0.1, 0, y + 0.8, 0);       // window strip, long faces
    b.box(M.panel, w - 1, 0.25, d + 1.4, 0, y, 0);              // balcony slab
    b.box(M.glass, w - 1, 0.7, d + 1.3, 0, y + 0.5, 0);         // glass railing
  }
  // Roof garden and plant.
  b.block(M.leaf, w - 3, 0.6, d - 3, 0, h, 0);
  b.block(M.steel, 3, 2, 2.5, w / 2 - 3, h, d / 2 - 2.5);
  for (let i = 0; i < 3; i++) tree(b, -w / 2 + 3 + i * 3, h + 0.6, 0, 0.7);
  b.glow(WARM, 2, -w / 2 + 0.6, h + 0.4, d / 2 - 0.6);
}

function tree(b, x, y, z, s = 1) {
  b.cyl(M.dark, 0.12 * s, 0.18 * s, 1.6 * s, 5, x, y, z);
  b.geo(new THREE.IcosahedronGeometry(1.1 * s, 0), M.leaf, x, y + 2.2 * s, z, x * 1.7, 0, 0, 1, 1.15, 1);
}

/** Hexagonal planter with a stylised tree. */
export function planter(b) {
  b.cyl(M.white, 1.8, 1.6, 1, 6);
  b.solidCyl(1.8, 1);
  b.solidCyl(0.5, 4, 0, 1, 0); // tree trunk and canopy
  b.cyl(M.leaf, 1.6, 1.6, 0.1, 6, 0, 1, 0);
  b.cyl(M.cyan, 1.85, 1.85, 0.12, 6, 0, 0.75, 0);
  tree(b, 0, 1, 0, 1.4);
}

export function streetLamp(b) {
  b.block(M.steel, 0.5, 0.4, 0.5);
  b.block(M.white, 0.22, 6, 0.22, 0, 0.4, 0);
  b.solidCyl(0.3, 6.4);
  b.box(M.white, 0.2, 0.2, 2.2, 0, 6.3, 0.9);
  b.box(M.window, 0.5, 0.15, 1.2, 0, 6.15, 1.6);
  b.glow(WARM, 4, 0, 6, 1.6);
}

/** Security pylon: slim hex post with a cyan scanner ring. */
export function securityPylon(b) {
  b.cyl(M.dark, 0.6, 0.8, 0.6, 6);
  b.solidCyl(0.7, 8);
  b.cyl(M.white, 0.25, 0.35, 7, 6, 0, 0.6, 0);
  b.cyl(M.cyan, 0.55, 0.55, 0.3, 12, 0, 6.4, 0);
  b.cyl(M.gold, 0.1, 0.25, 0.8, 6, 0, 7.6, 0);
  b.glow(CYAN, 3, 0, 6.6, 0);
}

/** Road slab along local Z, centred on the origin, with curbs and lit lane marks. */
export function road(b, len, w = 12) {
  b.block(M.road, w, 0.25, len, 0, 0, 0);
  b.solid(w, 0.25, len);
  for (const sx of [-1, 1]) {
    b.solid(0.6, 0.4, len, sx * (w / 2 - 0.3), 0, 0);
    b.block(M.white, 0.6, 0.4, len, sx * (w / 2 - 0.3), 0, 0);
    b.block(M.cyan, 0.15, 0.06, len, sx * (w / 2 - 1.2), 0.25, 0);
  }
  for (let z = -len / 2 + 2; z < len / 2 - 2; z += 6) b.block(M.window, 0.3, 0.06, 3, 0, 0.25, z);
}

/** Circular plaza paving with a gold inlay ring and a reflecting pool ring. */
export function plaza(b, r = 34) {
  b.cyl(M.paving, r, r, 0.3, 32);
  b.solidCyl(r, 0.3);
  b.solidCyl(r - 3.5, 0.65);
  b.solidCyl(r - 7, 0.7);
  b.cyl(M.goldGlow, r - 1, r - 1, 0.34, 32);
  b.cyl(M.paving, r - 1.4, r - 1.4, 0.38, 32);
  b.cyl(M.white, r - 3.5, r - 3.5, 0.6, 32);
  b.cyl(M.water, r - 4, r - 4, 0.65, 32);
  b.cyl(M.paving, r - 7, r - 7, 0.7, 32);
}

/** The Aurex Core: headquarters megatower at the heart of the city. */
export function aurexCore(b) {
  useBlink(b);
  // Podium.
  b.cyl(M.white, 25, 27, 6, 6, 0, 0, 0, Math.PI / 6);
  b.solidCyl(25.5, 200);
  b.cyl(M.glassDeep, 25.3, 25.3, 3.2, 6, 0, 0.6, 0, Math.PI / 6);
  b.cyl(M.goldGlow, 25.4, 25.4, 0.35, 6, 0, 4.8, 0, Math.PI / 6);
  // Entrances (front and back).
  for (const s of [1, -1]) {
    b.block(M.white, 10, 8, 3, 0, 0, s * 23.5);
    b.solid(10, 8, 3, 0, 0, s * 23.5);
    b.block(M.cyan, 7, 5, 3.2, 0, 0, s * 23.5);
  }
  // Main shaft: tapering hex tiers, each with fins and floor bands.
  const tiers = [[16, 46], [12.5, 40], [9.5, 34], [6.5, 22]];
  let y = 6;
  tiers.forEach(([r, th], i) => {
    // Rotated a twelfth of a turn so a flat face looks down each avenue.
    const H = Math.PI / 6;
    b.cyl(i % 2 ? M.glassDeep : M.glass, r * 0.94, r, th, 6, 0, y, 0, H);
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3 + H;
      b.at(Math.sin(a) * r * 0.97, y, Math.cos(a) * r * 0.97, a, () => b.block(M.white, 1.2, th, 2.2));
    }
    for (let yy = y + 3; yy < y + th - 1; yy += 4) {
      const ry = r - (r * 0.06) * ((yy - y) / th);
      b.cyl(M.window, ry + 0.1, ry + 0.1, 0.35, 6, 0, yy, 0, H);
    }
    y += th;
    b.cyl(M.white, r * 0.94 + 1, r * 0.94 + 1, 1, 6, 0, y, 0, H);
    b.cyl(M.gold, r * 0.94 + 1.1, r * 0.94 + 1.1, 0.25, 6, 0, y + 0.4, 0, H);
    y += 1;
  });
  // Crown: gold needle with a halo ring.
  b.cyl(M.gold, 0.4, 4, 30, 6, 0, y, 0);
  b.box(M.blink, 0.8, 0.8, 0.8, 0, y + 30.4, 0);
  b.glow('#ff5050', 5, 0, y + 30.4, 0);
  const halo = new THREE.Group();
  halo.position.y = y + 8;
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(13, 0.5, 6, 48), M.goldGlow);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(10, 0.3, 6, 48), M.cyan);
  ring1.rotation.x = Math.PI / 2 + 0.15;
  ring2.rotation.x = Math.PI / 2 - 0.25;
  halo.add(ring1, ring2);
  b.object(halo);
  b.animate((dt) => { ring1.rotation.z += dt * 0.15; ring2.rotation.z -= dt * 0.25; });
  // Giant logo screens on two faces.
  const tex = signTexture('AUREX', 'ORDER · PROFIT · TOMORROW', { w: 512, h: 512 * 0.5 });
  for (const s of [1, -1]) {
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(11, 5.5), holoMaterial('#ffffff', 0.95));
    screen.material.map = tex;
    screen.position.set(0, 74, s * 11.4);
    screen.rotation.y = s > 0 ? 0 : Math.PI;
    b.object(screen);
  }
}

/** Holo-projector: a pedestal casting the rotating Aurex mark into the air. */
export function holoEmblem(b, { height = 12, size = 8 } = {}) {
  b.cyl(M.dark, 3, 3.6, 1.2, 6);
  b.solidCyl(3.5, 2);
  b.cyl(M.white, 2.4, 2.8, 0.8, 6, 0, 1.2, 0);
  b.cyl(M.cyan, 1.4, 1.4, 0.2, 12, 0, 2, 0);
  b.glow(CYAN, 6, 0, 2.3, 0);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.6, 1.2, height - 2, 16, 1, true), holoMaterial('#38e1ff', 0.12));
  beam.position.y = 2 + (height - 2) / 2;
  b.object(beam);
  const mark = new THREE.Group();
  mark.position.y = height + size * 0.2;
  const hm = holoMaterial('#ffcf5a', 0.85);
  const bar = (w, h, x, y, rz) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.25), hm);
    m.position.set(x, y, 0);
    m.rotation.z = rz;
    mark.add(m);
  };
  const s = size;
  const legLen = Math.hypot(s * 0.26, s * 0.52);
  const legA = Math.atan2(s * 0.26, s * 0.52);
  bar(s * 0.12, legLen, -s * 0.13, 0, -legA);
  bar(s * 0.12, legLen, s * 0.13, 0, legA);
  bar(s * 0.34, s * 0.07, 0, -s * 0.06, 0);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(s * 0.48, s * 0.045, 4, 40), hm);
  mark.add(ring);
  b.object(mark);
  const baseY = mark.position.y;
  b.animate((dt, t) => {
    mark.rotation.y += dt * 0.8;
    mark.position.y = baseY + Math.sin(t * 1.3) * 0.4;
    hm.opacity = 0.75 + Math.sin(t * 23) * 0.05 + (Math.sin(t * 3.1) > 0.97 ? -0.4 : 0);
  });
}

/** Holographic billboard on two posts. */
export function billboard(b, { title = 'AUREX', sub = 'Order. Profit. Tomorrow.', w = 12, h = 6, y = 7 } = {}) {
  for (const sx of [-1, 1]) {
    b.block(M.steel, 0.5, y + h, 0.5, sx * (w / 2 + 0.3), 0, 0);
    b.solid(0.6, y + h, 0.6, sx * (w / 2 + 0.3), 0, 0);
    b.box(M.cyan, 0.15, h, 0.6, sx * (w / 2 + 0.3), y + h / 2, 0);
  }
  b.box(M.white, w + 1.2, 0.4, 0.6, 0, y - 0.2, 0);
  b.box(M.white, w + 1.2, 0.4, 0.6, 0, y + h + 0.2, 0);
  const m = holoMaterial('#ffffff', 0.9);
  m.map = signTexture(title, sub);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  panel.position.y = y + h / 2;
  b.object(panel);
  const seed = Math.random() * 10;
  b.animate((dt, t) => {
    m.opacity = 0.85 + Math.sin(t * 31 + seed) * 0.05 - (Math.sin(t * 0.7 + seed) > 0.985 ? 0.6 : 0);
  });
}

/** City wall section along local X (length len), outside towards +Z. */
export function wallSegment(b, len, { h = 14, t = 3 } = {}) {
  b.block(M.panel, len, 1.5, t + 2, 0, 0, 0);
  b.solid(len, h + 1.2, t + 2);
  b.block(M.white, len, h, t, 0, 0, 0);
  b.box(M.cyan, len, 0.35, t + 0.1, 0, h * 0.72, 0);
  b.block(M.panel, len, 1.2, t + 1, 0, h, 0);
  b.block(M.gold, len, 0.15, t + 1.05, 0, h + 0.5, 0);
  // Buttresses outside, light pods inside.
  const n = Math.max(1, Math.round(len / 12));
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + (i + 0.5) * (len / n);
    b.block(M.panel, 2, h * 0.8, 2.5, x, 0, t / 2 + 1);
    b.solid(2, h * 0.8 + 1.5, 3.2, x, 0, t / 2 + 1.4);
    b.box(M.white, 2, 2, 3.5, x, h * 0.8, t / 2 + 0.8, 0, -0.5);
    b.box(M.window, 1.2, 0.5, 0.3, x, h - 2, -t / 2 - 0.1);
    b.glow(CYAN, 3, x, h - 2, -t / 2 - 0.4);
  }
}

/** Checkpoint gate: twin pylons, an arch with the city's name and a sweeping scan plane. */
export function gate(b, { width = 18, name = 'AUREX PRIME' } = {}) {
  useBlink(b);
  const h = 22;
  for (const sx of [-1, 1]) {
    const x = sx * (width / 2 + 3);
    b.block(M.white, 6, h, 7, x, 0, 0);
    b.solid(6, h + 3, 7, x, 0, 0);
    b.block(M.glassDeep, 6.1, h - 6, 3, x, 3, 0);
    b.block(M.gold, 6.4, 0.4, 7.4, x, h - 2, 0);
    b.block(M.panel, 4, 3, 5, x, h, 0);
    b.box(M.blink, 0.6, 0.6, 0.6, x, h + 3.4, 0);
    b.box(M.cyan, 0.3, h - 4, 7.1, x - sx * 3, h / 2, 0); // inner edge light
  }
  b.box(M.white, width + 12, 3, 5, 0, h - 1.5, 0);
  b.box(M.cyan, width, 0.3, 5.2, 0, h - 3, 0);
  b.box(M.road, width, 0.3, 7, 0, 0.15, 0);
  b.solid(width, 0.3, 7);
  // Name plates on both faces.
  const tex = signTexture(name, null, { w: 512, h: 96, mark: false });
  for (const s of [1, -1]) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(width + 4, (width + 4) * 96 / 512), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    sign.position.set(0, h - 1.5, s * 2.55);
    if (s < 0) sign.rotation.y = Math.PI;
    b.object(sign);
  }
  b.at(width / 2 + 10, 0, -6, 0, () => b.kitCluster('aurexGate'));   // Q.10: a guard post inside the gate (lockers, a desk)
  // Scanner plane sweeping up and down the gateway.
  const scan = new THREE.Mesh(new THREE.PlaneGeometry(width, 0.5), holoMaterial('#38e1ff', 0.5));
  scan.rotation.x = -Math.PI / 2;
  b.object(scan);
  const base = scan.position.y;
  b.animate((dt, t) => { scan.position.y = base + 1 + (Math.sin(t * 1.4) * 0.5 + 0.5) * (h - 6); });
}

/** Elevated hex landing pad, optionally with a parked shuttle. */
export function landingPad(b, { shuttle: withShuttle = true } = {}) {
  const y = 9, r = 10;
  for (let k = 0; k < 3; k++) {
    const a = k * Math.PI * 2 / 3 + Math.PI / 6;
    b.cyl(M.panel, 1.2, 1.6, y, 6, Math.sin(a) * r * 0.55, 0, Math.cos(a) * r * 0.55);
    b.solidCyl(1.6, y - 1.2, Math.sin(a) * r * 0.55, 0, Math.cos(a) * r * 0.55);
  }
  b.cyl(M.white, 2, 2.4, y, 6);
  b.solidCyl(2.4, y - 1.2);
  // Deck: an exact hexagon (three overlapping rectangles), flat face towards the ramp.
  // Walk under it, or up the ramp onto it.
  const apo = r * Math.cos(Math.PI / 6);
  for (let k = 0; k < 3; k++) b.solid(r, 1.35, 2 * apo, 0, y - 1.2, 0, k * Math.PI / 3);
  b.cyl(M.white, r, r - 1.5, 1.2, 6, 0, y - 1.2, 0, Math.PI / 6);
  b.cyl(M.dark, r - 0.6, r - 0.6, 0.15, 6, 0, y, 0, Math.PI / 6);
  // Gold landing ring and H-free corporate marking: a chevron.
  const ring = new THREE.RingGeometry(r * 0.55, r * 0.62, 6, 1).rotateX(-Math.PI / 2).rotateY(Math.PI / 6);
  b.geo(ring, M.goldGlow, 0, y + 0.18, 0);
  b.box(M.goldGlow, 0.8, 0.05, 5, -1.3, y + 0.18, 0, 0.45);
  b.box(M.goldGlow, 0.8, 0.05, 5, 1.3, y + 0.18, 0, -0.45);
  for (let k = 0; k < 6; k++) {
    const a = k * Math.PI / 3;
    b.glow(CYAN, 3, Math.sin(a) * (r - 0.8), y + 0.3, Math.cos(a) * (r - 0.8));
    b.box(M.cyan, 0.6, 0.3, 0.6, Math.sin(a) * (r - 0.8), y + 0.15, Math.cos(a) * (r - 0.8));
  }
  // Stair ramp down to the ground.
  // Ramp from the ground up to the deck's front edge.
  // Gentle enough that even the widest body can step from its top onto the deck.
  const z0 = r + 10, z1 = r * Math.cos(Math.PI / 6), rise = y + 0.15, run = z0 - z1;
  const len = Math.hypot(run, rise), tilt = Math.atan2(rise, run);
  b.box(M.panel, 2.6, 0.4, len, 0, rise / 2 - 0.2, (z0 + z1) / 2, 0, tilt);
  for (const sx of [-1, 1]) b.box(M.cyan, 0.12, 0.12, len, sx * 1.3, rise / 2 + 0.9, (z0 + z1) / 2, 0, tilt);
  b.ramp(2.6, run, rise, 0, 0, 0, (z0 + z1) / 2);
  if (withShuttle) b.at(0, y + 0.15, 0, 0.5, () => shuttle(b));
  b.at(5.5, 0, r + 5, 0, () => b.kitCluster('aurexPad'));   // Q.10: freight stacked beside the ramp
}

/** Sleek corporate shuttle (about 11 units long), nose to +Z. */
export function shuttle(b) {
  b.solid(3.4, 4.2, 12.6, 0, 0, 1.1);       // fuselage, nose to tail fins
  b.solid(12.4, 1.4, 3.6, 0, 0.9, -1.8);    // wings
  // Landing struts.
  for (const [x, z] of [[-1.6, 2.5], [1.6, 2.5], [0, -3.5]]) b.block(M.dark, 0.25, 1, 0.25, x, 0, z);
  b.box(M.white, 3.2, 2, 8, 0, 2, 0);                              // fuselage
  b.box(M.panel, 2.6, 0.6, 8.2, 0, 3.1, -0.2);                     // spine
  b.geo(new THREE.CylinderGeometry(0, 1.6, 3.6, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.7), M.white, 0, 2, 5.8, 0, Math.PI / 2);
  b.box(M.glassDeep, 2.2, 0.8, 1.8, 0, 2.8, 3.4, 0, -0.3);         // cockpit
  for (const s of [-1, 1]) {
    b.box(M.white, 5, 0.3, 3.4, s * 3.6, 1.6, -1.6, s * 0.35);     // swept wings
    b.box(M.gold, 0.3, 0.32, 3.4, s * 6, 1.6, -2.4, s * 0.35);
    b.box(M.white, 0.25, 2.2, 2, s * 1, 3.8, -3.2, 0, -0.35);     // twin tail fins
    b.cyl(M.steel, 0.7, 0.8, 1.6, 8, s * 1, 1.8, -4.3, 0, Math.PI / 2);
    b.cyl(M.cyan, 0.55, 0.55, 0.1, 8, s * 1, 1.8, -4.35, 0, -Math.PI / 2);
    b.glow(CYAN, 3, s * 1, 1.8, -4.6);
  }
  b.box(M.goldGlow, 3.3, 0.15, 6, 0, 2.3, 0.2);                    // livery stripe
}

/** Skybridge between two points (tower faces) at the given height. */
export function skybridge(b, a, c, y) {
  b.beam(M.glass, [a[0], y + 1.3, a[1]], [c[0], y + 1.3, c[1]], 2.6);
  b.beam(M.white, [a[0], y - 0.1, a[1]], [c[0], y - 0.1, c[1]], 3.2);
  b.beam(M.cyan, [a[0], y + 2.7, a[1]], [c[0], y + 2.7, c[1]], 0.3);
}

/** Patrol drone that circles its placement point. */
export function patrolDrone(b, { radius = 30, height = 30, speed = 0.3, phase = 0 } = {}) {
  const pivot = new THREE.Group();
  const drone = new THREE.Group();
  pivot.add(drone);
  drone.position.set(radius, height, 0);
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); drone.add(o); return o; };
  add(new THREE.BoxGeometry(1.4, 0.6, 2), M.white, 0, 0, 0);
  add(new THREE.BoxGeometry(0.8, 0.3, 0.3), M.cyan, 0, -0.1, 1.02);
  for (const [x, z] of [[-1.2, 1], [1.2, 1], [-1.2, -1], [1.2, -1]]) {
    add(new THREE.CylinderGeometry(0.6, 0.6, 0.08, 10), M.dark, x, 0.25, z);
  }
  const lamp = add(new THREE.BoxGeometry(0.3, 0.3, 0.3), M.blink, 0, 0.4, -0.8);
  lamp.castShadow = false;
  // Search cone.
  const cone = add(new THREE.ConeGeometry(4, height * 0.9, 16, 1, true), holoMaterial('#7fefff', 0.06), 0, -height * 0.45, 0);
  cone.renderOrder = 1;
  drone.traverse((o) => { if (o.isMesh && o !== cone) o.castShadow = true; });
  b.object(pivot);
  pivot.rotation.y = phase;
  b.animate((dt, t) => {
    pivot.rotation.y += dt * speed;
    drone.position.y = height + Math.sin(t * 1.7 + phase) * 0.6;
    drone.rotation.y = Math.PI; // nose along the direction of travel
    drone.rotation.z = Math.sin(t * 1.1 + phase) * 0.06;
  });
}

// ------------------------------------------------------------------ city layout

/** Builds the whole of Aurex Prime around (0, 0, 0). Returns the finished builder output. */
export function buildAurexPrime() {
  const b = new Builder();
  const rng = mulberry32(0xa0e1);
  const R = 140;                // wall apothem
  const ROAD_W = 12;

  plaza(b, 36);
  aurexCore(b);
  for (let k = 0; k < 12; k++) {
    const a = (k + 0.5) * Math.PI / 6;
    b.at(Math.sin(a) * 31.5, 0.7, Math.cos(a) * 31.5, a, () => planter(b));
  }

  // Four avenues from the plaza to the gates, lined with lamps; holo-emblem roundabouts.
  for (let k = 0; k < 4; k++) {
    b.at(0, 0, 0, k * Math.PI / 2, () => {
      b.at(0, 0, 36 + (R - 36) / 2, 0, () => road(b, R - 36, ROAD_W));
      for (let z = 44; z < R - 8; z += 14) {
        b.at(-ROAD_W / 2 - 1.2, 0, z, Math.PI / 2, () => streetLamp(b));
        b.at(ROAD_W / 2 + 1.2, 0, z + 7, -Math.PI / 2, () => streetLamp(b));
      }
      if (k % 2 === 0) b.at(0, 0.25, 62, 0, () => holoEmblem(b, { height: 10, size: 7 }));
    });
  }

  // Octagonal wall with a gate on each avenue.
  const seg = 2 * R * Math.tan(Math.PI / 8);
  const GATE = 22;
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4;
    b.at(Math.sin(a) * R, 0, Math.cos(a) * R, a, () => {
      if (k % 2 === 0) {
        const side = (seg - GATE - 8) / 2 + 1.2;
        for (const s of [-1, 1]) b.at(s * (GATE / 2 + 4 + side / 2), 0, 0, 0, () => wallSegment(b, side));
        gate(b, { width: GATE - 4 });
      } else {
        wallSegment(b, seg + 2.4);
      }
      for (const s of [-1, 1]) b.at(s * seg * 0.3, 0, -6, 0, () => securityPylon(b));
    });
  }

  // City blocks on a grid, tallest near the core. Landing pads fill the east-north quadrant.
  const towers = [];
  const CELL = 22, OFF = 18;
  for (let gx = -5; gx <= 4; gx++) {
    for (let gz = -5; gz <= 4; gz++) {
      const x = gx >= 0 ? OFF + gx * CELL : -OFF + (gx + 1) * CELL;
      const z = gz >= 0 ? OFF + gz * CELL : -OFF + (gz + 1) * CELL;
      const r = Math.hypot(x, z);
      if (r < 44 || r > 118) continue;
      const ry = Math.floor(rng() * 4) * Math.PI / 2;
      const pick = rng();
      if (x > 0 && z < 0 && r > 70 && (gx + gz) % 2 === 0) {
        b.at(x, 0, z, ry, () => landingPad(b, { shuttle: pick < 0.65 }));
      } else if (x > 0 && z < 0 && r > 70) {
        b.at(x, 0, z, 0, () => { for (let i = 0; i < 4; i++) b.at((i % 2 - 0.5) * 9, 0, (Math.floor(i / 2) - 0.5) * 9, 0, () => planter(b)); });
      } else if (r < 75 || (r < 100 && pick < 0.55)) {
        const near = 1 - (r - 44) / 74;
        const h = Math.round(38 + near * 70 + rng() * 22);
        const w = 11 + Math.round(rng() * 4);
        const crown = ['antenna', 'ring', 'flat'][Math.floor(rng() * 3)];
        b.at(x, 0, z, ry, () => spireTower(b, { w, h, tiers: h > 70 ? 3 : 2, crown }));
        towers.push({ x, z, h, w });
      } else if (pick < 0.9) {
        b.at(x, 0, z, ry, () => habBlock(b, { w: 17, d: 11, h: 12 + Math.round(rng() * 4) * 3.2 }));
      } else {
        b.at(x, 0, z, ry, () => {
          for (let i = 0; i < 4; i++) b.at((i % 2 - 0.5) * 8, 0, (Math.floor(i / 2) - 0.5) * 8, 0, () => planter(b));
          billboard(b, { title: 'AUREX', sub: ADS[Math.floor(rng() * ADS.length)], y: 5 });
        });
      }
    }
  }

  // Skybridges between neighbouring towers.
  for (let i = 0; i < towers.length; i++) {
    for (let j = i + 1; j < towers.length; j++) {
      const A = towers[i], B = towers[j];
      if (Math.hypot(A.x - B.x, A.z - B.z) !== CELL || rng() < 0.4) continue;
      const y = Math.min(A.h, B.h) * (0.3 + rng() * 0.15);
      const dx = Math.sign(B.x - A.x), dz = Math.sign(B.z - A.z);
      skybridge(b, [A.x + dx * A.w / 2, A.z + dz * A.w / 2], [B.x - dx * B.w / 2, B.z - dz * B.w / 2], y);
    }
  }

  // Billboards facing the plaza on the diagonals.
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2;
    b.at(Math.sin(a) * 36, 0, Math.cos(a) * 36, a + Math.PI, () => billboard(b, { sub: ADS[k], w: 10, h: 5, y: 6 }));
  }

  for (let i = 0; i < 7; i++) {
    patrolDrone(b, { radius: 45 + rng() * 75, height: 22 + rng() * 35, speed: (rng() < 0.5 ? -1 : 1) * (0.08 + rng() * 0.08), phase: rng() * 6.28 });
  }
  return b.build();
}

const ADS = [
  'Order. Profit. Tomorrow.',
  'Hab units now leasing',
  'Report Unbound activity',
  'Compliance is comfort',
  'Your future, licensed',
  'Join Aurex Security',
];

/** Single assets for the gallery: name -> draw(b). */
export const AUREX_ASSETS = {
  'Aurex Core (HQ)': (b) => aurexCore(b),
  'Spire tower · antenna': (b) => spireTower(b, { h: 80, crown: 'antenna' }),
  'Spire tower · ring': (b) => spireTower(b, { h: 60, tiers: 2, crown: 'ring' }),
  'Hab block': (b) => habBlock(b),
  'Landing pad + shuttle': (b) => landingPad(b),
  'Shuttle': (b) => shuttle(b),
  'Gate': (b) => gate(b),
  'Wall segment': (b) => wallSegment(b, 30),
  'Holo emblem': (b) => holoEmblem(b),
  'Billboard': (b) => billboard(b),
  'Patrol drone': (b) => patrolDrone(b, { radius: 0, height: 4 }),
  'Security pylon': (b) => securityPylon(b),
  'Street lamp': (b) => streetLamp(b),
  'Planter': (b) => planter(b),
};
