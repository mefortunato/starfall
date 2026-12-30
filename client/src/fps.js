// The soldier: movement and camera (input in controls.js, camera in camera-rig.js). Moves itself instantly (the server checks it). Fighting is
// server-side (shared/game/systems/aim.js, guard.js; the shots are sent by systems/aim.js): this class only mirrors the arsenal's
// ammo and reload timing when the server reports an attack (attackMade).

import * as THREE from 'three';
import { ANIM, TICK_RATE, RUN_ANIM_SPEED, JOG_SPEED, SPRINT_SPEED } from '../../shared/constants.js';
import { WEAPONS } from '../../shared/game/data.js';
import { loadoutOfItems } from '../../shared/game/services-data.js';
import { isMelee } from '../../shared/game/melee-data.js';
import {
  makeArsenal, consume, startReload, selectWeapon, update as updateArsenal,
} from '../../shared/game/arsenal.js';
import { moveBody, raceBody } from '../../shared/game/physics.js';
import { NEUTRAL_STATS } from '../../shared/game/stats.js';
import { weaponFx, prepareShot, afterShot } from '../../shared/game/systems/weapon-mods.js';
import { ViewModel } from './viewmodel.js';
import { weaponTier } from './arsenal-data.js';
import { getBase } from '../../shared/game/items.js';
import { CameraRig } from './camera-rig.js';
import { CONTROLS } from './controls-data.js';
import { ViewFeel, loadViewMotion } from './view-feel.js';
import { makeJumpAssist, stepJumpAssist } from './jump-assist.js';
import { sfx } from './sfx.js';

