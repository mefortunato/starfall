// How items look: loot crate models in the world, ability effects (program and utility use)
// and item tooltips. Pure presentation: every gameplay number (wall width, durations, ranges)
// comes from the shared catalog (shared/game/items.js) or from the match's messages.

import * as THREE from 'three';
import { describeItem, getBase, abilityParams } from '../../shared/game/items.js';
import { PROPS } from './props-data.js';
import { SURF, slab, beam, prep, place, merge, surfaceMaterial } from './props.js';
import { getPropKit } from './propkit.js';
import { lootModel, effectModel, sizeScale } from './propkit-logic.js';
import { PROPKIT } from './propkit-data.js';

// ------------------------------------------------------------------ colours and names

/** Tier colours, index = tier - 1 (Standard, Refined, Superior, Prototype, Relic). */
export const TIER_COLORS = ['#c9d3dc', '#6dff7a', '#4aa8ff', '#c77dff', '#ffb238'];
export const tierColor = (tier) => TIER_COLORS[Math.min(5, Math.max(1, tier || 1)) - 1];

/** Short labels for slot ids. */
export const SLOT_NAMES = {
  armor: 'Armor', implant: 'Implant',
  head: 'Head', shoulders: 'Shoulders', chest: 'Chest', hands: 'Hands', legs: 'Legs', feet: 'Feet',
  cortex: 'Cortex', optic: 'Optic', spine: 'Spine',
  mod: 'Weapon mod', program: 'Program', utility: 'Utility',
  doctrine: 'Doctrine', logistics: 'Logistics', ordnance: 'Ordnance', uplink: 'Uplink',
};

/** One-glyph icon per item kind (used inside slots). */
export const KIND_GLYPH = { armor: '⛨', implant: '◈', mod: '⚙', program: '⚡', utility: '✚', module: '▣' };

/** "Blink (Superior)" */
export function itemTitle(item) {
  const d = describeItem(item);
  return `${d.name} (${d.tierName})`;
}

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

/**
 * Tooltip element for an item: name in its tier colour, tier and slot, effect lines, traits.
 * opts.extra: more lines (e.g. charges); opts.hint: a dim last line (e.g. what a click does).
 */
export function tooltipElement(item, opts = {}) {
  const d = describeItem(item);
  const box = h('div', 'itip');
  box.style.setProperty('--tier', tierColor(item?.tier));
  box.append(h('b', 'itip-name', d.name));
  const where = d.kind === 'module'
    ? `${SLOT_NAMES[d.slot] || d.slot} module`
    : d.kind === 'mod'
      ? `Weapon mod · fits ${d.fits}`
      : (d.kind === 'armor' || d.kind === 'implant')
        ? `${SLOT_NAMES[d.kind]} · ${SLOT_NAMES[d.slot] || d.slot}`
        : SLOT_NAMES[d.kind] || d.kind || '';
  box.append(h('small', 'itip-tier', `T${item?.tier ?? '?'} ${d.tierName}${where ? ` · ${where}` : ''}`));
  const base = getBase(item?.base);
  // Programs and utilities already quote their description in the ability line.
  if (base?.desc && !base.program && !base.utility) box.append(h('p', 'itip-desc', base.desc));
  const nTraits = (item?.traits || []).length;
  const lines = d.lines;
  const baseLines = lines.slice(0, lines.length - nTraits);
  const traitLines = lines.slice(lines.length - nTraits);
  const ul = h('ul', 'itip-lines');
  for (const l of baseLines) ul.append(h('li', l.startsWith('Drawback') ? 'bad' : null, l));
  if (baseLines.length) box.append(ul);
  if (traitLines.length) {
    const tl = h('ul', 'itip-traits');
    for (const l of traitLines) tl.append(h('li', null, l));
    box.append(tl);
  }
  for (const l of opts.extra || []) box.append(h('p', 'itip-extra', l));
  if (opts.hint) box.append(h('p', 'itip-hint', opts.hint));
  return box;
}

// ------------------------------------------------------------------ loot crates

