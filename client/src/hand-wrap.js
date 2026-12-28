// A fist round a handle: finds how far each finger joint must close for the fingers to lie on it, wherever the handle lies in the hand. A fight changes how
// a weapon stands in the fist all the time (arm-pose.js `slant`), so a single fitted grip would leave the fingers standing off it.

import * as THREE from 'three';
import { gripIn } from './hands.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const _v = V(), _q = Q(), _w = Q(), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
/** Joints from first to last: [least, most] (rad). Half the thickness of a finger at the last joint and at its tip, and the length of a last bone (m). */
const BEND = [[-0.25, 1.55], [0, 1.85], [0, 1.2]], THUMB = [[-0.9, 0.9], [-0.9, 0.9], [-0.3, 0.9], [-0.2, 1.1]], PAD = [0.0125, 0.0100], TIP = 0.022;
/** Fists are worked out for these slants (rad) and blended between them. */
const SLANTS = { from: -0.3, step: 0.1, n: 13 };

/** Pattern search: small, no derivatives, always the same answer. */
function settle(f, x, step) {
  let best = f(x);
  for (let round = 0; round < 60 && step > 0.004; round++) {
    let moved = false;
    for (let i = 0; i < x.length; i++) for (const d of [step, -step]) { x[i] += d; const c = f(x); if (c < best - 1e-9) { best = c; moved = true; break; } x[i] -= d; }
    if (!moved) step /= 2;
  }
  return x;
}

function solve(H, hold, size, radius, slant) {
  const g = gripIn(H, hold, size, slant), inv = g.q.clone().invert(), axis = V(0, 0, -1).applyQuaternion(inv), on = g.at.clone().negate().applyQuaternion(inv), out = {};
  const curl = V().crossVectors(H.along, H.palm).normalize(), bone = (n) => H.fingers.get(`${n}_${H.side}`), off = (p) => { _v.copy(p).sub(on); const along = _v.dot(axis); return [Math.sqrt(Math.max(0, _v.lengthSq() - along * along)), along]; };
  const chain = (f, qs) => {   // the last two joints and the tip of a finger, in the hand's own axes
    const B = [1, 2, 3].map((k) => bone(`${f}_0${k}`)), at = B[2].position.clone().setLength(TIP), knuckle = V(), middle = B[1].position.clone().applyQuaternion(qs[0]).add(B[0].position);
    at.applyQuaternion(qs[2]).add(B[2].position); knuckle.copy(B[2].position);
    for (const k of [1, 0]) { at.applyQuaternion(qs[k]).add(B[k].position); knuckle.applyQuaternion(qs[k]).add(B[k].position); }
    return [knuckle, at, middle];
  };
  const r = radius * size, turn = (ax, a) => Q().setFromAxisAngle(ax, a), rows = [];
  for (const f of FINGERS) {
    if (!bone(`${f}_03`)) continue;
    const qs = (x) => x.map((a) => turn(curl, a));
    const x = settle((x) => {
      const [k, t, m] = chain(f, qs(x)), a = off(k)[0] - r - PAD[0], b = off(t)[0] - r - PAD[1], c = Math.max(0, r + PAD[0] + 0.004 - off(m)[0]);
      let s = 1e4 * (a * a * (a < 0 ? 4 : 1) + b * b * (b < 0 ? 4 : 1) + 6 * c * c) + 0.05 * (x[2] - 0.6 * x[1]) ** 2 + 0.02 * (x[0] - 0.9) ** 2;
      x.forEach((v, i) => { s += 20 * Math.max(0, BEND[i][0] - v, v - BEND[i][1]) ** 2; });
      return s;
    }, [0.5, 1.2, 0.7], 0.2);
    qs(x).forEach((q, i) => { out[`${f}_0${i + 1}`] = q; }); rows.push(off(chain(f, qs(x))[1])[1]);
  }
  if (bone('thumb_03')) {   // over the first two fingers, from the other side
    const bend = V().copy(H.along).multiplyScalar(H.side === 'l' ? 1 : -1).lerp(curl, 0.45).normalize(), side = V().crossVectors(bend, H.along).normalize(), want = rows.length > 1 ? (rows[0] + rows[1]) / 2 : 0;
    const qs = (x) => [turn(side, x[1]).multiply(turn(bend, x[0])), turn(bend, x[2]), turn(bend, x[3])];
    const x = settle((x) => {
      const [k, t] = chain('thumb', qs(x)), a = off(k)[0] - r - PAD[0], [d, along] = off(t), b = d - r - PAD[1] - 0.004, c = along - want;
      let s = 1e4 * (0.6 * a * a * (a < 0 ? 4 : 1) + b * b * (b < 0 ? 4 : 1) + 0.12 * c * c) + 0.10 * (x[0] - 0.25) ** 2 + 0.15 * x[1] ** 2 + 0.05 * ((x[2] - 0.35) ** 2 + (x[3] - 0.45) ** 2);
      x.forEach((v, i) => { s += 20 * Math.max(0, THUMB[i][0] - v, v - THUMB[i][1]) ** 2; });
      return s;
    }, [0.25, 0, 0.35, 0.45], 0.2);
    qs(x).forEach((q, i) => { out[`thumb_0${i + 1}`] = q; });
  }
  return out;
}

/**
 * Closes the hand round the handle of a weapon held at `hold` (its handle runs along the weapon's own axis, `radius` thick by half) that lies slanted by
 * `slant` in the fist. `w` blends from the present fingers.
 */
export function wrapHand(H, hold, size, radius, slant = 0, w = 1) {
  const made = (H.fists ||= new Map()); if (!made.has(hold)) made.set(hold, []);
  const F = made.get(hold), u = clamp((slant - SLANTS.from) / SLANTS.step, 0, SLANTS.n - 1), i = Math.min(SLANTS.n - 2, Math.floor(u)), a = (F[i] ||= solve(H, hold, size, radius, SLANTS.from + i * SLANTS.step)), b = (F[i + 1] ||= solve(H, hold, size, radius, SLANTS.from + (i + 1) * SLANTS.step));
  for (const n in a) H.fingers.get(`${n}_${H.side}`).quaternion.slerp(_q.copy(a[n]).slerp(_w.copy(b[n]), u - i), w);
}
