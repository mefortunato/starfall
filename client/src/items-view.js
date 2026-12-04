// How items look: loot crate models in the world, ability effects (program and utility use)
// and item tooltips. Pure presentation: every gameplay number (wall width, durations, ranges)
// comes from the shared catalog (shared/game/items.js) or from the match's messages.

import * as THREE from 'three';
import { describeItem, getBase, abilityParams } from '../../shared/game/items.js';

// ------------------------------------------------------------------ colours and names

/** Tier colours, index = tier - 1 (Standard, Refined, Superior, Prototype, Relic). */
export const TIER_COLORS = ['#c9d3dc', '#6dff7a', '#4aa8ff', '#c77dff', '#ffb238'];
export const tierColor = (tier) => TIER_COLORS[Math.min(5, Math.max(1, tier || 1)) - 1];

/** Short labels for slot ids. */
export const SLOT_NAMES = {
  armor: 'Armor', implant: 'Implant', mod: 'Weapon mod', program: 'Program', utility: 'Utility',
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
  const where = d.kind === 'module' ? `${SLOT_NAMES[d.slot] || d.slot} module` : d.kind === 'mod' ? `Weapon mod · fits ${d.fits}` : SLOT_NAMES[d.kind] || d.kind || '';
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

const CRATE_STYLE = {
  crate: { body: '#7a8aa6', glow: '#38f2ff' },
  kill: { body: '#a0606a', glow: '#ff5a4a' },
  backpack: { body: '#6f8a58', glow: '#9dff6a' },
  supply: { body: '#b09a62', glow: '#ffcf5a' },
};

let shared = null;
function geo() {
  if (shared) return shared;
  shared = {
    box: new THREE.BoxGeometry(0.7, 0.45, 0.5),
    lid: new THREE.BoxGeometry(0.74, 0.08, 0.54),
    band: new THREE.BoxGeometry(0.72, 0.06, 0.52),
    small: new THREE.BoxGeometry(0.5, 0.36, 0.4),
    cross: new THREE.BoxGeometry(0.06, 0.38, 0.42),
    pack: new THREE.BoxGeometry(0.46, 0.55, 0.28),
    pocket: new THREE.BoxGeometry(0.34, 0.2, 0.1),
    roll: new THREE.CylinderGeometry(0.1, 0.1, 0.5, 10).rotateZ(Math.PI / 2),
    pod: new THREE.CylinderGeometry(0.32, 0.38, 0.8, 8),
    podCap: new THREE.CylinderGeometry(0.2, 0.32, 0.18, 8),
    fin: new THREE.BoxGeometry(0.06, 0.4, 0.3),
    beam: new THREE.CylinderGeometry(0.015, 0.05, 6, 6, 1, true).translate(0, 3, 0),
    ring: new THREE.RingGeometry(0.55, 0.7, 32).rotateX(-Math.PI / 2),
  };
  return shared;
}
const mats = new Map();
function mat(color, kind) {
  const key = `${kind}:${color}`;
  let m = mats.get(key);
  if (!m) {
    if (kind === 'body') m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1 });
    else if (kind === 'glow') m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, roughness: 0.3 });
    else m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: kind === 'beam' ? 0.16 : 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    mats.set(key, m);
  }
  return m;
}

/** A crate model for a loot kind ('crate' | 'kill' | 'backpack' | 'supply'). Origin on the ground. */
export function crateModel(kind) {
  const g = geo();
  const st = CRATE_STYLE[kind] || CRATE_STYLE.crate;
  const body = mat(st.body, 'body'), glow = mat(st.glow, 'glow');
  const root = new THREE.Group();
  const spin = new THREE.Group();
  root.add(spin);
  const add = (geom, m, x, y, z, ry = 0) => { const o = new THREE.Mesh(geom, m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = true; spin.add(o); return o; };
  if (kind === 'backpack') {
    add(g.pack, body, 0, 0.32, 0);
    add(g.pocket, glow, 0, 0.22, 0.17);
    add(g.roll, glow, 0, 0.66, 0);
  } else if (kind === 'supply') {
    add(g.pod, body, 0, 0.4, 0);
    add(g.podCap, glow, 0, 0.89, 0);
    for (let i = 0; i < 4; i++) add(g.fin, glow, Math.sin(i * Math.PI / 2) * 0.36, 0.25, Math.cos(i * Math.PI / 2) * 0.36, i * Math.PI / 2);
  } else if (kind === 'kill') {
    add(g.small, body, 0, 0.18, 0);
    add(g.cross, glow, 0, 0.19, 0);
    add(g.cross, glow, 0, 0.19, 0, Math.PI / 2);
  } else {
    add(g.box, body, 0, 0.225, 0);
    add(g.lid, body, 0, 0.47, 0);
    add(g.band, glow, 0, 0.3, 0);
  }
  const ring = new THREE.Mesh(g.ring, mat(st.glow, 'add'));
  ring.position.y = 0.03;
  root.add(ring);
  const beam = new THREE.Mesh(g.beam, mat(st.glow, 'beam'));
  root.add(beam);
  root.userData = { spin, ring, beam };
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
        e.obj.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
        this.timed.splice(i, 1);
      } else e.update?.(e.obj, t);
    }
    for (const [id, until] of this.cloaked) {
      const b = id === this.g.myId ? { character: this.g.myBody } : this.g.bodies.get(id);
      const done = now >= until || !b;
      if (b?.character) this.ghost(b.character.group, !done);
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

