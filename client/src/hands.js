// Arms and legs that reach: two-bone solving on a soldier's rig, and hands that close round a weapon's holds (tools/weapons gives each weapon
// the points where the palms rest). Everything is worked out in the rig's own axes, where every bone rests unrotated.

import * as THREE from 'three';
import { alignFrames } from './retarget.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const _a = V(), _t = Q();

/** Rest-pose measurements of a limb and its end: directions, hinge, lengths; for hands also the palm. Bones must be in their rest pose. */
export function limbRest(B, names) {
  const at = (n) => { const p = V(); for (let b = B.get(n); b?.isBone; b = b.parent) p.add(b.position); return p; };   // resting bones are unrotated: the joints simply add up
  const [u, l, e] = names.map(at), up = l.clone().sub(u), lo = e.clone().sub(l), hinge = up.clone().cross(lo);
  return { bones: names.map((n) => B.get(n)), up: up.clone().normalize(), lo: lo.clone().normalize(), a: up.length(), b: lo.length(), hinge: hinge.lengthSq() > 1e-8 ? hinge.normalize() : V(1, 0, 0), at };
}
/** `body`: which body's fitted grips (tools/weapons/grips.py) this hand uses. */
export function handRest(B, s, body = null) {
  const L = limbRest(B, [`upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`]), w = L.at(`hand_${s}`), along = L.at(`middle_01_${s}`).sub(w), len = along.length();
  along.normalize();
  const palm = V().crossVectors(L.at(`pinky_01_${s}`).sub(L.at(`index_01_${s}`)), along).normalize();
  if (s === 'l' ? V().crossVectors(palm, along).dot(L.at(`thumb_02_${s}`).sub(w)) < 0 : V().crossVectors(along, palm).dot(L.at(`thumb_02_${s}`).sub(w)) < 0) palm.negate();
  return Object.assign(L, { side: s, body, along, palm, drop: V().crossVectors(L.at(`thumb_03_${s}`).sub(L.at(`thumb_01_${s}`)), L.at(`pinky_01_${s}`).sub(L.at(`index_01_${s}`))).normalize(), center: along.clone().multiplyScalar(len * 0.80).addScaledVector(palm, len * 0.27), fingers: B });
}

const JOINTS = ['thumb', 'index', 'middle', 'ring', 'pinky'].flatMap((f) => [1, 2, 3].map((k) => `${f}_0${k}`));
/** The solved grip of this hand's body on `hold`: { at: wrist, q: hand turn, joints: rotation vectors }, or undefined. */
const fitOf = (H, hold) => hold?.fit?.[H.body];

/** Closes the fingers round `hold`: as fitted to this body, else about the knuckle line, `curl` = { fingers: [per joint], thumb, drop? }; `drop` lowers the thumb toward the fingers. */
export function closeHand(H, curl, w = 1, hold = null) {
  const fit = fitOf(H, hold);
  if (fit) { fit.joints.forEach((r, i) => { const b = H.fingers.get(`${JOINTS[i]}_${H.side}`), a = Math.hypot(...r); if (b) b.quaternion.slerp(_t.setFromAxisAngle(_a.set(...r).divideScalar(a || 1), a), w); }); return; }
  const axis = V().crossVectors(H.along, H.palm).normalize(), t = Q();
  const set = (n, ax, a) => { const b = H.fingers.get(n); if (b) b.quaternion.slerp(t.setFromAxisAngle(ax, a), w); };
  for (const f of ['index', 'middle', 'ring', 'pinky']) curl.fingers.forEach((a, i) => set(`${f}_0${i + 1}_${H.side}`, axis, a));
  const tax = V().copy(H.along).multiplyScalar(H.side === 'l' ? 1 : -1).lerp(axis, 0.45).normalize();
  curl.thumb.forEach((a, i) => set(`thumb_0${i + 1}_${H.side}`, tax, a));
  if (curl.drop) H.fingers.get(`thumb_01_${H.side}`)?.quaternion.premultiply(t.setFromAxisAngle(H.drop, curl.drop));
}