// Authored crate kits (V.2e-b): each kind is one merged vertex-coloured body mesh and one merged emissive trim mesh
// (plus the ground ring and beam), so a crate costs four draw calls. Bodies are dark or pale enough to separate from
// the grass; the glow trim carries the kind's colour; the beam carries the best item's tier colour. Tunables live in
// props-data.js (PROPS.crates, crateGlow, crateBeam, crateRing).

let kits = null;
function sharedGeo() {
  if (kits) return kits;
  const R = PROPS.crateRing;
  // One additive ground marker: a bright ring around a dim filled disc (vertex colours carry the two strengths).
  const ring = new THREE.RingGeometry(R.inner, R.outer, 40).rotateX(-Math.PI / 2);
  const disc = new THREE.CircleGeometry(R.inner, 32).rotateX(-Math.PI / 2);
  const tone = (g, v) => { const n = g.attributes.position.count, a = new Float32Array(n * 3).fill(v); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; };
  kits = {
    marker: merge([tone(ring.toNonIndexed(), 1), tone(disc.toNonIndexed(), 0.32)]),
    beam: new THREE.CylinderGeometry(0.02, 0.1, 6, 8, 1, true).translate(0, 3, 0),
    models: new Map(),
  };
  return kits;
}

/** The merged { body, glow } geometries of one crate kind (built once). */
function crateKit(kind) {
  const k = sharedGeo();
  let m = k.models.get(kind);
  if (m) return m;
  const st = PROPS.crates[kind] || PROPS.crates.crate;
  const B = [], G = [];
  const body = (w, h, d, color, t) => B.push(slab(w, h, d, color, SURF.plain, t));
  const glow = (w, h, d, t) => G.push(slab(w, h, d, '#ffffff', SURF.plain, t));
  const round = (geo, color, t, list = B) => list.push(place(prep(geo, color), t));
  if (kind === 'backpack') {
    round(new THREE.CapsuleGeometry(0.2, 0.32, 3, 10), st.body, { y: 0.4, sz: 0.68 });
    body(0.46, 0.16, 0.3, st.panel, { y: 0.5 });                                  // flap
    body(0.34, 0.22, 0.12, st.panel, { y: 0.08, z: 0.2 });                        // front pocket
    body(0.08, 0.5, 0.34, st.trim, { x: -0.16, y: 0.12 }); body(0.08, 0.5, 0.34, st.trim, { x: 0.16, y: 0.12 });  // straps
    body(0.12, 0.3, 0.1, st.panel, { x: -0.26, y: 0.14, z: 0.05 }); body(0.12, 0.3, 0.1, st.panel, { x: 0.26, y: 0.14, z: 0.05 }); // side pockets
    round(new THREE.CylinderGeometry(0.11, 0.11, 0.56, 10).rotateZ(Math.PI / 2).translate(0, 0.86, 0), st.panel, {});  // bedroll
    glow(0.3, 0.035, 0.02, { y: 0.2, z: 0.265 });                                // tag strip on the pocket
    glow(0.05, 0.12, 0.02, { x: -0.1, y: 0.55, z: 0.155 }); glow(0.05, 0.12, 0.02, { x: 0.1, y: 0.55, z: 0.155 });  // buckles
    round(new THREE.CylinderGeometry(0.085, 0.085, 0.04, 10).rotateZ(Math.PI / 2).translate(0.3, 0.86, 0), '#ffffff', {}, G);
    round(new THREE.CylinderGeometry(0.085, 0.085, 0.04, 10).rotateZ(Math.PI / 2).translate(-0.3, 0.86, 0), '#ffffff', {}, G);
  } else if (kind === 'supply') {
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; B.push(beam([Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42], [Math.cos(a) * 0.2, 0.3, Math.sin(a) * 0.2], 0.05, st.trim, SURF.plain)); }
    round(new THREE.CylinderGeometry(0.32, 0.37, 0.62, 8).translate(0, 0.52, 0), st.body, {});   // pod
    for (const y of [0.32, 0.72]) round(new THREE.CylinderGeometry(0.385, 0.385, 0.05, 8).translate(0, y, 0), st.trim, {});  // ribs
    round(new THREE.CylinderGeometry(0.14, 0.32, 0.22, 8).translate(0, 0.94, 0), st.panel, {});    // cap
    round(new THREE.CylinderGeometry(0.39, 0.39, 0.07, 8).translate(0, 0.52, 0), '#ffffff', {}, G);    // glowing band
    round(new THREE.SphereGeometry(0.13, 10, 8).translate(0, 1.1, 0), '#ffffff', {}, G);              // beacon dome
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; glow(0.03, 0.3, 0.2, { x: Math.sin(a) * 0.4, y: 0.26, z: Math.cos(a) * 0.4, ry: a }); }  // fins
  } else if (kind === 'kill') {
    body(0.6, 0.26, 0.42, st.body, { y: 0.02 });                                   // chest
    body(0.64, 0.1, 0.46, st.panel, { y: 0.28, rz: 0.04 });                         // lid, slightly ajar
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) body(0.07, 0.4, 0.07, st.trim, { x: sx * 0.3, z: sz * 0.21, y: 0.02 });
    body(0.62, 0.05, 0.44, st.trim, { y: 0.11 });                                  // band
    glow(0.66, 0.012, 0.075, { y: 0.385, ry: 0.72 }); glow(0.66, 0.012, 0.075, { y: 0.385, ry: -0.72 });   // glowing X
    glow(0.64, 0.03, 0.455, { y: 0.065 });                                         // base glow strip
    body(0.025, 0.62, 0.025, st.trim, { x: 0.28, z: -0.2 });                        // marker flag
    glow(0.2, 0.12, 0.012, { x: 0.38, y: 0.5, z: -0.2 });
  } else {
    body(0.9, 0.06, 0.64, st.trim, { y: 0 });                                       // skid
    body(0.8, 0.34, 0.58, st.body, { y: 0.06 });                                    // case
    for (const sz of [-1, 1]) body(0.54, 0.2, 0.02, st.panel, { y: 0.14, z: sz * 0.295 });   // front/back panels
    for (const sx of [-1, 1]) body(0.02, 0.2, 0.36, st.panel, { x: sx * 0.405, y: 0.14 });   // end panels
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) body(0.075, 0.4, 0.075, st.trim, { x: sx * 0.39, z: sz * 0.28, y: 0.04 });  // corner posts
    body(0.84, 0.08, 0.62, st.panel, { y: 0.4 });                                   // lid
    body(0.9, 0.025, 0.66, st.trim, { y: 0.4 });                                    // lid rim
    for (const sx of [-1, 1]) body(0.06, 0.05, 0.24, st.trim, { x: sx * 0.45, y: 0.27 });    // handles
    glow(0.82, 0.035, 0.6, { y: 0.245 });                                           // glowing seam around the case
    glow(0.4, 0.012, 0.05, { y: 0.488, ry: 0.5 }); glow(0.4, 0.012, 0.05, { y: 0.488, ry: -0.5 });  // lid emblem
    for (const sz of [-1, 1]) glow(0.1, 0.1, 0.03, { y: 0.34, z: sz * 0.305 });    // latches
  }
  m = { body: merge(B), glow: merge(G) };
  m.body.computeBoundingSphere(); m.glow.computeBoundingSphere();
  k.models.set(kind, m);
  return m;
}