const KICK = { pistol: 0.25, carbine: 0.15, scatter: 0.6, rail: 0.7, launcher: 0.6, grenade: 0, mender: 0 }; // view model kick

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
    this.rig = new CameraRig(game, this); // first person; the wheel zooms out to third
    this.feel = new ViewFeel();           // the weight of the first-person view (view-feel.js)
    this.motion = loadViewMotion();
    this.jumps = makeJumpAssist();
    this.sendT = 0;
    this.viewModel = new ViewModel(game.camera, game.team);
    this.body = raceBody(game.race);
    this.last = 'pistol';
    this.speed = 0;
    this.sprinting = false; // the sprint gear is on (the stamina meter allowed it), sent as `sp` in the movement report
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
    this.carry = null;
    this.yaw = yaw;
    this.pitch = 0;
    this.alive = true;
    this.feel.reset(); this.jumps = makeJumpAssist();
    this.arsenal = makeArsenal({ ...loadoutOfItems(items), limited: !!this.g.extrasOn }, this.stats);
    this.viewModel.set(this.arsenal.cur);
  }

  die() {
    this.alive = false;
    this.viewModel.set(null);
  }

  get thirdPerson() { return this.rig.thirdPerson; }

  select(id) {
    if (!this.alive || !this.arsenal) return;
    const prev = this.arsenal.cur;
    if (selectWeapon(this.arsenal, id, this.now)) {
      this.last = prev;
      this.viewModel.set(id);
      this.viewModel.draw(this.arsenal.drawFor);
      this.g.net.send({ t: 'sel', w: id });
      sfx.ui();
    }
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
    const g = this.g;
    if (!this.alive) return;
    const m = g.controls.movement(dt, this.fx.noSprint);
    this.rig.update(dt, m.moving);
    const stats = this.stats;
    // N.7: the sprint gear is gated by the stamina meter, stepped with the same shared function the match runs.
    this.sprinting = g.stamina ? g.stamina.step(dt, m.sprint, this.speed) : false;
    if (this.carry && !this.carry(dt)) this.carry = null;      // something moves me (a Vault): the match knows where to, so nothing is reported meanwhile
    const J = stepJumpAssist(this.jumps, { down: m.jump, onGround: this.onGround, vy: this.vel.y, dt }, CONTROLS.jump);
    if (J.ground && !this.carry) this.onGround = true;
    if (this.carry) { this.speed = 0; this.vel.set(0, 0, 0); this.onGround = false; } else this.speed = moveBody(this, m.wx, m.wz, this.sprinting, J.jump, dt, g.race, g.terrain, g.colliders, this.body, g.map.radius, stats);
    this.anim = !this.onGround ? ANIM.AIR : this.speed > RUN_ANIM_SPEED ? ANIM.RUN : this.speed > 0.5 ? ANIM.WALK : ANIM.IDLE;

    updateArsenal(this.arsenal, this.now);
    // Out of grenades: back to the last gun.
    if (this.arsenal.cur === 'grenade' && this.arsenal.ammo.grenade <= 0) this.select(this.arsenal.items[0]);

    this.sendT -= dt;
    if (this.sendT <= 0 && !this.carry) {
      this.sendT = 1 / TICK_RATE;
      const p = this.pos;
      g.net.send({ t: 's', p: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)], r: +this.yaw.toFixed(3), pi: +this.pitch.toFixed(3), a: this.anim, ...(this.sprinting ? { sp: 1 } : null) });
    }
  }

  /** The server resolved one of my attacks: spend the round here too (ammo display, reload, burst cadence). */
  attackMade(weapon, own = false) {   // own: a shot sent from here (it spends the round and swings here); the later `hit` event does not
    const a = this.arsenal;
    if (!this.alive || !a) return;
    if (!own && this.g.inputMode?.ownsAmmo?.(weapon)) return; // systems/aim.js spent this round when the shot went out
    if (a.cur !== weapon) { if (!selectWeapon(a, weapon)) return; this.viewModel.set(weapon); }
    const now = this.now, fx = this.fx;
    updateArsenal(a, now);
    prepareShot(a, fx, now);
    consume(a, now);
    afterShot(a, fx);
    this.g.hud?.attackBar?.onAttack?.(now, this.g.inputMode?.nextAt ?? 0);
    if (isMelee(weapon)) this.viewModel.swing(WEAPONS[weapon].hands === 2); // a swing, not a recoil
    else this.viewModel.fire(weapon === 'mender' ? 0.05 : Math.min(1, (KICK[weapon] ?? 0.2)));
  }

  /** Places the camera (camera-rig.js) and the first-person gun. */
  camera(cam, dt) {
    this.rig.place(cam, dt);
    const feel = this.feelView(cam, dt);
    const inv = this.g.systems?.find((x) => x.id === 'inventory')?.state?.inv;
    if (this._tierInv !== inv || this._tierCur !== this.arsenal?.cur) {   // equipped weapon mods change: show their tier on the gun (cheap, cached on the inventory object)
      this._tierInv = inv; this._tierCur = this.arsenal?.cur;
      this.viewModel.setTier(weaponTier(inv?.eq ? Object.values(inv.eq).flat() : [], this.arsenal?.cur, getBase));
    }
    this.viewModel.update(dt, this.speed, this.alive && !this.rig.thirdPerson, feel.weapon);
  }

  /** The view's own movement (view-feel.js) on top of where the rig put the camera. It never turns the aim. */
  feelView(cam, dt) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), v = this.vel, race = this.g.race.speed * this.stats.speed, fight = this.viewModel.fight;
    const o = this.feel.update(dt, {
      f: -v.x * s - v.z * c, l: v.x * c - v.z * s, onGround: this.onGround, vy: v.y, y: this.pos.y, yaw: this.yaw, pitch: this.rig.pitch,
      jog: JOG_SPEED * race, sprint: SPRINT_SPEED * race, sprinting: this.sprinting, busy: !!fight?.busy || this.viewModel.swingT > 0 || this.viewModel.kick > 0.05,
    }, this.motion);
    if (!this.rig.thirdPerson) {
      cam.position.x += c * o.x; cam.position.z -= s * o.x; cam.position.y += o.y;
      cam.rotation.z += o.roll;
    }
    this.widen(cam, o.fov);
    return o;
  }

  /** Field of view: the standing one plus `add` degrees. */
  widen(cam, add) {
    this.baseFov ??= cam.fov;
    if (Math.abs(cam.fov - this.baseFov - add) > 0.01 || (!add && cam.fov !== this.baseFov)) { cam.fov = this.baseFov + add; cam.updateProjectionMatrix(); }
  }
}
