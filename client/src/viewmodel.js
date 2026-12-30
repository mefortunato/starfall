// First-person weapon models, held in front of the camera, with sway, bob and recoil.
// Also used (smaller) as the gun in remote soldiers' hands.

import * as THREE from 'three';
import { TEAMS, WEAPONS } from '../../shared/game/data.js';
import { makeFlareTexture } from './vfx-materials.js';
import { TEAM_FX, NEUTRAL_FX, FIRE } from './vfx-data.js';
import { arsenalModel, onArsenal } from './arsenal.js';
import { VIEW, PLAIN_HOLDS, KIND_OF } from './arsenal-data.js';
import { isMelee } from '../../shared/game/melee-data.js';
import { BladeLayer } from './blade-moves.js';
import { makeArms } from './q-arms.js';

let flareTex = null;
const MUZZLE_LIFE = 0.075;   // s the first-person flash lives; it ramps up over the first third (anticipation), then cools

const cache = new Map();
function m(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!cache.has(key)) cache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.4, ...opts }));
  return cache.get(key);
}
const glow = (c) => m(c, { emissive: c, emissiveIntensity: 1.8, metalness: 0 });

function box(g, mat, w, h, d, x, y, z, rx = 0) {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  o.position.set(x, y, z);
  o.rotation.x = rx;
  g.add(o);
  return o;
}
function tube(g, mat, r1, r2, len, x, y, z) {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, 10).rotateX(Math.PI / 2), mat);
  o.position.set(x, y, z);
  g.add(o);
  return o;
}

/**
 * Gun model for a weapon id (and gear tier 1..5); the muzzle is at the returned group's userData.muzzle and the ejection port
 * at userData.eject (local). Our own model when the file has loaded (arsenal.js), else the plain built-in one
 * below (file missing or `?procgun`). The models share geometry and materials: dispose with `disposeGun`.
 */
export function gunModel(weapon, team, tier = 1) {
  const g = arsenalModel(weapon, team, tier) || procGunModel(weapon, team), kind = KIND_OF[weapon] || 'rifle';
  g.userData.holds ||= PLAIN_HOLDS[kind]; g.userData.view ||= VIEW[kind];   // the plain weapons are held the same way
  g.userData.weapon = weapon;   // Q.2: the held model says which weapon it is (a character holds a blade differently from a rifle)
  return g;
}

/** Free a gun made by gunModel (our models' geometry and materials are shared and stay). */
export function disposeGun(obj) {
  obj?.traverse((o) => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); });
}

