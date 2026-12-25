// Structure models for both factions, plus their life on screen: rising while under
// construction, turret heads tracking targets, health bars, and burning when badly hurt.
//
// Every model fits the footprint its type declares in shared/game/data.js (the solids the
// simulation uses), faces +Z and stands on y = 0. V.2e-a made them authored kits:
//   Aurex Consortium: clean chamfered planes, vertical spires, strict symmetry, gold trim, cyan light.
//   The Unbound: asymmetric lean-tos, exposed frames, patched panels, banners, rust, ember light.
// Both reuse the materials of the faction capitals, whose procedural trim and wear (panel seams, base
// dirt, edge highlights; structure-trim.js) therefore shows here too. Team colour lives on emissive
// trim, decals and banners only. Presets: quality.js `kitDetail` (greebles and decals) and `trimDetail`.

import * as THREE from 'three';
import { Builder, glowMat, canvasTexture } from './cities/kit.js';
import { M as AM, drawAurexMark } from './cities/aurex.js';
import { M as UM, container, barrel, crate, burnBarrel, drawUnboundMark } from './cities/unbound.js';
import { STRUCTURES, TEAMS } from '../../shared/game/data.js';
import { getQuality } from './quality.js';

const CYAN = '#7fefff', WARM = '#ffb060', FIRE = '#ff7a2a';
const fluxMat = glowMat('#5dffc8', 2.2);
const fluxColor = '#5dffc8';
const PI = Math.PI;
const BOXES = [0, 1, 6]; // container colours the Unbound structures use (three materials keep the draw calls down)

// ------------------------------------------------------------------ kit helpers

const DECAL_COLOR = { aurex: '#ffcf5a', unbound: '#ff6a3d' }; // the team accent: decals are one of the two places it appears
const decalMats = {};

/** Atlas of one faction's decals: cell 0 the mark, cell 1 three chevrons. One shared material per faction. */
function decalMat(faction) {
  if (decalMats[faction]) return decalMats[faction];
  const col = DECAL_COLOR[faction];
  const map = canvasTexture(256, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    if (faction === 'aurex') drawAurexMark(ctx, 64, 64, 118, col); else drawUnboundMark(ctx, 64, 64, 118, col);
    ctx.fillStyle = col;
    for (let k = 0; k < 3; k++) {
      const x0 = 142 + k * 36, y0 = 26;
      ctx.beginPath();
      ctx.moveTo(x0, y0); ctx.lineTo(x0 + 22, y0 + 38); ctx.lineTo(x0, y0 + 76);
      ctx.lineTo(x0 + 14, y0 + 76); ctx.lineTo(x0 + 36, y0 + 38); ctx.lineTo(x0 + 14, y0);
      ctx.closePath();
      ctx.fill();
    }
  });
  decalMats[faction] = new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  return decalMats[faction];
}

/** Flat decal quad (cell 0 mark, 1 chevrons) facing +Z at the current origin; skipped when the preset's kitDetail is 0. */
function decal(b, faction, cell, w, h, x, y, z, ry = 0) {
  if (!b.full) return;
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.5 + cell * 0.5);
  b.geo(g, decalMat(faction), x, y, z, ry);
}

/** Tapering vertical spire (4-sided) standing on y. */
const spire = (b, mat, r, h, x, y, z, seg = 4) => b.cyl(mat, 0.035, r, h, seg, x, y, z, PI / 4);

/** Plate patch stuck on a surface facing +Z (Unbound): a different alloy, slightly proud of the wall. */
function patch(b, mat, w, h, x, y, z, ry = 0, rz = 0) {
  if (!b.full) return;
  b.box(mat, w, h, 0.09, x, y, z, ry, 0, rz);
}

/** Lean-to sheet roof: a slab tilted about z, sloping down toward +x when tilt > 0. */
function leanTo(b, mat, w, d, x, y, z, tilt, ry = 0) {
  b.box(mat, w, 0.16, d, x, y, z, ry, 0, tilt);
}

/** Static scrap banner on a pole: dark cloth, ember stripe and the Unbound mark. Faces +Z when ry = 0. */
function flag(b, x, z, h, ry = 0, w = 1.6, len = 2.6) {
  b.cyl(UM.scrap, 0.06, 0.1, h, 5, x, 0, z);
  b.at(x, h - len - 0.2, z, ry, () => {
    b.beam(UM.scrap, [-w / 2 - 0.1, len + 0.15, 0], [w / 2 + 0.1, len + 0.15, 0], 0.07);
    b.box(UM.dark, w, len, 0.05, 0, len / 2, 0.05);
    b.box(UM.paint, w, 0.22, 0.07, 0, len - 0.2, 0.06);
    b.box(UM.dark, w * 0.45, 0.55, 0.05, w * 0.27, -0.2, 0.05, 0, 0, 0.35); // torn lower corner
    decal(b, 'unbound', 0, w * 0.85, w * 0.425, 0, len * 0.5, 0.09);
  });
}

/** X-brace between two vertical posts at (x, z) points a and c (exposed frame). */
function xBrace(b, mat, a, c, y0, y1, t = 0.1) {
  b.beam(mat, [a[0], y0, a[1]], [c[0], y1, c[1]], t);
  b.beam(mat, [a[0], y1, a[1]], [c[0], y0, c[1]], t);
}

// ------------------------------------------------------------------ Aurex Consortium

