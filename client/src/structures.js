// Structure models for both factions, plus their life on screen: rising while under
// construction, turret heads tracking targets, health bars, and burning when badly hurt.
//
// Every model fits the footprint its type declares in shared/game/data.js (the solids the
// simulation uses), faces +Z and stands on y = 0. Aurex builds in white panels, blue glass,
// gold trim and cyan light; the Unbound in rust, containers, scrap and firelight. Both
// reuse the materials and kit of the faction capitals.

import * as THREE from 'three';
import { Builder, glowMat } from './cities/kit.js';
import { M as AM, securityPylon } from './cities/aurex.js';
import { M as UM, container, barrel, crate, burnBarrel } from './cities/unbound.js';
import { STRUCTURES, TEAMS } from '../../shared/game/data.js';

const CYAN = '#7fefff', WARM = '#ffb060', FIRE = '#ff7a2a';
const fluxMat = glowMat('#5dffc8', 2.2);
const doorMat = glowMat('#2fb4d4', 0.7); // big lit doorway: dim enough to keep its colour after tone mapping and bloom
const fluxColor = '#5dffc8';

// ------------------------------------------------------------------ Aurex Consortium

const AUREX = {
  stronghold(b) {
    // Podium with glass bands, then a hex spire with a halo.
    b.block(AM.white, 20, 3, 20);
    b.block(AM.glassDeep, 19, 6, 19, 0, 3, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.block(AM.white, 2.2, 12, 2.2, sx * 9, 0, sz * 9);
    b.block(AM.white, 20.4, 3, 20.4, 0, 9, 0);
    b.block(AM.gold, 20.6, 0.4, 20.6, 0, 11.6, 0);
    b.box(AM.cyan, 20.5, 0.3, 20.5, 0, 6, 0);
    b.block(doorMat, 7, 4.5, 0.4, 0, 0, 10.1);
    b.glow(CYAN, 3.2, 0, 2.5, 10.6);
    let y = 12;
    for (const [r, h] of [[5.5, 8], [4.6, 6], [3.6, 3]]) {
      b.cyl(AM.glass, r * 0.95, r, h, 6, 0, y, 0, Math.PI / 6);
      for (let yy = y + 1.5; yy < y + h - 0.5; yy += 2.2) b.cyl(AM.window, r * 0.99, r * 0.99, 0.3, 6, 0, yy, 0, Math.PI / 6);
      y += h;
      b.cyl(AM.white, r + 0.5, r + 0.5, 0.6, 6, 0, y, 0, Math.PI / 6);
      y += 0.6;
    }
    b.cyl(AM.gold, 0.3, 1.6, 9, 6, 0, y, 0);
    b.box(AM.blink, 0.6, 0.6, 0.6, 0, y + 9.3, 0);
    b.glow('#ff5050', 4, 0, y + 9.3, 0);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(7, 0.35, 6, 40), AM.goldGlow);
    halo.rotation.x = Math.PI / 2 + 0.15;
    halo.position.y = y - 2;
    b.object(halo);
    b.animate((dt) => { halo.rotation.z += dt * 0.25; });
  },
  extractor(b) {
    b.block(AM.panel, 7, 1, 7);
    b.block(AM.white, 6, 3.5, 6, 0, 1, 0);
    b.box(AM.cyan, 6.1, 0.3, 6.1, 0, 3.6, 0);
    b.cyl(AM.glass, 1.8, 2.4, 1.5, 8, 0, 4.5, 0);
    b.cyl(fluxMat, 0.6, 0.6, 1.4, 8, 0, 4.5, 0);
    for (const sx of [-1, 1]) b.cyl(AM.steel, 0.4, 0.4, 3, 8, sx * 2.3, 4.5, 0);
    b.glow(fluxColor, 5, 0, 5.4, 0);
  },
  armory(b) {
    b.block(AM.white, 12, 6, 9);
    b.block(AM.glassDeep, 12.1, 1.6, 9.1, 0, 3.6, 0);
    b.block(AM.panel, 12.4, 0.8, 9.4, 0, 6, 0);
    b.block(AM.gold, 12.5, 0.2, 9.5, 0, 6.8, 0);
    b.block(AM.dark, 5, 4.2, 0.3, 0, 0, 4.5);
    b.box(AM.cyan, 5.2, 0.25, 0.4, 0, 4.3, 4.6);
    b.block(AM.steel, 3, 1.2, 3, -3, 6.8, -1);
    b.glow(CYAN, 3, 0, 4.4, 5);
  },
  nanolab(b) {
    b.cyl(AM.white, 5, 5, 3, 16);
    b.cyl(AM.cyan, 5.05, 5.05, 0.3, 16, 0, 2.6, 0);
    b.geo(new THREE.SphereGeometry(4.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), AM.glass, 0, 3, 0, 0, 0, 0, 1, 1.25, 1);
    b.cyl(AM.steel, 0.2, 0.3, 3, 6, 0, 8.5, 0);
    b.box(AM.blink, 0.4, 0.4, 0.4, 0, 11.6, 0);
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 0), glowMat('#7fefff', 2.5));
    core.position.y = 5.2;
    b.object(core);
    b.animate((dt, t) => { core.rotation.y += dt; core.rotation.x += dt * 0.6; core.position.y = 5.2 + Math.sin(t * 1.5) * 0.3; });
    b.glow(CYAN, 7, 0, 5.2, 0);
  },
  siege(b) {
    b.block(AM.panel, 14, 7, 10);
    b.geo(new THREE.CylinderGeometry(5, 5, 14, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), AM.white, 0, 7, 0);
    b.block(AM.dark, 8, 5.5, 0.3, 0, 0, 5);
    b.box(AM.goldGlow, 8.2, 0.3, 0.4, 0, 5.6, 5.1);
    for (let x = -3; x <= 3; x += 2) b.block(AM.gold, 0.3, 5.5, 0.35, x, 0, 5.05);
    b.block(AM.steel, 1, 13, 1, 6.2, 0, -4);
    b.box(AM.steel, 1, 1, 9, 6.2, 13, 0);
    b.glow(CYAN, 3, -6, 6, 5.2);
  },
  beacon(b) {
    securityPylon(b);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.12, 6, 24), AM.goldGlow);
    ring.position.y = 8.6;
    b.object(ring);
    b.animate((dt, t) => { ring.rotation.x = Math.sin(t) * 0.6; ring.rotation.y += dt * 1.5; ring.position.y = 8.6 + Math.sin(t * 2) * 0.25; });
    b.glow('#ffcf5a', 6, 0, 8.6, 0);
  },
  sentry(b, v) {
    b.cyl(AM.dark, 1.5, 1.6, 0.6, 8);
    b.cyl(AM.white, 0.6, 0.9, 2, 8, 0, 0.6, 0);
    v.head = turretHead(AM.white, AM.steel, AM.cyan, 2.8, 0.6, 1.6, 1);
    b.object(v.head);
  },
  cannon(b, v) {
    b.cyl(AM.panel, 2.4, 2.5, 1, 8);
    b.cyl(AM.white, 1.4, 1.8, 2.6, 8, 0, 1, 0);
    b.cyl(AM.gold, 1.85, 1.85, 0.2, 8, 0, 3.3, 0);
    v.head = turretHead(AM.white, AM.dark, AM.goldGlow, 4, 1.3, 3.2, 2);
    b.object(v.head);
  },
  wall(b) {
    b.block(AM.panel, 10, 0.8, 1.6);
    b.block(AM.white, 9.8, 4.2, 1.1, 0, 0.4, 0);
    b.box(AM.cyan, 9.9, 0.25, 1.2, 0, 3.2, 0);
    b.block(AM.gold, 10, 0.2, 1.3, 0, 4.6, 0);
    for (const sx of [-1, 1]) b.block(AM.panel, 0.8, 4.8, 1.6, sx * 4.6, 0, 0);
  },
  pylon(b) {
    b.cyl(AM.dark, 1.2, 1.3, 0.6, 6);
    b.cyl(AM.white, 0.35, 0.6, 5, 6, 0, 0.6, 0);
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI * 2 / 3;
      b.beam(AM.steel, [Math.sin(a) * 1.1, 0.4, Math.cos(a) * 1.1], [Math.sin(a) * 0.3, 5, Math.cos(a) * 0.3], 0.15);
    }
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 1), glowMat('#7fdfff', 2.6));
    orb.position.y = 6.2;
    b.object(orb);
    b.animate((dt, t) => { orb.position.y = 6.2 + Math.sin(t * 2) * 0.2; orb.rotation.y += dt; });
    b.glow(CYAN, 6, 0, 6.2, 0);
  },
};