const mats = new Map();
function mat(color, kind) {
  const key = `${kind}:${color}`;
  let m = mats.get(key);
  if (!m) {
    if (kind === 'glow') m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: PROPS.crateGlow, roughness: 0.3, toneMapped: true });
    else if (kind === 'marker') m = new THREE.MeshBasicMaterial({ color, vertexColors: true, transparent: true, opacity: PROPS.crateRing.opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    else m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: PROPS.crateBeam, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    mats.set(key, m);
  }
  return m;
}
let bodyMat = null;
const crateBodyMat = () => bodyMat || (bodyMat = surfaceMaterial({ space: 'object', roughness: 0.7, metalness: 0.12 }));

/** A crate model for a loot kind ('crate' | 'kill' | 'backpack' | 'supply'). Origin on the ground. */
export function crateModel(kind) {
  const k = sharedGeo();
  const st = PROPS.crates[kind] || PROPS.crates.crate;
  const root = new THREE.Group();
  const spin = new THREE.Group();
  root.add(spin);
  // Q.10: the Essentials Kit model for this kind when it is loaded (the ring and the beam keep the kind and tier colours);
  // otherwise, or for kinds without a model, the procedural crate.
  const pk = getPropKit(), slot = lootModel(kind in PROPS.crates ? kind : 'crate');
  const kitMesh = pk && slot && pk.has(slot.model) ? pk.mesh(slot.model, sizeScale(pk.dims(slot.model), slot.size), true, { color: st.glow, intensity: PROPKIT.lootGlow }) : null;
  if (kitMesh) {
    spin.add(kitMesh);
  } else {
    const kit = crateKit(kind in PROPS.crates ? kind : 'crate');
    const b = new THREE.Mesh(kit.body, crateBodyMat());
    const g = new THREE.Mesh(kit.glow, mat(st.glow, 'glow'));
    b.castShadow = g.castShadow = true;
    spin.add(b, g);
    spin.scale.setScalar(PROPS.crateScale);
  }
  const ring = new THREE.Mesh(k.marker, mat(st.glow, 'marker'));
  ring.position.y = 0.04;
  root.add(ring);
  const beamMesh = new THREE.Mesh(k.beam, mat(st.glow, 'beam'));
  root.add(beamMesh);
  root.userData = { spin, ring, beam: beamMesh };
  return root;
}

