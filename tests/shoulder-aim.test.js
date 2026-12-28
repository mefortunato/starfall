// The third-person combat camera: the wheel, and attack rays from the eye that meet the crosshair's line.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CameraRig } from '../client/src/camera-rig.js';
import { CONTROLS as C } from '../client/src/controls-data.js';
import { crosshairPoint, dirTo } from '../client/src/shoulder-aim.js';
import { rayCylinder } from '../shared/game/ray.js';

/** A soldier on a flat floor; `walls` are planes { axis, at } the traces stop at, `creatures` what targeting.extra() lists. */
function yard({ walls = [], creatures = [] } = {}) {
  const pos = new THREE.Vector3(0, 0, 0), race = { height: 1.8 };
  const soldier = { pos, yaw: 0, pitch: 0, eye: (out) => out.set(pos.x, pos.y + race.height * 0.9, pos.z) };
  const trace = (o, d, range) => {
    let t = d[1] < 0 ? Math.min(range, -o[1] / d[1]) : range;
    for (const w of walls) { const s = (w.at - o[w.axis]) / d[w.axis]; if (s > 0 && s < t) t = s; }
    return { t };
  };
  const game = { race, trace, terrain: { heightAt: () => 0 }, targeting: { extra: () => creatures }, camera: new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 1000) };
  const rig = new CameraRig(game, soldier);
  const settle = () => { for (let i = 0; i < 300; i++) { rig.update(1 / 60); rig.place(game.camera, 1 / 60); } };
  settle();
  return { rig, soldier, game, settle };
}
const out = (y, n) => { for (let i = 0; i < n; i++) y.rig.zoom(100); y.settle(); };

test('a match starts in first person; the wheel zooms out to third person, no further than zoomMax, and back in', () => {
  const y = yard();
  assert.ok(y.rig.firstPerson);
  out(y, 1);
  assert.ok(y.rig.thirdPerson);
  assert.equal(y.rig.dist, C.zoomFirstOut);
  out(y, 40);
  assert.equal(y.rig.dist, C.zoomMax);
  y.rig.reset();
  assert.equal(y.rig.zoomTarget, C.zoomMax, 'H levels the view and keeps the zoom');
  for (let i = 0; i < 40; i++) y.rig.zoom(-100);
  y.settle();
  assert.ok(y.rig.firstPerson);
});

test('first person: attacks go exactly where the camera looks', () => {
  const y = yard();
  y.rig.pitch = 0.2; y.soldier.yaw = 1.1; y.settle();
  const d = y.rig.aimDir(), f = y.game.camera.getWorldDirection(new THREE.Vector3()).toArray();
  d.forEach((v, i) => assert.ok(Math.abs(v - f[i]) < 1e-9));
});

test('third person: the attack ray from the eye passes through the creature the crosshair is on, near and far', () => {
  for (const zoom of [1, 5, 40]) for (const far of [3, 6, 12, 30]) {
    const c = { x: C.shoulder, y: 0, z: -far, radius: 0.4, height: 1.8 }, y = yard({ creatures: [c], walls: [{ axis: 2, at: -80 }] });
    y.rig.pitch = 0;
    out(y, zoom);
    const cam = y.game.camera.position;
    y.rig.pitch = Math.atan2(1.2 - cam.y, far + cam.z); y.settle();
    const eye = y.soldier.eye(new THREE.Vector3()).toArray(), d = y.rig.aimDir();
    assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-9);
    assert.notEqual(rayCylinder(eye, d, c, c.radius, c.height, 200), null, `zoom ${zoom}, ${far} m`);
  }
});

test('nothing between the camera and the soldier counts as aimed at', () => {
  const at = crosshairPoint({ eye: [0, 1.6, 0], cam: [0.7, 1.8, 6], fwd: [0, 0, -1], trace: (o, d, range) => ({ t: range }), bodies: [{ x: 0.7, y: 0, z: 3, radius: 0.5, h: 2 }], range: 50 });
  assert.ok(at[2] < -49, `${at}`);
});

test('a thing right in front is met no closer than `min`, so the ray never swings sideways', () => {
  const eye = [0, 1.6, 0], at = crosshairPoint({ eye, cam: [0.7, 1.6, 4], fwd: [0, 0, -1], trace: () => ({ t: 0.1 }), range: 50, min: C.aimNear });
  assert.ok(Math.atan2(dirTo(eye, at)[0], -dirTo(eye, at)[2]) < 0.32);
});

test('the camera is not pushed into walls behind or beside the soldier', () => {
  const y = yard({ walls: [{ axis: 2, at: 2 }, { axis: 0, at: 0.6 }] });
  y.rig.pitch = 0;
  out(y, 10);
  const p = y.game.camera.position;
  assert.ok(p.z < 2 - C.wallMargin + 0.01, `${p.z}`);
  assert.ok(p.x < 0.6 - C.wallMargin + 0.01, `${p.x}`);
});