// ------------------------------------------------------------------ The Unbound

const UNBOUND = {
  stronghold(b) {
    // A fortress of stacked containers and plate around a smoking scrap stack.
    for (const [x, z, ry, len] of [[-6, -8.7, 0, 12], [6, -8.7, 0, 6], [-6, 8.7, 0, 6], [6, 8.7, 0, 12], [-8.7, 0, Math.PI / 2, 12], [8.7, 0, Math.PI / 2, 12]]) {
      b.at(x, 0, z, ry, () => container(b, Math.round(Math.abs(x + z)) % 7, { len }));
      b.at(x, 2.7, z, ry, () => container(b, Math.round(Math.abs(x * 3 + z)) % 7, { len }));
    }
    b.block(UM.rust, 18, 8, 16, 0, 0, 0);
    b.block(UM.hull, 20, 1.2, 20, 0, 8, 0);
    for (let i = 0; i < 9; i++) b.box([UM.rust, UM.scrap, UM.rust2][i % 3], 2.2, 2.5 + (i % 3) * 0.6, 0.3, -8 + i * 2, 10.4, 10, (i % 2 - 0.5) * 0.15);
    b.block(UM.scorch, 7, 3.5, 0.4, 0, 0, 10.1);
    b.glow(WARM, 5, 0, 3, 10.6, true);
    // Central stack.
    b.cyl(UM.hull, 5, 5.5, 6, 8, 0, 9.2, 0);
    b.cyl(UM.rust, 3.6, 4.6, 8, 8, 0, 15.2, 0);
    b.cyl(UM.rust2, 2.6, 3.2, 5, 8, 0, 23.2, 0);
    b.cyl(UM.ember, 2.3, 2.3, 0.3, 8, 0, 28, 0);
    for (let y = 12; y < 27; y += 3) b.cyl(UM.dark, 4.7 - (y - 12) * 0.12, 4.7 - (y - 12) * 0.12, 0.25, 8, 0, y, 0);
    b.glow(FIRE, 10, 0, 29, 0, true);
    b.glow('#ffcf6a', 5, 0, 28.5, 0, true);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.at(sx * 9, 9.2, sz * 9, 0, () => burnBarrel(b));
  },
  extractor(b) {
    b.block(UM.concrete, 7, 0.6, 7);
    b.block(UM.rust, 5, 3, 5, 0, 0.6, 0);
    const legs = [[-3, -3], [3, -3], [3, 3], [-3, 3]];
    for (const [x, z] of legs) b.beam(UM.scrap, [x, 0, z], [x * 0.3, 6, z * 0.3], 0.3);
    b.block(UM.hull, 2.5, 1, 2.5, 0, 5.4, 0);
    b.cyl(fluxMat, 0.5, 0.5, 2, 8, 0, 3.6, 0);
    barrel(b, 2.8, 0, 2.8, 2);
    const arm = new THREE.Group();
    arm.position.y = 6.2;
    const beamM = new THREE.Mesh(new THREE.BoxGeometry(5, 0.4, 0.4), UM.rust2);
    arm.add(beamM);
    b.object(arm);
    b.animate((dt, t) => { arm.rotation.z = Math.sin(t * 2.2) * 0.25; });
    b.glow(fluxColor, 4, 0, 4.4, 0);
  },
  armory(b) {
    b.at(0, 0, -2, 0, () => container(b, 0, { len: 12 }));
    b.at(0, 0, 1.6, 0, () => container(b, 3, { len: 12 }));
    b.at(-1.5, 2.7, -0.2, 0.05, () => container(b, 5, { len: 6 }));
    b.box(UM.tarpRed, 12, 0.05, 3.6, 0, 6, 3, 0, 0.3);
    for (const x of [-5.5, 5.5]) b.block(UM.wood, 0.2, 6, 0.2, x, 0, 4.4);
    crate(b, 1, -4, 0, 3.8); crate(b, 0.8, -2.8, 0, 3.9, 0.4); barrel(b, 4, 0, 3.8, 4);
    b.glow(WARM, 3, 0, 3, 3.5, true);
  },
  nanolab(b) {
    b.cyl(UM.rust, 4.6, 5, 6, 10);
    b.cyl(UM.dark, 4.65, 4.65, 0.3, 10, 0, 2, 0);
    b.geo(new THREE.SphereGeometry(4.5, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), UM.hull, 0, 6, 0, 0, 0, 0, 1, 0.6, 1);
    b.box(UM.screen, 2.4, 1.2, 0.1, 0, 3.2, 4.85);
    b.box(UM.screen, 1.2, 0.8, 0.1, 3.4, 3.6, 3.4, Math.PI / 4);
    b.cyl(UM.scrap, 0.2, 0.25, 4, 6, 1.5, 8, 0);
    b.glow('#7dff9a', 4, 0, 3.2, 5.2, true);
    b.glow('#ff5040', 1.5, 1.5, 12, 0, true);
  },
  siege(b) {
    b.block(UM.concrete, 14, 0.5, 10);
    b.at(-3.5, 0.5, -2, Math.PI / 2, () => container(b, 6, { len: 6 }));
    b.at(3.5, 0.5, -2, Math.PI / 2, () => container(b, 1, { len: 6 }));
    b.box(UM.hull, 14, 0.4, 7, 0, 7, -1.5, 0, 0.1);
    for (const [x, z] of [[-6.5, 3], [6.5, 3], [-6.5, -4.5], [6.5, -4.5]]) b.block(UM.scrap, 0.4, 7, 0.4, x, 0, z);
    b.beam(UM.rust2, [5, 0.5, 4], [1, 12, 0], 0.5);
    b.beam(UM.scrap, [1, 12, 0], [-4, 9, 2], 0.3);
    b.cyl(UM.tire, 1.2, 1.2, 0.8, 10, -4, 0.5, 3, 0, Math.PI / 2);
    b.at(-2, 0.5, 3, 0, () => burnBarrel(b));
    b.glow(FIRE, 4, -2, 2, 3, true);
  },
  beacon(b) {
    b.cyl(UM.concrete, 1.8, 1.9, 0.5, 8);
    b.cyl(UM.scrap, 0.3, 0.45, 8, 6, 0, 0.5, 0);
    for (let y = 2; y < 8; y += 1.6) b.box([UM.rust, UM.aurexWhite, UM.rust2][Math.round(y) % 3], 1.6, 0.7, 0.2, 0, y, 0.3, (y % 2) * 0.3);
    b.cyl(UM.rust, 0.7, 0.5, 0.8, 8, 0, 8.4, 0);
    b.cyl(UM.ember, 0.55, 0.55, 0.05, 8, 0, 9.2, 0);
    b.glow(FIRE, 6, 0, 9.6, 0, true);
    b.glow('#ffcf6a', 3, 0, 9.3, 0, true);
  },
  sentry(b, v) {
    b.cyl(UM.concrete, 1.5, 1.6, 0.5, 8);
    for (let k = 0; k < 4; k++) b.box(UM.sand, 1.2, 0.5, 0.6, Math.sin(k * Math.PI / 2) * 1.2, 0.75, Math.cos(k * Math.PI / 2) * 1.2, k * Math.PI / 2);
    b.cyl(UM.scrap, 0.5, 0.8, 2, 6, 0, 0.5, 0);
    v.head = turretHead(UM.rust, UM.dark, UM.lamp, 2.8, 0.6, 1.6, 1);
    b.object(v.head);
  },
  cannon(b, v) {
    b.cyl(UM.concrete, 2.4, 2.5, 0.8, 8);
    b.cyl(UM.rust, 1.6, 2, 2.6, 8, 0, 0.8, 0);
    for (const sx of [-1, 1]) b.beam(UM.scrap, [sx * 2.2, 0.8, 0], [sx * 0.8, 3.4, 0], 0.3);
    v.head = turretHead(UM.hull, UM.scorch, UM.ember, 4, 1.3, 3.2, 2);
    b.object(v.head);
  },
  wall(b) {
    b.block(UM.sand, 10, 0.6, 1.6);
    let x = -5;
    const mats = [UM.rust, UM.rust2, UM.scrap, UM.aurexWhite, UM.boxes[0], UM.boxes[1]];
    for (let i = 0; x < 5; i++) {
      const w = Math.min(1.6 + ((i * 7) % 5) * 0.5, 5 - x);
      const h = 4 + ((i * 3) % 4) * 0.25;
      b.box(mats[i % mats.length], w + 0.2, h, 0.5, x + w / 2, h / 2, ((i % 3) - 1) * 0.15, ((i % 2) - 0.5) * 0.1);
      x += w;
    }
    for (let s = -4; s <= 4; s += 2) b.beam(UM.scrap, [s, 0, -1.4], [s, 3.2, -0.2], 0.16);
  },
  pylon(b) {
    b.cyl(UM.concrete, 1.2, 1.3, 0.5, 6);
    b.cyl(UM.scrap, 0.25, 0.4, 6, 5, 0, 0.5, 0);
    for (let k = 0; k < 4; k++) b.box(UM.dish, 0.8, 0.8, 0.05, Math.sin(k * 1.57) * 0.45, 4.5, Math.cos(k * 1.57) * 0.45, k * 1.57, 0.4);
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 0), glowMat('#b7ff7a', 2.6));
    orb.position.y = 6.6;
    b.object(orb);
    b.animate((dt, t) => { orb.position.y = 6.6 + Math.sin(t * 2.3) * 0.2; orb.rotation.y -= dt * 1.4; });
    b.glow('#b7ff7a', 6, 0, 6.6, 0, true);
  },
};

