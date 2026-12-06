import test from 'node:test';
import assert from 'node:assert/strict';
import { Locomotion, solveLeg, legForward, legDrop } from '../client/src/locomotion.js';
import { SnapshotBuffer } from '../client/src/interp.js';

const dims = { thigh: 0.45, shin: 0.46, hipH: 0.99, ankleH: 0.078, hipHalf: 0.09, thighRest: 0.02, kneeRest: 0 };

test('solveLeg reaches its target', () => {
  const o = solveLeg(0.45, 0.46, 0.3, 0.7, 0);
  assert.ok(Math.abs(legForward(0.45, 0.46, o.hip, o.knee) - 0.3) < 1e-6);
  assert.ok(Math.abs(legDrop(0.45, 0.46, o.hip, o.knee) - 0.7) < 1e-6);
  assert.ok(o.knee >= 0);
});

/** Planted-foot slide in world metres/second from forward kinematics of the output pose. */
function slide(fn, T = 3) {
  const loco = new Locomotion(dims), dt = 1 / 60, prev = [null, null], v = [];
  for (let i = 0; i < T * 60; i++) {
    const s = fn(i * dt), pose = loco.update(dt, { x: s.x, y: 0, z: s.z, aim: s.aim, airborne: false });
    const fr = loco.legWorld + loco.osc.yaw, fw = [Math.sin(fr), Math.cos(fr)], lf = [Math.cos(fr), -Math.sin(fr)];
    for (let k = 0; k < 2; k++) {
      const g = pose.legs[k], a1 = g.hip + dims.thighRest, kn = g.knee + dims.kneeRest;
      const fx = legForward(dims.thigh, dims.shin, a1, kn), lat = legDrop(dims.thigh, dims.shin, a1, kn) * Math.sin(g.abd);
      const sd = k === 0 ? 1 : -1;
      const x = s.x + lf[0] * dims.hipHalf * sd + fw[0] * fx + lf[0] * lat, z = s.z + lf[1] * dims.hipHalf * sd + fw[1] * fx + lf[1] * lat;
      if (prev[k] && prev[k].p && loco.legs[k].planted) v.push(Math.hypot(x - prev[k].x, z - prev[k].z) / dt);
      prev[k] = { x, z, p: loco.legs[k].planted };
    }
  }
  return { max: Math.max(0, ...v), n: v.length, steps: loco.debug.steps };
}
const line = (sp, hd = 0) => (t) => ({ x: Math.sin(hd) * sp * t, z: Math.cos(hd) * sp * t, aim: 0 });

test('planted feet do not slide: walk, run, strafe, backpedal', () => {
  for (const [sp, hd] of [[5.6, 0], [14, 0], [11.2, Math.PI / 2], [8.4, Math.PI]]) {
    const r = slide(line(sp, hd));
    assert.ok(r.n > 20 && r.steps > 5, 'it steps');
    assert.ok(r.max < 0.01, `slide ${r.max} at ${sp} m/s heading ${hd}`);
  }
});

test('stride grows with speed and standing still takes no steps', () => {
  assert.ok(slide(line(14)).steps > slide(line(1.5)).steps);
  assert.equal(slide(() => ({ x: 0, z: 0, aim: 0 })).steps, 0);
});

test('legs face the travel direction within the twist limit, and reverse when going backwards', () => {
  const l = new Locomotion(dims);
  for (let i = 0; i < 90; i++) l.update(1 / 60, { x: 8 * i / 60, y: 0, z: 0, aim: 0, airborne: false }); // strafe
  assert.ok(Math.abs(l.pose.legYaw) <= 1.05 + 0.2);
  const b = new Locomotion(dims);
  for (let i = 0; i < 90; i++) b.update(1 / 60, { x: 0, y: 0, z: -8 * i / 60, aim: 0, airborne: false });
  assert.ok(Math.abs(b.pose.legYaw) < 0.3, 'backpedal keeps the legs facing the aim');
});

test('interpolation is smooth, and a warp snaps instead of sliding', () => {
  const b = new SnapshotBuffer();
  for (let i = 0; i < 6; i++) b.push(i * 50, { x: i * 0.7, y: 0, z: 0, r: 0 });
  let prev = null;
  for (let t = 200; t < 450; t += 16) {
    const x = b.sample(t + 100).x;
    if (prev !== null) assert.ok(Math.abs(x - prev) < 0.4, 'smooth');
    prev = x;
  }
  b.push(300, { x: 500, y: 0, z: 0, r: 0 });
  assert.equal(b.length, 1);
});