/** All loot crates in the scene, kept in step with loot / lootdel. */
export class CrateViews {
  constructor(scene) {
    this.scene = scene;
    this.crates = new Map(); // id → { data, obj }
  }

  set(c) {
    let v = this.crates.get(c.id);
    if (v && v.data.kind !== c.kind) { this.remove(c.id); v = null; }
    if (!v) {
      const obj = crateModel(c.kind);
      this.scene.add(obj);
      v = { data: c, obj, phase: (c.id * 1.7) % (Math.PI * 2) };
      this.crates.set(c.id, v);
    }
    v.data = c;
    v.obj.position.set(c.x, c.y, c.z);
    // The beam takes the colour of the best item inside.
    const best = Math.max(1, ...c.items.map((it) => it.tier || 1));
    v.obj.userData.beam.material = mat(tierColor(best), 'beam');
    v.obj.userData.beam.scale.y = 0.4 + best * 0.25;
  }

  remove(id) {
    const v = this.crates.get(id);
    if (!v) return;
    this.scene.remove(v.obj);
    this.crates.delete(id);
  }

  clear() { for (const id of [...this.crates.keys()]) this.remove(id); }

  update(t) {
    for (const v of this.crates.values()) {
      const { spin, ring } = v.obj.userData;
      spin.rotation.y = t * 0.6 + v.phase;
      spin.position.y = 0.08 + Math.sin(t * 2 + v.phase) * 0.05;
      ring.scale.setScalar(1 + Math.sin(t * 3 + v.phase) * 0.08);
    }
  }

  /** Nearest crate within range of a point (horizontal and vertical), or null. */
  nearest(pos, range) {
    let best = null, bd = Infinity;
    for (const v of this.crates.values()) {
      const c = v.data;
      if (!c.items.length) continue;
      const d = Math.hypot(c.x - pos.x, c.z - pos.z);
      if (d <= range && Math.abs(c.y - pos.y) <= range && d < bd) { bd = d; best = c; }
    }
    return best;
  }
}

// ------------------------------------------------------------------ ability effects

/** Effect colour per program/utility (anything else falls back to the kind's colour). */
const FX_COLOR = {
  'program.cloak': '#b8a8ff', 'program.blink': '#38f2ff', 'program.wall': '#6ab8ff', 'program.scan': '#5dffc8',
  'program.jack': '#ff6a4a', 'program.overdrive': '#ffb238', 'program.beacon': '#ffe26a',
  'utility.stim': '#6dff7a', 'utility.mine': '#ff5a4a', 'utility.decoy': '#9ad8ff', 'utility.flare': '#ff4fd8', 'utility.repair': '#ffd24a',
};
const fxColor = (base) => FX_COLOR[base] || (base?.startsWith('utility.') ? '#9dff6a' : '#38f2ff');

const WALL_HEIGHT = 2.4, WALL_DEPTH = 0.35;   // presentation only; width comes from the catalog
const CLOAK_OPACITY = 0.12;