/** The procedural gun (the fallback and the `?procgun` look). */
export function procGunModel(weapon, team) {
  const g = new THREE.Group();
  const aurex = TEAMS[team].faction === 'aurex';
  const body = m(aurex ? '#dfe4ec' : '#6b5a4a');
  const dark = m(aurex ? '#2a3040' : '#2a2420');
  const trim = aurex ? glow('#38e1ff') : glow('#ff7a3a');
  let muzzle = -0.5;
  switch (weapon) {
    case 'pistol':
      box(g, body, 0.06, 0.08, 0.24, 0, 0, -0.1);
      box(g, dark, 0.05, 0.12, 0.06, 0, -0.08, 0, 0.25);
      box(g, trim, 0.062, 0.015, 0.16, 0, 0.03, -0.12);
      muzzle = -0.23;
      break;
    case 'carbine':
      box(g, body, 0.07, 0.1, 0.55, 0, 0, -0.2);
      tube(g, dark, 0.02, 0.02, 0.25, 0, 0.01, -0.58);
      box(g, dark, 0.05, 0.14, 0.07, 0, -0.1, -0.22, 0.2);
      box(g, dark, 0.05, 0.12, 0.06, 0, -0.08, 0.02, 0.3);
      box(g, trim, 0.072, 0.015, 0.4, 0, 0.045, -0.22);
      box(g, dark, 0.04, 0.05, 0.12, 0, 0.08, -0.12);
      muzzle = -0.72;
      break;
    case 'scatter':
      tube(g, dark, 0.035, 0.035, 0.6, -0.03, 0, -0.35);
      tube(g, dark, 0.035, 0.035, 0.6, 0.03, 0, -0.35);
      box(g, body, 0.12, 0.1, 0.3, 0, -0.03, -0.05);
      box(g, body, 0.08, 0.06, 0.2, 0, -0.07, -0.42);
      box(g, trim, 0.122, 0.02, 0.2, 0, 0.02, -0.05);
      muzzle = -0.66;
      break;
    case 'rail':
      box(g, body, 0.08, 0.1, 0.9, 0, 0, -0.35);
      for (let i = 0; i < 4; i++) {
        const o = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 16), glow('#7f9bff'));
        o.position.set(0, 0, -0.45 - i * 0.12);
        g.add(o);
      }
      box(g, dark, 0.05, 0.13, 0.07, 0, -0.1, -0.05, 0.25);
      tube(g, dark, 0.035, 0.035, 0.2, 0, 0.1, -0.2);
      muzzle = -0.82;
      break;
    case 'launcher':
      tube(g, body, 0.09, 0.09, 0.95, 0, 0.02, -0.3);
      tube(g, dark, 0.1, 0.1, 0.08, 0, 0.02, -0.78);
      box(g, dark, 0.05, 0.14, 0.07, 0, -0.12, -0.15, 0.2);
      box(g, trim, 0.03, 0.03, 0.5, 0.09, 0.07, -0.3);
      muzzle = -0.82;
      break;
    case 'blade': {
      // The plain service blade: a steel blade on a short hilt, no glow.
      const w = new THREE.Group();
      w.rotation.x = 0.35;
      g.add(w);
      box(w, dark, 0.045, 0.045, 0.2, 0, 0, 0);
      box(w, body, 0.09, 0.02, 0.035, 0, 0, -0.11);
      box(w, m('#b9c2cc', { metalness: 0.8, roughness: 0.35 }), 0.02, 0.05, 0.6, 0, 0.005, -0.43);
      muzzle = -0.75;
      break;
    }
    case 'arcblade': {
      // A hilt with a blade of light, tilted up a little (the inner group keeps the tilt when the view model animates).
      const w = new THREE.Group();
      w.rotation.x = 0.35;
      g.add(w);
      box(w, dark, 0.045, 0.045, 0.22, 0, 0, 0);
      box(w, trim, 0.07, 0.025, 0.04, 0, 0, -0.12);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.05, 0.7), glow(aurex ? '#8fe8ff' : '#ff9a5a'));
      blade.position.set(0, 0.005, -0.5);
      w.add(blade);
      const core = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.03, 0.66), m('#ffffff', { emissive: '#ffffff', emissiveIntensity: 2.5, metalness: 0 }));
      core.position.set(0, 0.005, -0.5);
      w.add(core);
      muzzle = -0.85;
      break;
    }
    case 'breaker': {
      // A two-handed maul: a long haft and a heavy head with a glowing band.
      const w = new THREE.Group();
      w.rotation.x = 0.5;
      g.add(w);
      tube(w, dark, 0.028, 0.028, 0.95, 0, 0, -0.3);
      box(w, body, 0.2, 0.17, 0.2, 0, 0.02, -0.82);
      box(w, trim, 0.215, 0.04, 0.215, 0, 0.02, -0.82);
      box(w, dark, 0.16, 0.12, 0.05, 0, 0.02, -0.97);
      box(w, dark, 0.05, 0.05, 0.12, 0, 0, 0.14);
      muzzle = -0.95;
      break;
    }
    case 'ram': {
      // The Breach Ram: a short haft and a heavy piston head with glowing charge bands.
      const w = new THREE.Group();
      w.rotation.x = 0.25;
      g.add(w);
      tube(w, dark, 0.035, 0.035, 0.75, 0, 0, -0.2);
      tube(w, body, 0.13, 0.13, 0.36, 0, 0.01, -0.74);
      box(w, trim, 0.29, 0.045, 0.29, 0, 0.01, -0.64);
      box(w, trim, 0.29, 0.045, 0.29, 0, 0.01, -0.84);
      tube(w, dark, 0.15, 0.15, 0.06, 0, 0.01, -0.95);
      box(w, dark, 0.06, 0.06, 0.12, 0, 0, 0.16);
      muzzle = -0.98;
      break;
    }
    case 'mender':
      box(g, body, 0.08, 0.09, 0.3, 0, 0, -0.1);
      tube(g, dark, 0.03, 0.05, 0.18, 0, 0, -0.33);
      { const tip = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 0), glow('#7dffb0')); tip.position.set(0, 0, -0.44); g.add(tip); }
      box(g, dark, 0.05, 0.12, 0.06, 0, -0.08, 0, 0.25);
      muzzle = -0.46;
      break;
    case 'grenade': {
      const o = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), m('#3a4030'));
      g.add(o);
      box(g, glow('#ff3030'), 0.03, 0.03, 0.03, 0, 0.07, 0);
      muzzle = -0.1;
      break;
    }
    default:
      box(g, body, 0.06, 0.08, 0.3, 0, 0, -0.1);
  }
  g.userData.muzzle = new THREE.Vector3(0, 0, muzzle);
  g.userData.eject = new THREE.Vector3(0.04, 0.03, muzzle * 0.35);
  return g;
}

