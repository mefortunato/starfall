// Structure models for both factions, plus their life on screen: rising while under
// construction, turret heads tracking targets, health bars, and burning when badly hurt.
//
// Every model fits the footprint its type declares in shared/game/data.js (the solids the
// simulation uses), faces +Z and stands on y = 0. The models themselves are in structures-aurex.js (with spire-aurex.js) and
// structures-unbound.js, cut from build-shapes.js. Their large surfaces carry the shader trim of structure-trim.js.
// Presets: quality.js `kitDetail` (small parts and decals) and `trimDetail`.

import * as THREE from 'three';
import { Builder } from './cities/kit.js';
import { AUREX } from './structures-aurex.js';
import { UNBOUND } from './structures-unbound.js';
import { tierDressing } from './stronghold-tiers.js';
import { STRUCTURES, TEAMS } from '../../shared/game/data.js';
import { getQuality } from './quality.js';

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

  /** The parts a stronghold's tier adds (stronghold-tiers.js). */
  setTier(tier) {
    if (tier === (this.tier ?? 1)) return;
    this.tier = tier;
    if (this.dressing) { this.inner.remove(this.dressing.group); this.dressing.dispose(); }
    this.dressing = tierDressing(TEAMS[this.s.team].faction, tier, getQuality().kitDetail >= 0.5);
    if (this.dressing) this.inner.add(this.dressing.group);
  }

  update(dt, t, camPos) {
    this.model.update(dt, t);
    this.dressing?.update(dt, t);
    if (this.model.head && this.aim !== null) {
      const local = this.aim - this.s.rot;
      const h = this.model.head;
      h.rotation.y += Math.atan2(Math.sin(local - h.rotation.y), Math.cos(local - h.rotation.y)) * Math.min(1, dt * 8);
    }
    if (this.fire) {
      this.fire.children.forEach((f, i) => { f.scale.setScalar(0.8 + Math.sin(t * 11 + i * 2) * 0.25); });
    }
    const dmg = this.s.hp < (this.s.maxHp || this.def.hp) * 0.995 || this.s.progress < 1;
    const near = camPos.distanceToSquared(this.group.position) < 90 * 90;
    this.bar.visible = this.showBar || (dmg && near);
  }

  dispose() {
    this.scene.remove(this.group);
    this.model.dispose();
    this.dressing?.dispose();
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