const AUREX = {
  stronghold(b) {
    // Chamfered plinth and glass body, four spired corner pillars, a hex spire with vertical fins and a halo.
    b.chamfer(AM.white, 20, 3, 20, 0, 0, 0, 0.45);
    b.chamfer(AM.glassDeep, 18.6, 6.4, 18.6, 0, 2.9, 0, 0.35);
    b.chamfer(AM.white, 20.4, 3, 20.4, 0, 9, 0, 0.4);
    b.block(AM.gold, 20.5, 0.4, 20.5, 0, 11.7, 0);
    b.box(AM.cyan, 20.4, 0.3, 20.4, 0, 6, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b.chamfer(AM.white, 2.4, 12.4, 2.4, sx * 8.8, 0, sz * 8.8, 0.3);
      b.box(AM.cyan, 0.1, 9.4, 0.5, sx * 10.0, 6.2, sz * 8.8);
      b.box(AM.cyan, 0.5, 9.4, 0.1, sx * 8.8, 6.2, sz * 10.0);
      spire(b, AM.white, 0.8, 6.5, sx * 8.8, 12.4, sz * 8.8);
      b.cyl(AM.gold, 0.03, 0.14, 1.1, 4, sx * 8.8, 18.9, sz * 8.8, PI / 4);
    }
    // Entrance on +Z: dark door, cyan frame, steps and the gold mark above it.
    b.block(AM.dark, 6.4, 3.5, 0.3, 0, 0, 10.0);
    b.box(AM.cyan, 6.8, 0.2, 0.34, 0, 3.7, 10.02);
    for (const sx of [-1, 1]) b.box(AM.cyan, 0.2, 3.6, 0.34, sx * 3.3, 1.9, 10.02);
    b.block(AM.white, 9, 0.35, 0.9, 0, 0, 10.4);
    decal(b, 'aurex', 0, 3.2, 3.2, 0, 10.4, 10.22);
    decal(b, 'aurex', 1, 2.6, 1.3, -7, 10.4, 10.22);
    decal(b, 'aurex', 1, 2.6, 1.3, 7, 10.4, 10.22);
    b.glow(CYAN, 2.5, 0, 2.5, 10.6);
    let y = 12;
    for (const [r, h] of [[5.5, 8], [4.6, 6], [3.6, 3]]) {
      b.cyl(AM.glass, r * 0.95, r, h, 6, 0, y, 0, PI / 6);
      for (let yy = y + 1.5; yy < y + h - 0.5; yy += 2.2) b.cyl(AM.window, r * 0.99, r * 0.99, 0.3, 6, 0, yy, 0, PI / 6);
      y += h;
      b.cyl(AM.white, r + 0.5, r + 0.5, 0.6, 6, 0, y, 0, PI / 6);
      y += 0.6;
    }
    // Four vertical fins hugging the spire, each with a cyan seam.
    for (let k = 0; k < 4; k++) {
      b.at(0, 0, 0, k * PI / 2, () => {
        b.chamfer(AM.white, 0.55, 13, 1.5, 0, 12.4, 5.3, 0.16);
        b.box(AM.cyan, 0.12, 11, 0.12, 0, 18.4, 6.1);
        b.cyl(AM.gold, 0.02, 0.2, 1.2, 4, 0, 25.2, 5.3, PI / 4);
      });
    }
    b.cyl(AM.gold, 0.3, 1.6, 9, 6, 0, y, 0);
    b.box(AM.blink, 0.6, 0.6, 0.6, 0, y + 9.3, 0);
    b.glow('#ff5050', 4, 0, y + 9.3, 0);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(7, 0.35, 6, 40), AM.goldGlow);
    halo.rotation.x = PI / 2 + 0.15;
    halo.position.y = y - 2;
    b.object(halo);
    b.animate((dt) => { halo.rotation.z += dt * 0.25; });
  },
  extractor(b) {
    b.chamfer(AM.panel, 7, 1, 7, 0, 0, 0, 0.3);
    b.chamfer(AM.white, 6, 3.7, 6, 0, 0.9, 0, 0.35);
    b.box(AM.cyan, 6.1, 0.22, 6.1, 0, 3.3, 0);
    b.box(AM.gold, 6.15, 0.14, 6.15, 0, 4.6, 0);
    b.cyl(AM.glass, 1.8, 2.4, 1.5, 12, 0, 4.6, 0);
    b.cyl(fluxMat, 0.6, 0.6, 1.4, 8, 0, 4.6, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      spire(b, AM.steel, 0.32, 1.8, sx * 2.6, 4.6, sz * 2.6);
      b.cyl(AM.gold, 0.02, 0.1, 0.5, 4, sx * 2.6, 6.3, sz * 2.6, PI / 4);
    }
    decal(b, 'aurex', 0, 1.7, 1.7, 0, 2.1, 3.02);
    b.glow(fluxColor, 5, 0, 5.4, 0);
  },
  armory(b) {
    b.chamfer(AM.white, 11.6, 6.2, 8.6, 0, 0, 0, 0.4);
    b.block(AM.glassDeep, 11.7, 1.5, 8.7, 0, 3.7, 0);
    b.chamfer(AM.white, 12, 0.9, 9, 0, 6.1, 0, 0.3);
    b.block(AM.gold, 12, 0.18, 9, 0, 7.0, 0);
    b.chamfer(AM.panel, 3.6, 1.2, 3.6, 0, 7.18, 0, 0.3);
    spire(b, AM.white, 0.55, 3.6, 0, 8.38, 0);
    b.cyl(AM.gold, 0.02, 0.13, 0.9, 4, 0, 11.9, 0, PI / 4);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) spire(b, AM.steel, 0.28, 2.1, sx * 5.4, 7.18, sz * 3.6);
    b.block(AM.dark, 5, 3.7, 0.3, 0, 0, 4.3);
    b.box(AM.cyan, 5.4, 0.2, 0.34, 0, 3.85, 4.32);
    for (const sx of [-1, 1]) b.box(AM.cyan, 0.2, 3.8, 0.34, sx * 2.6, 1.9, 4.32);
    decal(b, 'aurex', 1, 2.2, 1.1, -4.2, 2.4, 4.32);
    decal(b, 'aurex', 1, 2.2, 1.1, 4.2, 2.4, 4.32);
    decal(b, 'aurex', 0, 1.6, 1.6, 0, 5.3, 4.37);
    b.glow(CYAN, 3, 0, 4.4, 5);
  },
  nanolab(b) {
    b.cyl(AM.panel, 4.95, 5, 0.8, 12);
    b.cyl(AM.white, 4.6, 4.9, 2.3, 12, 0, 0.8, 0);
    b.cyl(AM.cyan, 4.95, 4.95, 0.22, 12, 0, 2.3, 0);
    b.cyl(AM.gold, 4.7, 4.7, 0.14, 12, 0, 3.1, 0);
    b.geo(new THREE.SphereGeometry(4.4, 16, 8, 0, PI * 2, 0, PI / 2), AM.glass, 0, 3.1, 0, 0, 0, 0, 1, 1.25, 1);
    // Three vertical spires around the dome, a taller mast in the middle.
    for (let k = 0; k < 3; k++) {
      const a = k * PI * 2 / 3;
      spire(b, AM.white, 0.42, 7, Math.sin(a) * 4.1, 2.4, Math.cos(a) * 4.1);
      b.cyl(AM.gold, 0.02, 0.1, 0.8, 4, Math.sin(a) * 4.1, 9.3, Math.cos(a) * 4.1, PI / 4);
      b.box(AM.cyan, 0.1, 3, 0.1, Math.sin(a) * 4.1, 4.5, Math.cos(a) * 4.1);
    }
    b.cyl(AM.steel, 0.2, 0.3, 3, 6, 0, 8.5, 0);
    b.box(AM.blink, 0.4, 0.4, 0.4, 0, 11.6, 0);
    decal(b, 'aurex', 0, 1.7, 1.7, 0, 1.5, 4.93);
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 0), glowMat('#7fefff', 2.5));
    core.position.y = 5.2;
    b.object(core);
    b.animate((dt, t) => { core.rotation.y += dt; core.rotation.x += dt * 0.6; core.position.y = 5.2 + Math.sin(t * 1.5) * 0.3; });
    b.glow(CYAN, 7, 0, 5.2, 0);
  },
  works(b) { // §17.21 Machine Works: a long assembly bay with a roll-up gate, a gantry crane over the roof and a unit cradle inside
    b.chamfer(AM.panel, 11.2, 0.5, 9.2, 0, 0, 0, 0.3);
    b.chamfer(AM.white, 10.2, 4.2, 7.4, 0, 0.5, -0.6, 0.4);
    b.box(AM.cyan, 10.3, 0.18, 7.5, 0, 3.6, -0.6);
    b.block(AM.dark, 5.4, 3.4, 0.3, 0, 0.5, 3.0);            // the gate at the front
    b.box(AM.goldGlow, 5.8, 0.25, 0.4, 0, 4.0, 3.1);
    for (let x = -2; x <= 2; x += 2) b.block(AM.gold, 0.2, 3.4, 0.35, x, 0.5, 3.05);
    b.chamfer(AM.panel, 6, 0.9, 5, 0, 4.7, -0.8, 0.3);        // the raised roof light
    b.box(AM.glass, 5, 0.3, 4, 0, 5.6, -0.8);
    for (const sx of [-1, 1]) {
      b.chamfer(AM.white, 0.8, 6.4, 0.8, sx * 5, 0, 3.6, 0.15); // the gantry's legs
      b.chamfer(AM.white, 0.8, 6.4, 0.8, sx * 5, 0, -4, 0.15);
      b.box(AM.steel, 0.5, 0.5, 8, sx * 5, 6.5, -0.2);
      decal(b, 'aurex', 1, 2, 1, sx * 3.9, 2.2, 3.13);
    }
    b.box(AM.gold, 10.4, 0.45, 0.7, 0, 6.8, 1.2);              // the crane bridge
    b.block(AM.dark, 0.9, 0.7, 0.9, 0, 6.0, 1.2);
    decal(b, 'aurex', 0, 1.5, 1.5, 0, 5.15, 1.72);
    b.glow(CYAN, 3, 0, 5.8, 1.2);
  },
  siege(b) {
    b.chamfer(AM.panel, 13.6, 4.2, 9.6, 0, 0, 0, 0.4);
    b.box(AM.cyan, 13.7, 0.22, 9.7, 0, 3.2, 0);
    b.chamfer(AM.white, 12, 3.2, 8.2, 0, 4.1, 0, 0.35);
    b.geo(new THREE.CylinderGeometry(4.3, 4.3, 12, 12, 1, false, 0, PI).rotateZ(PI / 2).rotateY(PI / 2), AM.white, 0, 7.3, 0);
    b.block(AM.dark, 8, 5.2, 0.3, 0, 0, 4.8);
    b.box(AM.goldGlow, 8.2, 0.3, 0.4, 0, 5.3, 4.9);
    for (let x = -3; x <= 3; x += 2) b.block(AM.gold, 0.3, 5.2, 0.35, x, 0, 4.95);
    decal(b, 'aurex', 0, 2, 2, 0, 6.6, 4.62);
    decal(b, 'aurex', 1, 2.6, 1.3, -5.6, 2, 4.82);
    decal(b, 'aurex', 1, 2.6, 1.3, 5.6, 2, 4.82);
    // Twin vertical spires and a bridge between them at the back (the foundry's gantry).
    for (const sx of [-1, 1]) {
      b.chamfer(AM.white, 1.2, 8.5, 1.2, sx * 6.2, 0, -3.8, 0.2);
      spire(b, AM.steel, 0.5, 5, sx * 6.2, 8.5, -3.8);
      b.box(AM.cyan, 0.1, 6.5, 0.1, sx * 6.2, 5, -3.1);
    }
    b.box(AM.steel, 12.4, 0.5, 0.5, 0, 10.6, -3.8);
    b.glow(CYAN, 3, -6, 6, 5.2);
  },
  beacon(b) {
    b.cyl(AM.dark, 1.5, 1.8, 0.6, 6);
    b.cyl(AM.white, 0.3, 0.55, 6.4, 6, 0, 0.6, 0);
    for (let k = 0; k < 3; k++) b.at(0, 0, 0, k * PI * 2 / 3, () => b.chamfer(AM.white, 0.16, 4.6, 0.9, 0, 0.8, 0.7, 0.05));
    b.cyl(AM.cyan, 0.6, 0.6, 0.28, 12, 0, 6.5, 0);
    spire(b, AM.gold, 0.28, 1.9, 0, 6.8, 0, 6);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.12, 6, 24), AM.goldGlow);
    ring.position.y = 8.6;
    b.object(ring);
    b.animate((dt, t) => { ring.rotation.x = Math.sin(t) * 0.6; ring.rotation.y += dt * 1.5; ring.position.y = 8.6 + Math.sin(t * 2) * 0.25; });
    b.glow('#ffcf5a', 6, 0, 8.6, 0);
  },
  sentry(b, v) {
    b.cyl(AM.dark, 1.5, 1.6, 0.6, 8);
    b.cyl(AM.white, 0.6, 0.9, 2, 8, 0, 0.6, 0);
    b.cyl(AM.gold, 0.95, 0.95, 0.12, 8, 0, 1.4, 0);
    for (const sx of [-1, 1]) b.chamfer(AM.white, 0.2, 1.3, 0.8, sx * 0.9, 0.5, 0.2, 0.06);
    v.head = turretHead('aurex', AM.white, AM.steel, AM.cyan, 2.8, 0.6, 1.6, 1);
    b.object(v.head);
  },
  cannon(b, v) {
    b.chamfer(AM.panel, 4.8, 1, 4.8, 0, 0, 0, 0.3);
    b.cyl(AM.white, 1.4, 1.8, 2.6, 8, 0, 1, 0);
    b.cyl(AM.gold, 1.85, 1.85, 0.2, 8, 0, 3.3, 0);
    for (const sx of [-1, 1]) b.chamfer(AM.white, 0.4, 2.2, 1.2, sx * 1.9, 0.9, 0, 0.1);
    decal(b, 'aurex', 0, 1.1, 1.1, 0, 2.2, 1.85);
    v.head = turretHead('aurex', AM.white, AM.dark, AM.goldGlow, 4, 1.3, 3.2, 2);
    b.object(v.head);
  },
  wall(b) {
    b.chamfer(AM.panel, 10, 0.8, 1.6, 0, 0, 0, 0.2);
    b.chamfer(AM.white, 9.8, 4.2, 1.1, 0, 0.4, 0, 0.22);
    b.box(AM.cyan, 9.9, 0.25, 1.2, 0, 3.2, 0);
    b.block(AM.gold, 10, 0.2, 1.3, 0, 4.6, 0);
    for (const sx of [-1, 1]) {
      b.chamfer(AM.panel, 0.8, 4.8, 1.6, sx * 4.6, 0, 0, 0.15);
      spire(b, AM.white, 0.3, 1.2, sx * 4.6, 4.8, 0);
      b.box(AM.cyan, 0.1, 3, 0.12, sx * 4.6, 2.4, 0.82);
    }
    decal(b, 'aurex', 0, 1.6, 1.6, 0, 1.9, 0.57);
    decal(b, 'aurex', 1, 2.2, 1.1, -2.6, 1.9, 0.57);
    decal(b, 'aurex', 1, 2.2, 1.1, 2.6, 1.9, 0.57);
  },
  pylon(b) {
    b.cyl(AM.dark, 1.2, 1.3, 0.6, 6);
    b.cyl(AM.white, 0.35, 0.6, 5, 6, 0, 0.6, 0);
    b.cyl(AM.gold, 0.5, 0.5, 0.15, 6, 0, 1.6, 0);
    for (let k = 0; k < 3; k++) {
      const a = k * PI * 2 / 3;
      b.beam(AM.steel, [Math.sin(a) * 1.1, 0.4, Math.cos(a) * 1.1], [Math.sin(a) * 0.3, 5, Math.cos(a) * 0.3], 0.15);
    }
    b.box(AM.cyan, 0.08, 3, 0.08, 0, 3.2, 0.5);
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 1), glowMat('#7fdfff', 2.6));
    orb.position.y = 6.2;
    b.object(orb);
    b.animate((dt, t) => { orb.position.y = 6.2 + Math.sin(t * 2) * 0.2; orb.rotation.y += dt; });
    b.glow(CYAN, 6, 0, 6.2, 0);
  },
  depot(b) { // N6d Ore Depot: a squat receiving bay with an open ore hopper on top
    b.chamfer(AM.panel, 5.2, 0.5, 4.4, 0, 0, 0, 0.2);
    b.chamfer(AM.white, 4.6, 2.4, 3.8, 0, 0.5, 0, 0.3);
    b.box(AM.cyan, 4.7, 0.18, 3.9, 0, 2.2, 0);
    b.box(AM.gold, 4.75, 0.12, 3.95, 0, 2.9, 0);
    b.block(AM.dark, 2.4, 1.6, 0.25, 0, 0.5, 1.9);          // the intake door at the front
    b.box(AM.goldGlow, 2.5, 0.16, 0.3, 0, 2.15, 1.95);
    b.cyl(AM.glass, 1.3, 1.0, 0.9, 10, 0, 2.9, 0);           // the hopper
    b.cyl(fluxMat, 0.85, 0.85, 0.2, 10, 0, 3.55, 0);
    for (const sx of [-1, 1]) spire(b, AM.steel, 0.24, 1.4, sx * 2, 2.9, -1.5);
    decal(b, 'aurex', 0, 1.2, 1.2, 0, 1.4, 1.92);
    b.glow(fluxColor, 3, 0, 3.8, 0);
  },
  vault(b) { // P4.2 Vault Uplink: a sealed strongbox on a plinth, a gold-banded door and an uplink dish
    b.chamfer(AM.panel, 5.6, 0.5, 5.6, 0, 0, 0, 0.25);
    b.chamfer(AM.white, 4.8, 3.2, 4.8, 0, 0.5, 0, 0.35);
    b.box(AM.gold, 4.9, 0.14, 4.9, 0, 1.2, 0);
    b.box(AM.gold, 4.9, 0.14, 4.9, 0, 3.0, 0);
    b.block(AM.dark, 2.2, 2.0, 0.25, 0, 0.8, 2.4);            // the door at the front
    b.box(AM.cyan, 1.9, 0.12, 0.3, 0, 2.75, 2.45);
    b.cyl(AM.steel, 0.45, 0.45, 0.25, 12, 0, 1.7, 2.58, 0, PI / 2); // the lock wheel
    for (const sx of [-1, 1]) b.chamfer(AM.panel, 0.5, 3.3, 0.5, sx * 2.5, 0.5, 2.5, 0.1);
    b.chamfer(AM.panel, 4.9, 0.45, 4.9, 0, 3.7, 0, 0.2);
    b.cyl(AM.steel, 0.2, 0.3, 1.4, 6, 0, 4.1, 0);              // the uplink mast
    const dish = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 6, 0, PI * 2, 0, PI / 2.4), AM.glass);
    dish.position.y = 5.5; dish.rotation.x = PI;
    b.object(dish);
    b.animate((dt) => { dish.rotation.y += dt * 0.6; });
    b.cyl(fluxMat, 0.22, 0.22, 0.5, 8, 0, 5.1, 0);
    decal(b, 'aurex', 0, 1.2, 1.2, 0, 2.2, 2.42);
    b.glow(CYAN, 5, 0, 5.2, 0);
  },
};