/**
 * Visuals for `ability` events: a flash and an expanding ring at the spot for everything, plus
 * a translucent wall (program.wall), a ghost soldier (utility.decoy) and a see-through model
 * (program.cloak) that last until the event's `until` (match time).
 */
export class AbilityFx {
  constructor(game) {
    this.g = game;
    this.timed = [];        // { obj, until, update? }
    this.cloaked = new Map(); // player id → until
    this.ghostMats = new WeakMap();
    this.ringGeo = new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2);
  }

  play(msg, now) {
    const g = this.g;
    const color = fxColor(msg.base);
    const pos = [msg.x ?? 0, msg.y ?? 0, msg.z ?? 0];
    g.effects.sprite(color, 2.2, [pos[0], pos[1] + 1, pos[2]], 0.35, 1.2);
    const radius = msg.base === 'program.scan' ? abilityParams({ base: msg.base, tier: 1 })?.radius ?? 10 : 3;
    const ring = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.position.set(pos[0], pos[1] + 0.15, pos[2]);
    g.effects.add(ring, msg.base === 'program.scan' ? 1.2 : 0.6, (o, k) => { o.scale.setScalar(0.3 + radius * k); o.material.opacity = 0.9 * (1 - k); });

    if (msg.base === 'program.blink' && msg.d) {
      // A streak back along the jump.
      const range = abilityParams({ base: msg.base, tier: 1 })?.range ?? 10;
      const from = [pos[0] - msg.d[0] * range, pos[1] + 1 - msg.d[1] * range, pos[2] - msg.d[2] * range];
      g.effects.beam?.(from, [pos[0], pos[1] + 1, pos[2]]);
      g.effects.sprite(color, 1.6, from, 0.3, 0.6);
    }
    const until = typeof msg.until === 'number' ? msg.until : null;
    if (msg.base === 'program.wall' && until !== null) this.wall(msg, color, until);
    if (msg.base === 'utility.decoy' && until !== null) this.decoy(msg, color, until);
    if (msg.base === 'program.cloak' && until !== null && msg.p != null) this.cloaked.set(msg.p, until);
    if (msg.base === 'utility.mine' || msg.base === 'utility.flare') {
      if (until !== null) this.marker(msg, color, until, msg.base === 'utility.flare');
    }
    if (until !== null && msg.base === 'utility.mine') this.kitProp(msg, 'utility.mine', until);
    else if (msg.base === 'utility.stim' || msg.base === 'utility.repair') this.kitProp(msg, msg.base, now + 1.2);
  }

  wall(msg, color, until) {
    const width = abilityParams({ base: 'program.wall', tier: 1 })?.width ?? 4;
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(width, WALL_HEIGHT, WALL_DEPTH),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide }),
    );
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color }));
    m.add(edge);
    m.position.set(msg.x, msg.y + WALL_HEIGHT / 2, msg.z);
    if (msg.d) m.rotation.y = Math.atan2(msg.d[0], msg.d[2]);
    this.addTimed(m, until, (o, t) => { o.material.opacity = 0.3 + Math.sin(t * 4) * 0.06; });
  }

  decoy(msg, color, until) {
    const holo = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
    const fig = new THREE.Group();
    const part = (geom, x, y, z) => { const o = new THREE.Mesh(geom, holo); o.position.set(x, y, z); fig.add(o); };
    part(new THREE.SphereGeometry(0.17, 12, 8), 0, 1.68, 0);
    part(new THREE.CylinderGeometry(0.22, 0.17, 0.62, 10), 0, 1.22, 0);
    part(new THREE.CylinderGeometry(0.08, 0.07, 0.8, 6), -0.12, 0.42, 0);
    part(new THREE.CylinderGeometry(0.08, 0.07, 0.8, 6), 0.12, 0.42, 0);
    part(new THREE.CylinderGeometry(0.06, 0.05, 0.6, 6), -0.3, 1.2, 0);
    part(new THREE.CylinderGeometry(0.06, 0.05, 0.6, 6), 0.3, 1.2, 0);
    fig.position.set(msg.x, msg.y, msg.z);
    if (msg.d) fig.rotation.y = Math.atan2(msg.d[0], msg.d[2]);
    this.addTimed(fig, until, (o, t) => { holo.opacity = 0.3 + Math.abs(Math.sin(t * 7)) * 0.25; o.position.y = msg.y + Math.sin(t * 3) * 0.03; });
  }

  /** Q.10: the Essentials Kit model of a deployed or used item (a mine on the ground, a syringe or health pack that rises and fades). No-op without the kit. */
  kitProp(msg, base, until) {
    const pk = getPropKit(), slot = effectModel(base);
    if (!pk || !slot || !pk.has(slot.model)) return;
    const obj = pk.mesh(slot.model, sizeScale(pk.dims(slot.model), slot.size), false);
    if (!obj) return;
    obj.position.set(msg.x, msg.y + (slot.ground ? 0.02 : 1.2), msg.z);
    if (msg.d) obj.rotation.y = Math.atan2(msg.d[0], msg.d[2]);
    const y0 = obj.position.y;
    this.addTimed(obj, until, slot.ground ? undefined : (o, t) => { o.position.y = y0 + Math.sin(t * 3) * 0.05; o.rotation.y += 0.04; });
  }

  marker(msg, color, until, tall) {
    const m = new THREE.Mesh(
      tall ? new THREE.CylinderGeometry(0.06, 0.2, 40, 6, 1, true).translate(0, 20, 0) : new THREE.CylinderGeometry(0.18, 0.22, 0.08, 10),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: tall ? 0.45 : 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    m.position.set(msg.x, msg.y + (tall ? 0 : 0.05), msg.z);
    this.addTimed(m, until, (o, t) => { o.material.opacity = (tall ? 0.35 : 0.6) + Math.sin(t * 6) * 0.2; });
  }

  addTimed(obj, until, update) {
    this.g.scene.add(obj);
    this.timed.push({ obj, until, update });
  }

  /** now: estimated match time. */
  update(now, t) {
    for (let i = this.timed.length - 1; i >= 0; i--) {
      const e = this.timed[i];
      if (now >= e.until) {
        this.g.scene.remove(e.obj);
        e.obj.traverse((o) => { if (o.userData.shared) return; o.geometry?.dispose(); o.material?.dispose?.(); });   // kit meshes share geometry and materials (Q.10)
        this.timed.splice(i, 1);
      } else e.update?.(e.obj, t);
    }
    for (const [id, until] of this.cloaked) {
      const b = id === this.g.myId ? { character: this.g.myBody } : this.g.bodies.get(id);
      const done = now >= until || !b;
      if (b?.character) { this.ghost(b.character.group, !done); b.faint = !done; }          // hpbars.js: no plate over a faint enemy
      if (done) this.cloaked.delete(id);
    }
  }

  /** Swap a model's materials for see-through copies (on) or back to the originals (off). */
  ghost(group, on) {
    group.traverse((o) => {
      if (!o.isMesh && !o.isSprite) return;
      if (on) {
        if (o.userData.cloakOrig) return;
        const orig = o.material;
        const swap = (m) => {
          let c = this.ghostMats.get(m);
          if (!c) {
            c = m.clone();
            c.transparent = true;
            c.opacity = CLOAK_OPACITY;
            if (m.opacityNode?.mul) { c.opacityNode = m.opacityNode.mul(CLOAK_OPACITY); c.alphaTest = 0; }   // hair cards
            c.depthWrite = false;
            this.ghostMats.set(m, c);
          }
          return c;
        };
        o.userData.cloakOrig = orig;
        o.material = Array.isArray(orig) ? orig.map(swap) : swap(orig);
      } else if (o.userData.cloakOrig) {
        o.material = o.userData.cloakOrig;
        delete o.userData.cloakOrig;
      }
    });
  }

  dispose() {
    for (const e of this.timed) this.g.scene.remove(e.obj);
    this.timed = [];
    for (const [id] of this.cloaked) {
      const b = id === this.g.myId ? { character: this.g.myBody } : this.g.bodies.get(id);
      if (b?.character) this.ghost(b.character.group, false);
    }
    this.cloaked.clear();
  }
}

