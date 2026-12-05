// The soldier: first-person movement, aiming and shooting. Moves itself instantly (the server
// checks it) and fires instantly with local tracers; the server resolves the real hits.

import * as THREE from 'three';
import { ANIM, TICK_RATE, WALK_SPEED } from '../../shared/constants.js';
import { WEAPONS, PRIMARIES } from '../../shared/game/data.js';
import {
  makeArsenal, canFire, consume, startReload, selectWeapon, shotDirections, update as updateArsenal,
} from '../../shared/game/arsenal.js';
import { moveBody, raceBody } from '../../shared/game/physics.js';
import { NEUTRAL_STATS } from '../../shared/game/stats.js';
import { weaponFx, shotPlan, prepareShot, afterShot } from '../../shared/game/systems/weapon-mods.js';
import { WEAPON_MODS } from '../../shared/game/weapon-mods-data.js';
import { ViewModel } from './viewmodel.js';
import { sfx } from './sfx.js';

const RECOIL = { pistol: 0.012, carbine: 0.007, scatter: 0.05, rail: 0.06, launcher: 0.045, grenade: 0, mender: 0 };
const SENS = 0.0022;

export class Soldier {
  constructor(game) {
    this.g = game;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.onGround = true;
    this.yaw = 0;
    this.pitch = 0;
    this.anim = ANIM.IDLE;
    this.arsenal = null;
    this.alive = false;
    // Third person by default; V or right-click switches, and the choice is remembered.
    this.thirdPerson = (() => { try { return localStorage.getItem('starfall.view') !== 'first'; } catch { return true; } })();
    this.firedThisPress = false;
    this.sendT = 0;
    this.viewModel = new ViewModel(game.camera, game.team);
    this.body = raceBody(game.race);
    this.last = 'pistol';
    this.speed = 0;
  }

  get now() { return performance.now() / 1000; }

  /** The local player's stats, as the match last sent them (client/src/systems/stats.js). */
  get stats() { return this.g.stats || NEUTRAL_STATS; }

  /**
   * Item effects for the weapon in hand (weapon mods, steady spread, no sprint), computed from the
   * inventory the match last sent (client/src/systems/inventory.js), cached until it changes.
   */
  get fx() {
    const inv = this.g.systems?.find((s) => s.id === 'inventory')?.state?.inv, cur = this.arsenal?.cur;
    if (this._fx?.inv !== inv || this._fx?.cur !== cur) {
      const items = inv?.eq ? Object.values(inv.eq).flat().filter(Boolean) : [];
      this._fx = { inv, cur, fx: weaponFx(items, cur) };
    }
    return this._fx.fx;
  }

  spawn(pos, yaw, items) {
    this.pos.fromArray(pos);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.alive = true;
    const loadout = {
      primary: items.find((i) => PRIMARIES.includes(i)) || null,
      mender: items.includes('mender'), grenades: items.includes('grenade'),
    };
    this.arsenal = makeArsenal(loadout, this.stats);
    this.viewModel.set(this.arsenal.cur);
  }

  die() {
    this.alive = false;
    this.viewModel.set(null);
  }