/** The local player's weapon, parented to the camera. */
export class ViewModel {
  constructor(camera, team) {
    this.camera = camera;
    this.team = team;
    this.root = new THREE.Group();
    camera.add(this.root);
    this.current = null;
    this.weapon = null;
    this.kick = 0;
    this.swingT = 0;         // 1 → 0 over the swing (melee weapons)
    this.swingDir = 1;       // alternate the stroke each swing
    this.bob = 0;
    this.switchT = 0;
    this.switchFor = 0.25;
    this.flash = new THREE.PointLight('#ffd27a', 0, 6);
    this.flash.position.set(0.2, -0.2, -0.45);
    this.root.add(this.flash);
    // Muzzle flash: a star sprite and a hot core at the barrel (additive, HDR so only the core blooms).
    flareTex ||= makeFlareTexture();
    const spriteMat = (hdr) => new THREE.SpriteMaterial({ map: flareTex, color: new THREE.Color(hdr, hdr, hdr), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
    this.flare = new THREE.Sprite(spriteMat(1.5));
    this.flareCore = new THREE.Sprite(spriteMat(1.9));
    this.flare.renderOrder = this.flareCore.renderOrder = 999;
    this.flare.visible = this.flareCore.visible = false;
    this.flashT = 0;         // 1 -> 0 over MUZZLE_LIFE
    this.flashSize = 0.4;
    this.tier = 1;           // gear tier shown on the gun (sights, trim glow); setTier
    this.viewPlace = null;   // the weapon's first-person placement (arsenal-data.js VIEW)
    this.offArsenal = onArsenal(() => this.refresh());   // the models finished loading after the weapon was drawn: swap it in
  }

  /** Q.4: the soldier's own forearms (race and faction armour, skin tone), drawn with the weapon. `look` is q-race-data.js pickLook. */
  setArms(faction, look, hands, cosmetics) {
    this.arms?.group.removeFromParent();
    this.arms?.dispose();
    this.arms = look ? makeArms(faction, look, hands, cosmetics) : null;
    if (this.arms) { this.root.add(this.arms.group); this.armsFor(this.weapon); }
  }

  /** The gauntlets others see on my soldier: { f, t } or null. */
  setGauntlets(piece) { this.arms?.setHands(piece); }

  armsFor(weapon) {
    this.arms?.setWeapon(this.current);
  }

  /** Show the gun for gear tier `tier` (1..5): upgrades add a sight or scope and brighten the trim. */
  setTier(tier) {
    if (tier === this.tier) return;
    this.tier = tier;
    this.refresh();
  }

  /** Rebuild the held gun (after the kit loaded or the tier changed). */
  refresh() {
    const w = this.weapon;
    if (!w) return;
    this.weapon = null;
    this.set(w);
    this.switchT = 0;
  }

  set(weapon) {
    if (weapon === this.weapon) return;
    this.weapon = weapon;
    if (this.current) {
      this.flare.removeFromParent(); this.flareCore.removeFromParent();   // the sprites share a geometry: keep them out of the dispose
      this.root.remove(this.current);
      disposeGun(this.current);
    }
    this.current = weapon ? gunModel(weapon, this.team, this.tier) : null;
    this.viewPlace = this.current?.userData.view ?? null;
    if (this.current) {
      if (this.viewPlace) this.current.scale.setScalar(this.viewPlace.scale);
      this.root.add(this.current);
      this.flare.position.copy(this.current.userData.muzzle);
      this.flareCore.position.copy(this.current.userData.muzzle);
      this.current.add(this.flare, this.flareCore);
    }
    const tint = (TEAM_FX[this.team] || NEUTRAL_FX);
    const c = new THREE.Color(WEAPONS[weapon]?.tracer || tint.core).lerp(new THREE.Color(tint.core), 0.5);
    this.flare.material.color.copy(c).multiplyScalar(1.5);
    this.flareCore.material.color.set(tint.hot).multiplyScalar(1.7);
    this.flashSize = (FIRE[weapon] || FIRE.fallback).flash * 0.27;
    this.switchT = this.switchFor = 0.25;
    this.armsFor(weapon);
  }

  /** The weapon in hand comes up over `seconds` (the draw of a switch, arsenal.js). */
  draw(seconds) { if (seconds > 0) this.switchT = this.switchFor = seconds; }

  fire(strength = 1) {
    this.kick = Math.min(1.5, this.kick + strength);
    if (this.weapon === 'mender') return;   // a beam tool: no muzzle flash
    this.flash.intensity = 2.5;      // a short warm light on the gun, low enough not to lift the ground
    this.flashT = 1;
  }

  /** The muzzle star: grows from a small point for the first third of its life (the build-up), then shrinks and fades. */
  updateFlash(dt) {
    if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt / MUZZLE_LIFE);
    const on = this.flashT > 0 && !!this.current;
    this.flare.visible = this.flareCore.visible = on;
    if (!on) return;
    const k = 1 - this.flashT, up = Math.min(1, k / 0.33), down = k < 0.33 ? 1 : 1 - (k - 0.33) / 0.67;
    const size = this.flashSize * (0.35 + 0.65 * up) * (0.55 + 0.45 * down);
    this.flare.scale.setScalar(size * 1.6);
    this.flareCore.scale.setScalar(size * 0.7);
    this.flare.material.opacity = down;
    this.flareCore.material.opacity = Math.min(1, down * 1.2);
    this.flare.material.rotation = k * 3;
  }

  /** A melee swing: the weapon sweeps across the view (alternating sides) and settles back. */
  swing(heavy = false) {
    this.swingT = 1;
    this.swingHeavy = heavy;
    this.swingDir = -this.swingDir;
    this.flash.intensity = 0;
    this.flashT = 0;
  }

  /** Fight with the authored blade moves of set `name` (blade-moves.js) from now on; systems/guard.js drives the layer that is returned. */
  setFight(name, lamp = null) {
    this.fight = name ? new BladeLayer(name, 'view') : null;
    if (lamp && !this.lamp) { this.lamp = new THREE.PointLight(lamp.color, lamp.power, lamp.reach, 1); this.lamp.position.set(...lamp.at); this.root.add(this.lamp); }
    return this.fight;
  }

  /** Work with the hands (systems/work.js): `layer` (work-moves.js WorkLayer, side 'view') says where `tool` is held; without a tool the weapon itself is worked with. null: the weapon again. */
  setWork(layer, tool = null) {
    if (this.tool) { this.tool.removeFromParent(); disposeGun(this.tool); }
    if (this.current) this.current.visible = true;
    this.work = layer; this.tool = tool;
    if (tool) { tool.visible = false; this.root.add(tool); }
  }

  /** The weapon or the tool where the work layer wants it, the hands on it. */
  poseWork(dt) {
    const L = this.work, o = L.update(dt), c = this.current;
    if (this.tool) {
      const up = L.tooled;
      this.tool.visible = up;
      if (c) c.visible = !up;
      if (up) { this.tool.position.copy(o.pos); this.tool.quaternion.copy(o.q); this.arms?.follow(this.tool); return; }
      if (c) { c.position.lerp(L.stow.pos, L.away); c.quaternion.slerp(L.stow.q, L.away); }
    } else if (c) { c.position.lerp(o.pos, L.weight); c.quaternion.slerp(o.q, L.weight); }
    this.arms?.follow(c);
  }

  /** World position of the muzzle (for tracers). */
  muzzle(out) {
    if (!this.current) return out.set(0, 0, 0).applyMatrix4(this.camera.matrixWorld);
    this.current.updateWorldMatrix(true, false);
    return out.copy(this.current.userData.muzzle).applyMatrix4(this.current.matrixWorld);
  }

  /** World position of the ejection port (for shell casings). */
  eject(out) {
    if (!this.current) return out.set(0, 0, 0).applyMatrix4(this.camera.matrixWorld);
    this.current.updateWorldMatrix(true, false);
    return out.copy(this.current.userData.eject).applyMatrix4(this.current.matrixWorld);
  }

  /** `sway` (view-feel.js): how the weapon and the hands on it, together, trail the view: { x, y, z, rx, ry, rz }. Without it the weapon bobs by itself. */
  update(dt, speed, visible, sway = null) {
    this.root.visible = visible;
    if (sway) { this.root.position.set(sway.x, sway.y, sway.z); this.root.rotation.set(sway.rx, sway.ry, sway.rz); } else { this.root.position.set(0, 0, 0); this.root.rotation.set(0, 0, 0); }
    this.kick = Math.max(0, this.kick - dt * 6);
    this.swingT = Math.max(0, this.swingT - dt * (this.swingHeavy ? 2.6 : 4.2));
    this.switchT = Math.max(0, this.switchT - dt);
    this.flash.intensity = Math.max(0, this.flash.intensity - dt * 80);
    this.updateFlash(dt);
    this.bob += dt * (speed > 0.5 && !sway ? 6 + speed * 0.5 : 1.5);
    const amp = speed > 0.5 && !sway ? Math.min(speed / 16, 1) * 0.010 : 0.0017;
    if (this.current) {
      const vp = this.viewPlace;
      this.current.position.set(Math.sin(this.bob) * amp + (vp ? vp.pos[0] : 0), Math.abs(Math.cos(this.bob)) * amp - this.switchT / this.switchFor * 0.225 + (vp ? vp.pos[1] : 0), this.kick * 0.035 + (vp ? vp.pos[2] : 0));
      this.current.rotation.x = this.kick * 0.12 + (vp ? vp.rot[0] : 0);
      this.current.rotation.y = vp ? vp.rot[1] : 0;
      this.current.rotation.z = vp ? vp.rot[2] : 0;
      if (this.swingT > 0) {
        // Raise, then sweep down and across: a short wind-up, then a fast stroke.
        const k = 1 - this.swingT, sweep = Math.sin(k * Math.PI), across = (k - 0.5) * 2;
        const a = this.swingHeavy ? 1.5 : 1;
        this.current.rotation.x += (k < 0.25 ? (k / 0.25) * 0.6 : 0.6 - ((k - 0.25) / 0.75) * 1.9) * a;
        this.current.rotation.y = -across * 0.9 * a * this.swingDir;
        this.current.rotation.z = across * 0.6 * a * this.swingDir;
        this.current.position.z -= sweep * 0.08 * a;
        this.current.position.x += across * 0.08 * this.swingDir;
      }
    }
    const fight = this.fight && /^(blade|maul)$/.test(this.current?.userData.holds?.kind) ? this.fight : null;
    if (fight) {
      const o = fight.update(dt), k = fight.knock.x, calm = fight.busy ? 0.35 : 1, c = this.current;
      c.position.set(o.pos.x + Math.sin(this.bob) * amp * calm + k * 0.12, o.pos.y + Math.abs(Math.cos(this.bob)) * amp * calm - this.switchT / this.switchFor * 0.225 + k * 0.18, o.pos.z + k * 0.6);
      c.quaternion.copy(o.q);
    }
    if (this.work?.active) { this.poseWork(dt); return; }
    this.arms?.follow(this.current, fight?.out);   // the hands stay on the weapon, the arms reach for them
  }

  dispose() {
    this.offArsenal?.();
    this.setWork(null);
    if (this.current) {
      this.flare.removeFromParent(); this.flareCore.removeFromParent();
      this.root.remove(this.current);
      disposeGun(this.current);
      this.current = null;
    }
    this.arms?.dispose?.();
    this.flare?.material?.dispose?.();
    this.flareCore?.material?.dispose?.();
    this.root.removeFromParent();
  }
}
