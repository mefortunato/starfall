// The soldier's camera (DESIGN §16.9): first person, looking along the character's own yaw, or, zoomed out with the wheel, a
// chase camera over the right shoulder that never goes through walls or ground. aimDir() is where attacks go in either view.

import * as THREE from 'three';
import { CONTROLS as C } from './controls-data.js';
import { CAMERA as K } from './anim-data.js';
import { crosshairPoint, dirTo } from './shoulder-aim.js';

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
    this.shoulder = C.shoulder; // m to the right of the character, third person (the duel yard sets its own)
    this.punch = { x: 0, y: 0, z: 0 }; // rad added to pitch, yaw and roll of the picture only (blows given and taken, systems/guard.js); aiming ignores it
    this.force1p = false; // a system holds the camera in first person (tools/q4-fpv.mjs); the zoom is kept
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

  /** H (reset camera): levels the view; the zoom stays as the player chose it. */
  reset() { this.pitch = C.pitchDefault; }

  /** The first thing the crosshair is on, [x, y, z]; `bodies` false: only ground and walls. */
  lookPoint(bodies = true) {
    const g = this.g, cam = g.camera;
    cam.updateMatrixWorld();
    return crosshairPoint({
      eye: this.s.eye(this._v).toArray(), cam: cam.position.toArray(), fwd: cam.getWorldDirection(this._w).toArray(),
      trace: (o, d, range) => g.trace(o, d, range, true, !bodies), bodies: bodies ? g.targeting.extra().map((e) => ({ ...e, h: e.height })) : [],
      range: C.aimRange, min: this.thirdPerson ? C.aimNear : 0,
    });
  }

  /** Unit vector [x, y, z] from my eye along which my attacks go: the camera's own in first person, else to what the crosshair is on. */
  aimDir() {
    this.g.camera.updateMatrixWorld();
    if (!this.thirdPerson) return this.g.camera.getWorldDirection(this._w).toArray();
    const at = this.lookPoint();
    return dirTo(this.s.eye(this._v).toArray(), at);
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
      this.pv = null;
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
    if (this.shoulder) {
      const side = [Math.cos(yaw), 0, -Math.sin(yaw)], wide = this.shoulder * Math.min(1, this.actual / C.shoulderFull);
      const out = Math.min(wide, Math.max(0, g.trace(pivot.toArray(), side, wide + C.wallMargin, false, true).t - C.wallMargin)); // not into a wall beside me
      pivot.x += side[0] * out; pivot.z += side[2] * out;
    }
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