  look(dx, dy) {
    this.yaw -= dx * SENS;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy * SENS));
  }

  select(id) {
    if (!this.alive || !this.arsenal) return;
    const prev = this.arsenal.cur;
    if (selectWeapon(this.arsenal, id)) {
      this.last = prev;
      this.viewModel.set(id);
      this.g.net.send({ t: 'sel', w: id });
      sfx.ui();
    }
  }

  selectSlot(slot) {
    const id = this.arsenal?.items.find((i) => WEAPONS[i].slot === slot);
    if (id) this.select(id);
  }

  cycle(dir) {
    if (!this.arsenal) return;
    const items = this.arsenal.items;
    const i = items.indexOf(this.arsenal.cur);
    this.select(items[(i + dir + items.length) % items.length]);
  }

  reload() {
    if (this.alive && startReload(this.arsenal, this.now)) this.g.net.send({ t: 'reload' });
  }

  forward(out) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  eye(out) { return out.set(this.pos.x, this.pos.y + this.g.race.height * 0.9, this.pos.z); }

  update(dt) {
    const g = this.g, keys = g.keys;
    if (!this.alive) return;
    const typing = g.chatting;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let wx = 0, wz = 0;
    if (!typing) {
      if (keys.has('KeyW') || keys.has('ArrowUp')) { wx += fx; wz += fz; }
      if (keys.has('KeyS') || keys.has('ArrowDown')) { wx -= fx; wz -= fz; }
      if (keys.has('KeyD') || keys.has('ArrowRight')) { wx += rx; wz += rz; }
      if (keys.has('KeyA') || keys.has('ArrowLeft')) { wx -= rx; wz -= rz; }
    }
    const l = Math.hypot(wx, wz);
    if (l > 0) { wx /= l; wz /= l; }
    const sprint = !typing && (keys.has('ShiftLeft') || keys.has('ShiftRight')) && !g.mouse.left && !this.fx.noSprint;
    const jump = !typing && keys.has('Space');
    const stats = this.stats;
    this.speed = moveBody(this, wx, wz, sprint, jump, dt, g.race, g.terrain, g.colliders, this.body, g.map.radius, stats);
    this.anim = !this.onGround ? ANIM.AIR : this.speed > WALK_SPEED * g.race.speed * stats.speed + 1 ? ANIM.RUN : this.speed > 0.5 ? ANIM.WALK : ANIM.IDLE;

    updateArsenal(this.arsenal, this.now);
    if (g.mouse.left && g.locked) {
      const w = WEAPONS[this.arsenal.cur];
      if (w.auto || !this.firedThisPress) this.tryFire();
    } else this.firedThisPress = false;
    // Out of grenades: back to the last gun.
    if (this.arsenal.cur === 'grenade' && this.arsenal.ammo.grenade <= 0) this.select(this.arsenal.items[0]);

    this.sendT -= dt;
    if (this.sendT <= 0) {
      this.sendT = 1 / TICK_RATE;
      const p = this.pos;
      g.net.send({ t: 's', p: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)], r: +this.yaw.toFixed(3), pi: +this.pitch.toFixed(3), a: this.anim });
    }
  }

  toggleView() {
    this.thirdPerson = !this.thirdPerson;
    try { localStorage.setItem('starfall.view', this.thirdPerson ? 'third' : 'first'); } catch { /* private mode */ }
  }

  tryFire() {
    const g = this.g, a = this.arsenal, now = this.now;
    if (!canFire(a, now)) {
      if (a.ammo[a.cur] <= 0 && !a.reloading && WEAPONS[a.cur].mag) this.reload();
      return;
    }
    const id = a.cur, w = WEAPONS[id], fx = this.fx;
    prepareShot(a, fx, now); // burst cadence and overcharge, as the match computes them
    consume(a, now);
    afterShot(a, fx);
    this.firedThisPress = true;
    const eye = this.eye(new THREE.Vector3());
    const dir = this.aimDir(eye);
    let spread = (g.race.id === 'terran' ? 0.75 : 1) * this.stats.spread;
    if (!this.onGround) spread *= 2; else if (this.speed > 9) spread *= 1.8; else if (this.speed > 1) spread *= 1.3;
    const plan = shotPlan(fx, id, this.onGround && this.speed < WEAPON_MODS.stillSpeed); // slug, pellets, steady spread
    const dirs = shotDirections(id, [dir.x, dir.y, dir.z], Math.random, spread * plan.spreadMul, plan.pellets);
    const o = [+eye.x.toFixed(3), +eye.y.toFixed(3), +eye.z.toFixed(3)];
    g.net.send({ t: 'fire', w: id, o, d: dirs.map((d) => d.map((v) => +v.toFixed(4))) });

    const muzzle = this.thirdPerson ? eye.clone().addScaledVector(dir, 0.8) : this.viewModel.muzzle(new THREE.Vector3());
    if (w.beam) {
      const hit = g.trace(o, dirs[0], w.range, true);
      if (hit.friendly) g.effects.beam(muzzle.toArray(), hit.end);
      sfx.mend();
    } else if (!w.projectile) {
      for (const d of dirs) {
        const hit = g.trace(o, d, plan.range);
        g.effects.tracer(muzzle.toArray(), hit.end, id);
      }
      g.effects.muzzle(muzzle.toArray(), id);
      sfx.shot(id);
    } else {
      sfx.shot(id);
    }
    const kick = RECOIL[id] * (g.race.id === 'terran' ? 0.75 : 1);
    this.pitch = Math.min(1.5, this.pitch + kick);
    this.yaw += (Math.random() - 0.5) * kick * 0.5;
    this.viewModel.fire(w.beam ? 0.05 : Math.min(1, kick * 20 + 0.2));
  }

  /** Aim direction: straight ahead in first person, at the crosshair's target in third person. */
  aimDir(eye) {
    const f = this.forward(new THREE.Vector3());
    if (!this.thirdPerson) return f;
    const cam = this.g.camera.position;
    const hit = this.g.trace(cam.toArray(), f.toArray(), 300);
    return new THREE.Vector3().fromArray(hit.end).sub(eye).normalize();
  }

  /** Places the camera: at the eyes, or over the shoulder. */
  camera(cam, dt) {
    const eye = this.eye(new THREE.Vector3());
    if (!this.thirdPerson) {
      cam.position.copy(eye);
    } else {
      const f = this.forward(new THREE.Vector3());
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const want = eye.clone().addScaledVector(f, -4.2).addScaledVector(right, 0.9).add(new THREE.Vector3(0, 0.5, 0));
      // Pull in in front of walls.
      const dir = want.clone().sub(eye);
      const len = dir.length();
      dir.divideScalar(len);
      const hit = this.g.trace(eye.toArray(), dir.toArray(), len, false, true);
      cam.position.copy(eye).addScaledVector(dir, Math.max(0.5, hit.t - 0.4));
    }
    cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    this.viewModel.update(dt, this.speed, this.alive && !this.thirdPerson);
  }
}