/** Rotating turret head: housing, barrel(s) and a glowing sensor. Returns its pivot group. */
function turretHead(body, barrelM, eye, y, size, len, barrels) {
  const pivot = new THREE.Group();
  pivot.position.y = y;
  const housing = new THREE.Mesh(new THREE.BoxGeometry(size * 1.8, size * 1.1, size * 2), body);
  pivot.add(housing);
  for (let i = 0; i < barrels; i++) {
    const off = barrels > 1 ? (i - 0.5) * size * 0.7 : 0;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.18, size * 0.22, len, 8).rotateX(Math.PI / 2), barrelM);
    barrel.position.set(off, 0, size + len / 2 - 0.1);
    pivot.add(barrel);
  }
  const sensor = new THREE.Mesh(new THREE.BoxGeometry(size * 0.8, size * 0.25, 0.1), eye);
  sensor.position.set(0, size * 0.25, size + 0.02);
  pivot.add(sensor);
  pivot.traverse((o) => { if (o.isMesh) o.castShadow = true; });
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
  const v = {};
  BUILD[TEAMS[team].faction][type](b, v);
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
    const frac = Math.max(0, s.hp / this.def.hp);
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

/** A glowing crystal seam with a faint light column: a flux well waiting for an extractor. */
export function buildWell() {
  const b = new Builder();
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9, r = 1 + (i % 3) * 0.9;
    b.geo(new THREE.OctahedronGeometry(1, 0), fluxMat, Math.cos(a) * r, 0.6, Math.sin(a) * r, a, 0.3 * (i % 2), 0.2, 0.5, 1.4 + (i % 3) * 0.6, 0.5);
  }
  b.glow(fluxColor, 7, 0, 1.5, 0);
  const built = b.build();
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.2, 2.5, 40, 10, 1, true).translate(0, 20, 0),
    new THREE.MeshBasicMaterial({ color: fluxColor, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  built.group.add(beam);
  built.beam = beam; // faded by distance (render-budget.js) so it never fills the screen up close
  return built;
}
