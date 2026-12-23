// The soldier's camera (DESIGN §16.1): first person, looking along the character's own yaw. The duel yard may also be fought
// from behind (systems/duel.js): a chase camera whose distance the wheel changes and which never goes through walls or ground.

import * as THREE from 'three';
import { CONTROLS as C } from './controls-data.js';
import { CAMERA as K } from './anim-data.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class CameraRig {
  constructor(game, soldier) {
    this.g = game;
    this.s = soldier;
    this.pitch = C.pitchDefault;
    this.zoomTarget = C.zoomDefault;
    this.dist = C.zoomDefault; // current (smoothed) distance asked for
    this.actual = C.zoomDefault; // after wall collision
    this.turned = 0;         // rad the mouse turned the view since the swing assist last looked (controls.js)
    this._v = new THREE.Vector3();
    this._w = new THREE.Vector3();
    this.pv = null;      // smoothed pivot: trails the character a little (anim-data CAMERA)
    this.floorCorr = 0;  // smoothed ground clamp
    this.shoulder = 0;   // m to the right of the character, third person (systems/guard.js: so your own back does not hide the enemy)
    this.punch = { x: 0, y: 0, z: 0 }; // rad added to pitch, yaw and roll of the picture only (blows given and taken, systems/guard.js); aiming ignores it
    this.force1p = false; // a system holds the camera in first person (systems/aim.js); the zoom is kept
  }

  get yaw() { return this.s.yaw; }
  get thirdPerson() { return !this.force1p && (this.dist > C.firstPersonBelow || this.zoomTarget > C.firstPersonBelow); }
  get firstPerson() { return !this.thirdPerson; }

  /** The mouse moved by dx, dy pixels: the character and camera turn together. */
  steer(dx, dy) {
    this.s.yaw -= dx * C.sens;
    this.turned -= dx * C.sens;
    this.pitch = clamp(this.pitch - dy * C.sens, C.pitchMin, C.pitchMax);
  }

  /** Mouse wheel: dy > 0 zooms out. */
  zoom(dy) {
    const notches = clamp(Math.round(Math.abs(dy) / 100) || 1, 1, 4);
    for (let i = 0; i < notches; i++) {
      if (dy > 0) this.zoomTarget = this.zoomTarget <= C.firstPersonBelow ? C.zoomFirstOut : Math.min(C.zoomMax, this.zoomTarget * C.zoomStep);
      else this.zoomTarget = this.zoomTarget / C.zoomStep < C.zoomFirstAt ? C.zoomMin : this.zoomTarget / C.zoomStep;
    }
  }

  /** H (reset camera): straight behind the character at the default distance and tilt. */
  reset() {
    this.pitch = C.pitchDefault;
    this.zoomTarget = C.zoomDefault;
  }

  /** Called every frame before placing the camera. */
  update(dt) {
    this.dist += (this.zoomTarget - this.dist) * (1 - Math.exp(-C.zoomSmooth * dt));
    if (Math.abs(this.dist - this.zoomTarget) < 0.01) this.dist = this.zoomTarget;
    this.s.pitch = clamp(this.pitch, -1.4, 1.4); // what other soldiers see
  }

  /** Where the camera's pivot (over the character's head) is. */
  pivot(out) {
    const p = this.s.pos;
    return out.set(p.x, p.y + this.g.race.height * C.pivotHeight, p.z);
  }

  place(cam, dt) {
    const g = this.g, yaw = this.yaw, pitch = this.pitch;
    cam.rotation.set(pitch + this.punch.x, yaw + this.punch.y, this.punch.z, 'YXZ');
    if (!this.thirdPerson) {
      this.s.eye(cam.position);
      this.actual = 0;
      return;
    }
    const pivot = this.pivot(this._v);
    // Follow lag: the pivot trails the character (never further than maxLead), so speed reads and steps do not jerk the view.
    if (!this.pv || this.pv.distanceToSquared(pivot) > 400) this.pv = pivot.clone();
    const kh = 1 - Math.exp(-dt / K.followLag), kv = 1 - Math.exp(-dt / K.followLagVertical);
    this.pv.x += (pivot.x - this.pv.x) * kh; this.pv.z += (pivot.z - this.pv.z) * kh; this.pv.y += (pivot.y - this.pv.y) * kv;
    const lead = Math.hypot(pivot.x - this.pv.x, pivot.z - this.pv.z);
    if (lead > K.maxLead) { const f = K.maxLead / lead; this.pv.x = pivot.x + (this.pv.x - pivot.x) * f; this.pv.z = pivot.z + (this.pv.z - pivot.z) * f; }
    pivot.copy(this.pv);
    if (this.shoulder) { pivot.x += Math.cos(yaw) * this.shoulder; pivot.z -= Math.sin(yaw) * this.shoulder; }
    const cp = Math.cos(pitch);
    const back = this._w.set(Math.sin(yaw) * cp, -Math.sin(pitch), Math.cos(yaw) * cp); // from the pivot to the camera
    let want = Math.max(C.minDist, this.dist);
    const hit = g.trace(pivot.toArray(), back.toArray(), want + C.wallMargin, false, true);
    want = Math.max(C.minDist, Math.min(want, hit.t - C.wallMargin));
    // Walls pull the camera in quickly (never more than pullInSlack inside the margin); leaving them eases it back out.
    if (want < this.actual) this.actual = Math.max(want, (this.actual + (want - this.actual) * (1 - Math.exp(-K.pullIn * dt))));
    else this.actual += (want - this.actual) * (1 - Math.exp(-K.pullOut * dt));
    cam.position.copy(pivot).addScaledVector(back, this.actual);
    const floor = g.terrain.heightAt(cam.position.x, cam.position.z) + K.floorMargin;
    const need = Math.max(0, floor - cam.position.y);
    this.floorCorr += (need - this.floorCorr) * (1 - Math.exp(-K.floorSmooth * dt));
    cam.position.y += this.floorCorr;
  }
}