// ------------------------------------------------------------------ The Unbound

const UNBOUND = {
  stronghold(b) {
    // A fortress of stacked containers and plate around a smoking scrap stack. Lopsided on purpose: a lean-to
    // on the west, scaffold on the east, banners at different heights.
    const row = [[-4.8, -8.7, 0, 9.5], [4.8, -8.7, 0, 9.5], [-6.75, 8.7, 0, 6], [6.75, 8.7, 0, 6], [-8.7, 0, PI / 2, 12], [8.7, 0, PI / 2, 12]];
    for (const [x, z, ry, len] of row) {
      b.at(x, 0, z, ry, () => container(b, BOXES[Math.round(Math.abs(x + z)) % 3], { len }));
      b.at(x, 2.7, z, ry + (x === 8.7 ? 0 : 0.02), () => container(b, BOXES[Math.round(Math.abs(x * 3 + z)) % 3], { len }));
    }
    b.block(UM.rust, 14, 8, 13, 0, 0, 0);
    b.block(UM.scrap, 19, 1.2, 19, 0.2, 8, 0.1);
    for (let i = 0; i < 9; i++) b.box([UM.rust, UM.scrap, UM.rust2][i % 3], 2.0, 2.5 + (i % 3) * 0.6, 0.3, -8 + i * 2, 10.4, 9.3, 0, 0, (i % 2 - 0.5) * 0.15);
    b.block(UM.dark, 7, 3.5, 0.4, 0, 0, 6.6);
    patch(b, UM.aurexWhite, 2.6, 1.4, -5, 5.2, 6.52);
    patch(b, UM.rust2, 1.8, 2.2, 5.4, 4.2, 6.52, 0, 0.05);
    b.glow(WARM, 5, 0, 3, 7.2, true);
    decal(b, 'unbound', 0, 2.4, 2.4, -6.75, 1.4, 9.98);
    decal(b, 'unbound', 1, 3.2, 1.6, 6.75, 1.4, 9.98);
    // West lean-to: a tarp-and-sheet roof propped on the container column.
    leanTo(b, UM.rust2, 3.6, 12.5, -8.9, 6.4, 0, -0.32);
    b.beam(UM.scrap, [-9.8, 5.4, -5.5], [-9.8, 7.9, -5.5], 0.14);
    b.beam(UM.scrap, [-9.8, 5.4, 5.5], [-9.8, 7.1, 5.5], 0.14);
    // East scaffold frame: exposed posts and braces up the container column.
    for (const z of [-6, 0, 6]) b.beam(UM.scrap, [9.9, 0, z], [9.9, 9.4, z], 0.2);
    for (const y of [3, 6, 9]) b.beam(UM.scrap, [9.9, y, -6], [9.9, y, 6], 0.16);
    xBrace(b, UM.scrap, [9.9, -6], [9.9, 0], 0.3, 9.2, 0.1);
    // Central stack.
    b.cyl(UM.scrap, 5, 5.5, 6, 8, 0, 9.2, 0);
    b.cyl(UM.rust, 3.6, 4.6, 8, 8, 0, 15.2, 0);
    b.cyl(UM.rust2, 2.6, 3.2, 5, 8, 0, 23.2, 0);
    b.cyl(UM.ember, 2.3, 2.3, 0.3, 8, 0, 28, 0);
    for (let y = 12; y < 27; y += 3) b.cyl(UM.dark, 4.7 - (y - 12) * 0.12, 4.7 - (y - 12) * 0.12, 0.25, 8, 0, y, 0);
    b.glow(FIRE, 10, 0, 29, 0, true);
    b.glow('#ffcf6a', 5, 0, 28.5, 0, true);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.at(sx * 9, 9.2, sz * 9, 0, () => burnBarrel(b));
    flag(b, 7.6, 9.6, 14, 0, 2.2, 4.2);
    flag(b, -7.2, 9.4, 11, 0.1, 1.8, 3.2);
  },
  extractor(b) {
    b.block(UM.concrete, 7, 0.6, 7);
    b.block(UM.rust, 4.6, 3, 4.6, -0.6, 0.6, 0.3);
    patch(b, UM.aurexWhite, 1.7, 1.1, -1.3, 1.9, 2.66);
    leanTo(b, UM.rust2, 5.4, 6, 0.4, 3.9, 0, 0.2);
    const legs = [[-3, -3], [3, -3], [3, 3], [-3, 3]];
    for (const [x, z] of legs) b.beam(UM.scrap, [x, 0, z], [x * 0.3, 6, z * 0.3], 0.3);
    b.beam(UM.scrap, [-3, 2, 3], [3, 2.2, 3], 0.14);
    b.beam(UM.scrap, [3, 2.2, 3], [3, 2, -3], 0.14);
    b.block(UM.scrap, 2.5, 1, 2.5, 0, 5.4, 0);
    b.cyl(fluxMat, 0.5, 0.5, 2, 8, 0, 3.6, 0);
    barrel(b, 2.8, 0, 2.8, 2);
    b.cyl(UM.scrap, 0.1, 0.1, 2.8, 5, -2.6, 0.6, 2.5, 0, 0.5, 0.1);
    decal(b, 'unbound', 0, 1.5, 1.5, 0.9, 1.8, 2.64);
    flag(b, 3.0, -2.6, 6, 0.3, 1.1, 1.8);
    const arm = new THREE.Group();
    arm.position.y = 6.2;
    const beamM = new THREE.Mesh(new THREE.BoxGeometry(5, 0.4, 0.4), UM.rust2);
    arm.add(beamM);
    b.object(arm);
    b.animate((dt, t) => { arm.rotation.z = Math.sin(t * 2.2) * 0.25; });
    b.glow(fluxColor, 4, 0, 4.4, 0);
  },
  armory(b) {
    b.at(0, 0, -2, 0, () => container(b, 0, { len: 11.6 }));
    b.at(0.2, 0, 1.6, 0, () => container(b, 1, { len: 11.6 }));
    b.at(-1.5, 2.7, -0.2, 0.05, () => container(b, 6, { len: 6 }));
    b.box(UM.tarpRed, 11.6, 0.05, 3.6, 0, 6, 3, 0, 0.3);
    // Lean-to over the loading yard, exposed posts and braces, a banner on the east end.
    leanTo(b, UM.rust2, 5, 3.2, 3.1, 4.6, 3.3, -0.28);
    for (const x of [-5.5, 5.5]) b.block(UM.scrap, 0.2, 6, 0.2, x, 0, 4.2);
    for (const x of [1.1, 5.0]) b.block(UM.scrap, 0.18, 4.2, 0.18, x, 0, 4.5);
    b.beam(UM.scrap, [-5.5, 6, 4.2], [-2.5, 4.4, 4.2], 0.12);
    xBrace(b, UM.scrap, [-5.5, 4.2], [-3.0, 4.2], 0.5, 3.2, 0.1);
    patch(b, UM.aurexWhite, 2.4, 1.4, -3.4, 1.6, 4.42);
    crate(b, 1, -4, 0, 3.8); crate(b, 0.8, -2.8, 0, 3.9, 0.4); barrel(b, 4, 0, 3.8, 4);
    decal(b, 'unbound', 0, 2.4, 2.4, 0.4, 1.35, 4.42);
    decal(b, 'unbound', 1, 2.4, 1.2, -4.6, 3.1, 4.42);
    flag(b, 5.7, 3.1, 8, -0.15, 1.8, 3.0);
    b.glow(WARM, 3, 0, 3, 3.5, true);
  },
  nanolab(b) {
    b.cyl(UM.rust, 4.6, 4.9, 6, 10);
    b.cyl(UM.dark, 4.65, 4.65, 0.3, 10, 0, 2, 0);
    b.geo(new THREE.SphereGeometry(4.5, 10, 6, 0, PI * 2, 0, PI / 2), UM.scrap, 0, 6, 0, 0, 0, 0, 1, 0.6, 1);
    // Plate patches around the drum, an exposed ring frame, a sagging lean-to on one side.
    for (const [a, y, w, h, m] of [[0.6, 4.2, 2, 1.2, UM.aurexWhite], [2.4, 3.2, 1.6, 2, UM.rust2], [4.1, 4.6, 2.2, 1.0, UM.scrap], [5.4, 2.8, 1.4, 1.4, UM.aurexWhite]]) {
      b.at(Math.sin(a) * 4.62, y, Math.cos(a) * 4.62, a, () => patch(b, m, w, h, 0, 0, 0));
    }
    for (let k = 0; k < 8; k++) {
      const a = k * PI / 4, a2 = (k + 1) * PI / 4;
      b.beam(UM.scrap, [Math.sin(a) * 4.9, 1, Math.cos(a) * 4.9], [Math.sin(a2) * 4.9, 1, Math.cos(a2) * 4.9], 0.12);
    }
    for (const k of [0, 3, 5]) b.beam(UM.scrap, [Math.sin(k * PI / 4) * 4.9, 0, Math.cos(k * PI / 4) * 4.9], [Math.sin(k * PI / 4) * 4.9, 6.1, Math.cos(k * PI / 4) * 4.9], 0.14);
    leanTo(b, UM.rust2, 2.6, 4, -3.3, 4.1, 2.0, 0.42, 0.25);
    b.box(UM.screen, 2.4, 1.2, 0.1, 0, 3.2, 4.85);
    b.box(UM.screen, 1.2, 0.8, 0.1, 3.4, 3.6, 3.4, PI / 4);
    b.cyl(UM.scrap, 0.2, 0.25, 4, 6, 1.5, 8, 0, 0, 0.08, 0.1);
    decal(b, 'unbound', 0, 1.9, 1.9, -2.4, 1.2, 4.2, -0.5);
    flag(b, 3.6, -2.6, 8.5, 0.4, 1.3, 2.2);
    b.glow('#7dff9a', 4, 0, 3.2, 5.2, true);
    b.glow('#ff5040', 1.5, 1.5, 12, 0, true);
  },
  works(b) { // §17.21 Scrap Forge: a patched shed over a glowing furnace, a leaning crane and heaps of parts
    b.block(UM.concrete, 11.2, 0.5, 9.2);
    b.block(UM.rust, 7.2, 4.4, 6.4, -1.5, 0.5, -1);
    b.box(UM.scrap, 7.8, 0.3, 7.2, -1.5, 5.1, -0.9, 0, 0, 0.1);
    b.block(UM.dark, 4.0, 3.2, 0.25, -1.6, 0.5, 2.25);        // the open mouth
    b.box(UM.ember, 3.2, 0.5, 0.2, -1.6, 1.0, 2.38);
    for (const [x, z] of [[2.6, 3.6], [5, 3.6], [5, -3.6]]) b.block(UM.scrap, 0.35, 5, 0.35, x, 0.5, z);
    leanTo(b, UM.rust2, 3, 7, 5, 4.6, 0, 0.12);
    b.beam(UM.rust2, [4.6, 0.5, -3.4], [2.6, 9, -1], 0.4);     // the crane
    b.beam(UM.scrap, [2.6, 9, -1], [-1.8, 7.8, 1.2], 0.28);
    b.beam(UM.dark, [-1.8, 7.8, 1.2], [-1.8, 5.8, 1.2], 0.08);
    b.cyl(UM.dark, 0.55, 0.7, 4.2, 8, -4.2, 5, -2.6);          // the chimney
    b.at(3.6, 0.5, 1.4, 0.4, () => crate(b, 1.2));
    b.at(3.9, 0.5, -0.6, -0.2, () => barrel(b));
    b.at(1.9, 0.5, 3.3, 0, () => burnBarrel(b));
    patch(b, UM.aurexWhite, 1.8, 1.1, 0.9, 3.6, 2.22);
    decal(b, 'unbound', 0, 1.7, 1.7, -4.0, 3.4, 2.24);
    decal(b, 'unbound', 1, 2, 1, -1.4, 4.4, 2.24);
    b.glow(FIRE, 5, -1.6, 1.6, 2.6, true);
  },
  siege(b) {
    b.block(UM.concrete, 14, 0.5, 10);
    b.at(-3.5, 0.5, -2, PI / 2, () => container(b, 6, { len: 6 }));
    b.at(3.5, 0.5, -2, PI / 2, () => container(b, 1, { len: 6 }));
    b.box(UM.scrap, 14, 0.4, 7, 0, 7, -1.5, 0, 0.1);
    for (const [x, z] of [[-6.5, 3], [6.5, 3], [-6.5, -4.5], [6.5, -4.5]]) b.block(UM.scrap, 0.4, 7, 0.4, x, 0, z);
    // Exposed frame: braces between the posts and a lean-to over the east bay.
    xBrace(b, UM.scrap, [-6.5, 3], [-6.5, -4.5], 0.6, 6.6, 0.1);
    b.beam(UM.scrap, [6.5, 7, 3], [6.5, 4.4, 4.6], 0.14);
    leanTo(b, UM.rust2, 3.4, 8, 5.4, 4.6, 0.4, -0.3);
    b.beam(UM.rust2, [5, 0.5, 4], [1, 12, 0], 0.5);
    b.beam(UM.scrap, [1, 12, 0], [-4, 9, 2], 0.3);
    b.beam(UM.scrap, [1, 12, 0], [-1, 7, -2], 0.14);
    b.cyl(UM.dark, 1.2, 1.2, 0.8, 10, -4, 1.2, 3, 0, PI / 2);
    b.at(-2, 0.5, 3, 0, () => burnBarrel(b));
    patch(b, UM.aurexWhite, 2.2, 1.2, 2.2, 1.6, 4.52);
    decal(b, 'unbound', 0, 2.3, 2.3, 0, 1.3, 1.0);
    decal(b, 'unbound', 1, 2.6, 1.3, -4.5, 5.6, 4.0);
    flag(b, -6.3, 4.6, 10, 0.2, 1.6, 2.8);
    b.glow(FIRE, 4, -2, 2, 3, true);
  },
  beacon(b) {
    b.cyl(UM.concrete, 1.7, 1.8, 0.5, 8);
    // A leaning totem pole, guyed to the ground, hung with rags.
    b.at(0, 0.5, 0, 0, () => {
      b.cyl(UM.scrap, 0.3, 0.45, 8, 6);
      for (let y = 1.5; y < 7.5; y += 1.5) b.box([UM.rust, UM.aurexWhite, UM.rust2][Math.round(y / 1.5) % 3], 1.5, 0.7, 0.2, 0, y, 0.3, (y % 2) * 0.3);
      b.cyl(UM.rust, 0.7, 0.5, 0.8, 8, 0, 7.9, 0);
      b.cyl(UM.ember, 0.55, 0.55, 0.05, 8, 0, 8.7, 0);
      b.box(UM.paint, 0.9, 0.18, 0.12, 0, 6.9, 0.6);
    }, 0, 0.05);
    b.beam(UM.scrap, [0, 8, 0], [-1.6, 0.3, 0.4], 0.07);
    b.beam(UM.scrap, [0, 7.4, 0], [1.4, 0.3, -0.9], 0.07);
    b.box(UM.dark, 0.9, 0.05, 2.0, 0.5, 6.4, 0.3, 0.2, 0, 0.3);
    decal(b, 'unbound', 0, 1.1, 1.1, 0.1, 4.4, 0.52);
    b.glow(FIRE, 6, 0, 9.6, 0, true);
    b.glow('#ffcf6a', 3, 0, 9.3, 0, true);
  },
  sentry(b, v) {
    b.cyl(UM.concrete, 1.5, 1.6, 0.5, 8);
    for (let k = 0; k < 4; k++) b.box(UM.concrete, 1.2, 0.5, 0.6, Math.sin(k * PI / 2) * 1.2, 0.75, Math.cos(k * PI / 2) * 1.2, k * PI / 2);
    b.cyl(UM.scrap, 0.5, 0.8, 2, 6, 0, 0.5, 0);
    for (const [a, l] of [[0.4, 1.3], [2.5, 1.0], [4.4, 1.2]]) b.beam(UM.rust2, [Math.sin(a) * 1.3, 0.5, Math.cos(a) * 1.3], [Math.sin(a) * 0.4, 1.6 + l * 0.3, Math.cos(a) * 0.4], 0.12);
    patch(b, UM.aurexWhite, 0.9, 0.7, 0.4, 1.5, 0.82, 0, 0.2);
    v.head = turretHead('unbound', UM.rust, UM.dark, UM.lamp, 2.8, 0.6, 1.6, 1);
    b.object(v.head);
  },
  cannon(b, v) {
    b.cyl(UM.concrete, 2.4, 2.5, 0.8, 8);
    b.cyl(UM.rust, 1.6, 2, 2.6, 8, 0, 0.8, 0);
    for (const sx of [-1, 1]) b.beam(UM.scrap, [sx * 2.2, 0.8, 0], [sx * 0.8, 3.4, 0], 0.3);
    patch(b, UM.aurexWhite, 1.3, 1.0, -0.6, 1.8, 1.72, 0.1, 0.1);
    b.beam(UM.scrap, [-2.1, 0.8, 1.0], [0.4, 3.2, 1.3], 0.1);
    b.cyl(UM.scrap, 0.07, 0.1, 3.8, 5, 1.7, 0.4, -1.2, 0, 0.08, -0.1);
    b.box(UM.dark, 0.05, 1.3, 0.9, 1.65, 3.2, -0.8, 0, 0, -0.2);
    b.box(UM.paint, 0.07, 0.16, 0.9, 1.67, 3.7, -0.8, 0, 0, -0.2);
    decal(b, 'unbound', 0, 1.0, 1.0, 0, 1.1, 2.0);
    v.head = turretHead('unbound', UM.scrap, UM.dark, UM.ember, 4, 1.3, 3.2, 2);
    b.object(v.head);
  },
  wall(b) {
    b.block(UM.concrete, 10, 0.6, 1.6);
    let x = -5;
    const mats = [UM.rust, UM.rust2, UM.scrap, UM.aurexWhite, UM.boxes[0], UM.boxes[1]];
    for (let i = 0; x < 5; i++) {
      const w = Math.min(1.6 + ((i * 7) % 5) * 0.5, 5 - x);
      const h = 4 + ((i * 3) % 4) * 0.25;
      b.box(mats[i % mats.length], w + 0.2, h, 0.5, x + w / 2, h / 2, ((i % 3) - 1) * 0.15, ((i % 2) - 0.5) * 0.1);
      x += w;
    }
    for (let s = -4; s <= 4; s += 2) b.beam(UM.scrap, [s, 0, -1.4], [s, 3.2, -0.2], 0.16);
    b.beam(UM.scrap, [-4, 3.4, -0.5], [4, 3.9, -0.5], 0.12);
    b.beam(UM.rust2, [-4, 0.6, -0.6], [-1, 3.3, -0.6], 0.1);
    b.box(UM.paint, 3.2, 0.3, 0.08, -1.6, 2.5, 0.42, 0.02);
    b.box(UM.paint, 1.6, 0.3, 0.08, 3.2, 1.7, 0.42, -0.03);
    decal(b, 'unbound', 0, 1.5, 1.5, 0.9, 2.1, 0.5);
    b.cyl(UM.scrap, 0.06, 0.09, 6, 5, 4.4, 0, -0.5, 0, 0.04, 0.05);
    b.box(UM.dark, 0.9, 1.3, 0.05, 4.8, 5.1, -0.5, 0, 0, 0.1);
  },
  pylon(b) {
    b.cyl(UM.concrete, 1.2, 1.3, 0.5, 6);
    b.at(0, 0.5, 0, 0, () => {
      b.cyl(UM.scrap, 0.25, 0.4, 6, 5);
      for (let k = 0; k < 4; k++) b.box(UM.dish, 0.8, 0.8, 0.05, Math.sin(k * 1.57) * 0.45, 4.0, Math.cos(k * 1.57) * 0.45, k * 1.57, 0.4);
      b.box(UM.paint, 0.5, 0.14, 0.5, 0, 2.4, 0, 0.4);
    }, 0, -0.06);
    b.beam(UM.rust2, [0.3, 5.2, 0], [-1.0, 0.3, 0.5], 0.06);
    b.beam(UM.rust2, [0.3, 5.0, 0], [0.9, 0.3, -0.7], 0.06);
    patch(b, UM.aurexWhite, 0.6, 0.5, 0, 1.2, 0.5, 0, 0.1);
    b.box(UM.dark, 0.04, 1.3, 0.6, 0.35, 3.4, 0.2, 0.3, 0, 0.1);
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 0), glowMat('#b7ff7a', 2.6));
    orb.position.y = 6.6;
    b.object(orb);
    b.animate((dt, t) => { orb.position.y = 6.6 + Math.sin(t * 2.3) * 0.2; orb.rotation.y -= dt * 1.4; });
    b.glow('#b7ff7a', 6, 0, 6.6, 0, true);
  },
  depot(b) { // N6d Scrap Cache: a rusted ore bin on a slab, crates stacked beside it, a lamp on a pole
    b.block(UM.concrete, 5.2, 0.4, 4.4);
    b.block(UM.rust, 3.4, 2.2, 3.2, -0.7, 0.4, 0);
    b.box(UM.rust2, 3.6, 0.16, 3.4, -0.7, 2.7, 0.1, 0, 0, 0.12); // a lopsided lid
    b.cyl(fluxMat, 0.7, 0.7, 0.15, 8, -0.7, 2.62, 0);
    b.at(1.7, 0.4, -0.8, 0.3, () => crate(b, 1.1));
    b.at(1.8, 0.4, 0.8, -0.2, () => crate(b, 0.9));
    b.at(1.75, 1.5, -0.7, 0.5, () => crate(b, 0.8));
    patch(b, UM.aurexWhite, 1.2, 0.8, -1.2, 1.3, 1.62, 0, 0.08);
    b.box(UM.paint, 1.4, 0.25, 0.08, -0.4, 2.0, 1.63);
    decal(b, 'unbound', 0, 1.1, 1.1, -0.2, 1.2, 1.64);
    b.cyl(UM.scrap, 0.06, 0.09, 4.6, 5, 2.3, 0.4, 1.8, 0, 0.05, -0.04);
    b.glow(WARM, 3, 2.3, 4.9, 1.8, true);
  },
  vault(b) { // P4.2 Stash Drop: a welded strongbox of plate under a sagging tarp, a drop chute and a stack of crates
    b.block(UM.concrete, 5.6, 0.4, 5.2);
    b.block(UM.rust, 4.0, 3.0, 3.8, -0.3, 0.4, 0);
    b.box(UM.rust2, 4.2, 0.16, 4.0, -0.3, 3.45, 0.1, 0, 0, 0.06);
    b.box(UM.tarpRed, 3.4, 0.1, 3.0, -0.4, 3.6, 0.2, 0.1, 0, -0.08);   // a tarp thrown over the lid
    for (const y of [1.1, 2.4]) b.box(UM.scrap, 4.1, 0.14, 3.9, -0.3, y, 0);
    b.block(UM.dark, 1.8, 1.8, 0.2, -0.3, 0.6, 1.95);                // the hatch
    b.box(UM.ember, 0.35, 0.35, 0.12, -0.3, 1.45, 2.1);
    b.cyl(UM.scrap, 0.5, 0.5, 1.2, 8, 1.3, 3.5, -0.8);              // the drop chute
    b.beam(UM.rust2, [1.3, 3.5, -0.8], [1.7, 1.2, 1.4], 0.1);
    b.at(2.0, 0.4, -1.2, 0.3, () => crate(b, 1.0));
    b.at(2.1, 0.4, 0.3, -0.25, () => crate(b, 0.9));
    b.at(2.05, 1.4, -0.5, 0.5, () => crate(b, 0.7));
    patch(b, UM.aurexWhite, 1.1, 0.7, -1.4, 2.0, 1.92, 0, 0.1);
    decal(b, 'unbound', 0, 1.1, 1.1, 1.0, 2.0, 1.94);
    b.cyl(UM.scrap, 0.06, 0.09, 5.2, 5, -2.6, 2.6, 2.0, 0, 0.05, -0.04);
    b.glow(WARM, 3, -2.6, 5.4, 2.0, true);
  },
};

