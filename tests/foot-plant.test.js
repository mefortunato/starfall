// Feet that stay put (client/src/foot-plant.js): a foot on the ground does not slide, eases back onto the clip, and a standing soldier steps one foot at a time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FootPlant, swingStride, strideAngle } from '../client/src/foot-plant.js';
import { Q_MOTION } from '../client/src/q-character-data.js';

const P = Q_MOTION.plant, DT = 1 / 60;
const at = (F, w) => ({ x: w.x + F.dx, z: w.z + F.dz });
const place = (x, z, h = 0, yaw = 0) => ({ x, z, h, yaw });

test('a foot on the ground stays on its spot although the clip lets it creep', () => {
  const p = new FootPlant(P); let first = null;
  for (let i = 0; i < 20; i++) {
    const want = [place(0.1, i * 0.006), place(-0.1, 0, 0.3)], [L] = p.update(DT, want, 6, 'move'), s = at(L, want[0]);
    if (i === 1) first = s;
    if (i > 1) assert.ok(Math.hypot(s.x - first.x, s.z - first.z) < 1e-9, `frame ${i}`);
  }
});

test('once the clip lifts the foot it eases back without a jump', () => {
  const p = new FootPlant(P);
  for (let i = 0; i < 15; i++) p.update(DT, [place(0, i * 0.01), place(0, 0, 0.3)], 6, 'move');
  const z = 0.14; let last = p.feet[0].dz;
  assert.ok(last < -0.1);
  for (let i = 0; i < 40; i++) { const d = p.update(DT, [place(0, z, 0.2), place(0, 0, 0.3)], 6, 'move')[0].dz; assert.ok(d >= last && d - last < 0.05); last = d; }
  assert.ok(Math.abs(last) < 0.002);
});

test('a foot that the body leaves behind steps after it, off the ground', () => {
  const p = new FootPlant(P); let lifted = 0, far = 0, z = 0;
  p.update(DT, [place(0, 0), place(-0.2, 0)], 0, 'stand');
  for (let i = 0; i < 60; i++) { z += 5 * DT; p.update(DT, [place(0, z), place(-0.2, z, 0.3)], 5, 'move'); lifted = Math.max(lifted, p.feet[0].lift); far = Math.max(far, Math.abs(p.feet[0].dz)); }
  assert.ok(lifted > 0.03, 'it is lifted'); assert.ok(far < P.stretch + 0.45, `never far behind: ${far}`);
});

test('turning on the spot: the feet step round one at a time and end square', () => {
  const p = new FootPlant(P); let both = 0, steps = 0, was = [false, false];
  for (let i = 0; i < 150; i++) {
    const yaw = Math.min(1.4, i * DT * 2), s = Math.sin(yaw), c = Math.cos(yaw), want = [place(0.15 * c, -0.15 * s, 0, yaw), place(-0.15 * c, 0.15 * s, 0, yaw)];
    const up = p.update(DT, want, 0, 'stand').map((F) => F.step >= 0);
    if (up[0] && up[1]) both++;
    up.forEach((u, k) => { if (u && !was[k]) steps++; }); was = up;
  }
  assert.equal(both, 0, 'never both feet in the air'); assert.ok(steps >= 2 && steps <= 10, `${steps} steps`);
  for (const F of p.feet) assert.ok(Math.hypot(F.dx, F.dz) <= P.stepAt + 1e-9 && Math.abs(F.dyaw) <= P.stepYaw + 1e-9);
});

test('in the air nothing is pinned, and a warp forgets the ground', () => {
  const p = new FootPlant(P);
  p.update(DT, [place(0, 0), place(1, 0)], 0, 'stand');
  assert.ok(p.update(DT, [place(0, 0.02), place(1, 0.02)], 3, 'free').every((F) => !F.down));
  p.update(DT, [place(0, 0), place(1, 0)], 0, 'stand');
  const [L] = p.update(DT, [place(50, 0), place(51, 0)], 0, 'stand');
  assert.equal(L.dx, 0);
});

test('strides swing round to the travel the legs cannot face', () => {
  const o = swingStride(0, 0.5, Math.PI / 2);
  assert.ok(Math.abs(o.x - 0.5) < 1e-9 && Math.abs(o.z) < 1e-9);
  assert.ok(Math.abs(strideAngle(0, 6, 1.05, 1, 0.9) - (Math.PI / 2 - 1.05)) < 1e-9, 'a strafe');
  assert.ok(Math.abs(strideAngle(-6, 0, 0, -1, 0.9)) < 1e-9, 'straight back');
  assert.equal(strideAngle(0, 0, 0.4, 1, 0.9), 0);
});