/** The axes a rig is solved in: `scene` is the object its bones rest unrotated in. */
export function rigAxes(scene) { scene.updateWorldMatrix(true, false); return { inv: scene.matrixWorld.clone().invert(), q: scene.getWorldQuaternion(Q()).invert() }; }
export const rigPoint = (R, bone, out = V()) => out.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(R.inv);
export const rigTurn = (R, bone, out = Q()) => bone.getWorldQuaternion(out).premultiply(R.q);

/**
 * Bend a limb so that its end reaches `target`, the joint pointing along `pole`; `endQ` turns the end bone (null: it keeps its present turn). All in
 * the rig's axes `R` (rigAxes). `w` blends from the present pose. Returns how far out of reach the target was (0: reached).
 */
export function reach(L, target, pole, endQ, R, w = 1) {
  const [U, M, E] = L.bones, to = target.clone().sub(rigPoint(R, U)), full = L.a + L.b, d0 = to.length(), d = Math.min(Math.max(d0, Math.abs(L.a - L.b) + 0.01), full * 0.998), dir = to.normalize();
  const cos = Math.min(1, Math.max(-1, (L.a * L.a + d * d - L.b * L.b) / (2 * L.a * d))), side = V().copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  const mid = dir.clone().multiplyScalar(L.a * cos).addScaledVector(side, L.a * Math.sqrt(1 - cos * cos)), lo = dir.clone().multiplyScalar(d).sub(mid).normalize();
  const hinge = V().crossVectors(mid, lo).normalize(), qU = alignFrames(L.up, L.hinge, mid, hinge), qM = alignFrames(L.lo, L.hinge, lo, hinge);
  const parent = rigTurn(R, U.parent), qE = endQ ? endQ.clone() : rigTurn(R, E);
  // the forearm takes half of the wrist's roll
  if (endQ) {
    const rel = qE.clone().multiply(qM.clone().invert()), ang = 2 * Math.atan2(_a.set(rel.x, rel.y, rel.z).dot(lo), rel.w);
    qM.premultiply(_t.setFromAxisAngle(lo, Math.atan2(Math.sin(ang), Math.cos(ang)) * 0.5));
  }
  U.quaternion.slerp(parent.invert().multiply(qU), w); M.quaternion.slerp(qU.invert().multiply(qM), w); E.quaternion.slerp(qM.clone().invert().multiply(qE), w);
  U.updateMatrixWorld(true);
  return Math.max(0, d0 - full);
}

/** The wrist's place and the hand's turn for a hold on a weapon standing at `pos`, `quat` with size `size` (rig axes). */
export function gripTarget(H, hold, pos, quat, size) {
  const q = quat.clone().multiply(H.poses?.get(hold) ?? pose(H, hold));
  return { q, wrist: wristAt(H, hold, size).applyQuaternion(quat).add(pos) };
}
/** The wrist in weapon axes, for a weapon of this size: the palm stays at the hold. */
function wristAt(H, hold, size) { const f = fitOf(H, hold), p = V(...hold.p); return f ? V(...f.at).addScaledVector(p, size - 1) : p.multiplyScalar(size).sub(_a.copy(H.center).applyQuaternion(H.poses?.get(hold) ?? pose(H, hold))); }
function pose(H, hold) { const f = fitOf(H, hold), q = f ? new THREE.Quaternion(...f.q) : alignFrames(H.along, H.palm, V(...hold.along), V(...hold.palm)); (H.poses ||= new Map()).set(hold, q); return q; }
/** The other way round: where a weapon stands when it is held in a hand at `wrist` turned by `turn`. */
export function heldAt(H, hold, wrist, turn, size, pos, quat) {
  quat.copy(turn).multiply(_t.copy(H.poses?.get(hold) ?? pose(H, hold)).invert());
  pos.copy(wrist).sub(wristAt(H, hold, size).applyQuaternion(quat));
}