/**
 * Rotating turret head: housing, barrel(s) and a glowing sensor, merged by material into a few draw calls.
 * Returns its pivot group (the view turns it). 'aurex' gets a chamfered housing, 'unbound' a boxy one with
 * a slanted armour plate and an ammo can.
 */
function turretHead(style, body, barrelM, eye, y, size, len, barrels) {
  const hb = new Builder();
  const w = size * 1.8, h = size * 1.1, d = size * 2;
  if (style === 'aurex') {
    hb.chamfer(body, w, h, d, 0, -h / 2, 0, size * 0.2);
    hb.block(AM.gold, w * 1.02, size * 0.1, d * 0.5, 0, h * 0.15, -d * 0.1);
    for (const sx of [-1, 1]) hb.chamfer(body, size * 0.22, h * 0.8, d * 0.6, sx * (w / 2 + size * 0.06), -h * 0.4, -d * 0.1, size * 0.07);
  } else {
    hb.block(body, w, h, d, 0, -h / 2, 0);
    hb.box(UM.rust2, w * 0.9, h * 0.35, 0.08, 0, 0, d / 2 + 0.05, 0, -0.5);
    hb.block(UM.scrap, size * 0.5, size * 0.5, size * 0.9, w / 2 + size * 0.1, -h * 0.5, -d * 0.1, 0.2);
    hb.box(UM.aurexWhite, w * 0.35, h * 0.5, 0.08, -w * 0.15, h * 0.2, -d / 2 - 0.05, 0.1, 0, 0.15);
  }
  for (let i = 0; i < barrels; i++) {
    const off = barrels > 1 ? (i - 0.5) * size * 0.7 : 0;
    hb.cyl(barrelM, size * 0.18, size * 0.22, len, 8, off, 0, size - 0.1, 0, PI / 2);
  }
  hb.box(eye, size * 0.8, size * 0.25, 0.1, 0, size * 0.25, size + 0.02);
  const pivot = hb.build().group;
  pivot.position.y = y;
  return pivot;
}

const BUILD = { aurex: AUREX, unbound: UNBOUND };
const holoMats = TEAMS.map((t) => new THREE.MeshBasicMaterial({
  color: t.color, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending,
}));
const holoEdgeMats = TEAMS.map((t) => new THREE.LineBasicMaterial({ color: t.color, transparent: true, opacity: 0.7 }));

/** Builds a structure model (without the construction/health decorations). */
export function buildModel(type, team) {
  const b = new Builder();
  b.full = getQuality().kitDetail >= 0.5; // greebles and decals (preset kitDetail)
  const v = {};
  (BUILD[TEAMS[team].faction][type] ?? BUILD[TEAMS[team].faction].depot)(b, v); // the depot stands in for a type without a model
  const built = b.build();
  return { ...built, head: v.head || null };
}

// ------------------------------------------------------------------ live structures

export class StructureView {
  constructor(scene, s) {
    this.s = s;
    this.def = STRUCTURES[s.type];
    this.model = buildModel(s.type, s.team);
    this.group = new THREE.Group();
    this.group.position.set(s.x, s.y, s.z);
    this.group.rotation.y = s.rot;
    this.inner = new THREE.Group();
    this.inner.add(this.model.group);
    this.group.add(this.inner);
    this.aim = null;

    // Construction hologram: the finished outline the model grows into.
    const holo = new THREE.Group();
    for (const sol of this.def.solids) {
      const geo = sol.kind === 'box'
        ? new THREE.BoxGeometry(sol.hx * 2, sol.h, sol.hz * 2)
        : new THREE.CylinderGeometry(sol.r, sol.r, sol.h, 12);
      geo.translate(0, sol.h / 2, 0);
      holo.add(new THREE.Mesh(geo, holoMats[s.team]));
      holo.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), holoEdgeMats[s.team]));
    }
    this.holo = holo;
    this.group.add(holo);
    this.height = Math.max(...this.def.solids.map((x) => x.h));

    // Health bar.
    const c = document.createElement('canvas');
    c.width = 64; c.height = 8;
    this.barCanvas = c;
    this.barTex = new THREE.CanvasTexture(c);
    this.bar = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.barTex, depthTest: false, transparent: true }));
    this.bar.scale.set(Math.max(3, this.def.radius * 1.2), Math.max(0.38, this.def.radius * 0.15), 1);
    this.bar.position.y = this.height + 1.5;
    this.bar.renderOrder = 5;
    this.group.add(this.bar);
    this.lastBar = -1;
    this.fire = null;
    this.showBar = false;

    scene.add(this.group);
    this.scene = scene;
    this.refresh();
  }

  refresh() {
    const s = this.s;
    const p = Math.min(1, s.progress);
    this.inner.scale.y = p < 1 ? 0.08 + 0.92 * p : 1;
    this.holo.visible = p < 1;
    const frac = Math.max(0, Math.min(1, s.hp / (s.maxHp || this.def.hp)));
    const key = Math.round(frac * 64) + (p < 1 ? 100 : 0);
    if (key !== this.lastBar) {
      this.lastBar = key;
      const ctx = this.barCanvas.getContext('2d');
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(0, 0, 64, 8);
      ctx.fillStyle = p < 1 ? '#7fd8ff' : frac > 0.5 ? '#6dff7a' : frac > 0.25 ? '#ffd24a' : '#ff4a3a';
      ctx.fillRect(1, 1, 62 * (p < 1 ? p : frac), 6);
      this.barTex.needsUpdate = true;
    }
    // Fire on badly damaged structures.
    const burning = p >= 1 && frac < 0.4;
    if (burning && !this.fire) {
      this.fire = makeFire(this.def.radius);
      this.fire.position.y = this.height * 0.8;
      this.group.add(this.fire);
    } else if (!burning && this.fire) {
      this.group.remove(this.fire);
      this.fire = null;
    }
  }

  update(dt, t, camPos) {
    this.model.update(dt, t);
    if (this.model.head && this.aim !== null) {
      const local = this.aim - this.s.rot;
      const h = this.model.head;
      h.rotation.y += Math.atan2(Math.sin(local - h.rotation.y), Math.cos(local - h.rotation.y)) * Math.min(1, dt * 8);
    }
    if (this.fire) {
      this.fire.children.forEach((f, i) => { f.scale.setScalar(0.8 + Math.sin(t * 11 + i * 2) * 0.25); });
    }
    const dmg = this.s.hp < this.def.hp * 0.995 || this.s.progress < 1;
    const near = camPos.distanceToSquared(this.group.position) < 90 * 90;
    this.bar.visible = this.showBar || (dmg && near);
  }

  dispose() {
    this.scene.remove(this.group);
    this.model.dispose();
    this.holo.traverse((o) => o.geometry?.dispose());
    this.barTex.dispose();
    this.bar.material.dispose();
  }
}

const fireMats = [
  new THREE.SpriteMaterial({ color: '#ff7a2a', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }),
  new THREE.SpriteMaterial({ color: '#3a3330', transparent: true, opacity: 0.55, depthWrite: false }),
];
function makeFire(r) {
  const g = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Sprite(fireMats[i < 2 ? 0 : 1]);
    const a = i * 1.7;
    f.position.set(Math.cos(a) * r * 0.3, i < 2 ? 0 : 2 + i, Math.sin(a) * r * 0.3);
    f.scale.setScalar(i < 2 ? 2.5 : 4);
    g.add(f);
  }
  return g;
}

// ------------------------------------------------------------------ flux wells

export { buildWell } from './well-model.js'; // the resource well model lives in well-model.js (V.2e-b)
