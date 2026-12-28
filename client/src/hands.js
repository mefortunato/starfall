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
  return Object.assign(L, { side: s, body, along, palm, drop: V().crossVectors(L.at(`thumb_03_${s}`).sub(L.at(`thumb_01_${s}`)), L.at(`pinky_01_${s}`).sub(L.at(`index_01_${s}`))).normalize(), twist: B.get(`foretwist_${s}`) || null, center: along.clone().multiplyScalar(len * 0.80).addScaledVector(palm, len * 0.27), fingers: B });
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
 * the rig's axes `R` (rigAxes). `frame`: the turn of a forearm that has not rolled, where the caller knows better than the bent limb does (an upper arm out of the picture). `easy`: the roll of the hand that is easiest for the forearm (it follows up to half a turn either way). `w` blends from the present pose. Returns how far out of reach the target was (0: reached).
 */
export function reach(L, target, pole, endQ, R, w = 1, easy = 0, frame = null) {
  const [U, M, E] = L.bones, to = target.clone().sub(rigPoint(R, U)), full = L.a + L.b, d0 = to.length(), d = Math.min(Math.max(d0, Math.abs(L.a - L.b) + 0.01), full * 0.998), dir = to.normalize();
  const cos = Math.min(1, Math.max(-1, (L.a * L.a + d * d - L.b * L.b) / (2 * L.a * d))), side = V().copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  const mid = dir.clone().multiplyScalar(L.a * cos).addScaledVector(side, L.a * Math.sqrt(1 - cos * cos)), lo = dir.clone().multiplyScalar(d).sub(mid).normalize();
  const hinge = frame ? L.hinge.clone().applyQuaternion(frame) : V().crossVectors(mid, lo).normalize(), qU = alignFrames(L.up, L.hinge, mid, hinge), qM = frame ? frame.clone() : alignFrames(L.lo, L.hinge, lo, hinge);
  L.frame = frame && endQ ? frame.clone().invert().multiply(endQ) : null;
  const parent = rigTurn(R, U.parent), qE = endQ ? endQ.clone() : rigTurn(R, E);
  // the forearm takes half of the wrist's roll
  if (endQ) {
    const rel = qE.clone().multiply(qM.clone().invert()), ang = 2 * Math.atan2(_a.set(rel.x, rel.y, rel.z).dot(lo), rel.w);
    qM.premultiply(_t.setFromAxisAngle(lo, (easy + Math.atan2(Math.sin(ang - easy), Math.cos(ang - easy))) * 0.5));
  }
  U.quaternion.slerp(parent.invert().multiply(qU), w); M.quaternion.slerp(qU.invert().multiply(qM), w); E.quaternion.slerp(qM.clone().invert().multiply(qE), w);
  U.updateMatrixWorld(true);
  return Math.max(0, d0 - full);
}

/** How much of the hand's roll the forearm takes at the elbow and at the wrist. */
const ROLL = { elbow: 0.22, wrist: 0.90 };
const twistOf = (q, ax) => { const a = 2 * Math.atan2(q.x * ax.x + q.y * ax.y + q.z * ax.z, q.w); return Math.atan2(Math.sin(a), Math.cos(a)); };
/** Shares out the hand's roll along the forearm (soldier-kit.js TWIST_BONES); hand and elbow stay where they are. Call when the arm is posed. */
export function settleArm(H) {
  if (!H.twist) return;
  const [, M, E] = H.bones, m = twistOf(M.quaternion, H.lo), all = m + twistOf(E.quaternion, H.lo), roll = H.frame ? twistOf(H.frame, H.lo) : Math.atan2(Math.sin(all), Math.cos(all)), base = H.frame ? all - roll * (1 - ROLL.elbow) : roll * ROLL.elbow;
  M.quaternion.multiply(_t.setFromAxisAngle(H.lo, base - m)); E.quaternion.premultiply(_t.setFromAxisAngle(H.lo, m - base));
  H.twist.quaternion.setFromAxisAngle(H.lo, roll * (ROLL.wrist - ROLL.elbow));
}

/** The wrist's place and the hand's turn for a hold on a weapon standing at `pos`, `quat` with size `size` (rig axes). */
export function gripTarget(H, hold, pos, quat, size, tilt = 0) {
  const g = gripIn(H, hold, size, tilt);
  return { q: g.q.premultiply(quat), wrist: g.at.applyQuaternion(quat).add(pos) };
}
/** The wrist and the hand's turn in weapon axes. `tilt`: how far the handle lies slanted across the palm (rad, + = knuckles toward the blade). */
function gripIn(H, hold, size, tilt) {
  const at = wristAt(H, hold, size), q = (H.poses?.get(hold) ?? pose(H, hold)).clone();
  if (tilt) {
    const p = V(...hold.p).multiplyScalar(size), t = Q().setFromAxisAngle(V().crossVectors(_a.copy(H.along).applyQuaternion(q), BLADE).normalize(), tilt);
    at.sub(p).applyQuaternion(t).add(p); q.premultiply(t);
  }
  return { at, q };
}
const BLADE = V(0, 0, -1);
/** Where the elbow comes to stand when `L` reaches from `from` to `wrist`. Without a `pole`, `from` is the direction of the forearm itself. */
export function elbowAt(L, from, wrist, pole) {
  if (!pole) return wrist.clone().addScaledVector(from, -L.b);
  const dir = wrist.clone().sub(from), d = Math.min(Math.max(dir.length(), Math.abs(L.a - L.b) + 0.01), (L.a + L.b) * 0.998);
  dir.normalize();
  const cos = Math.min(1, Math.max(-1, (L.a * L.a + d * d - L.b * L.b) / (2 * L.a * d)));
  return V().copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize().multiplyScalar(L.a * Math.sqrt(1 - cos * cos)).addScaledVector(dir, L.a * cos).add(from);
}
/**
 * A sword grip the wrist can hold: the weapon keeps its place and direction, but it rolls in line with the forearm and the handle slants across the
 * palm, so the wrist bends no more than it must. `G`: { slant: [least, most] rad, keep: how strongly the wanted roll of `quat` counts }. Returns
 * { quat: the weapon's turn, tilt, q, wrist } for gripTarget, reach and heldAt.
 */
export function swordGrip(H, hold, pos, quat, size, from, pole, G) {
  const d = BLADE.clone().applyQuaternion(quat), h0 = H.along.clone().applyQuaternion(H.poses?.get(hold) ?? pose(H, hold)), square = h0.angleTo(BLADE);
  const flat = (v) => v.addScaledVector(d, -v.dot(d)), want = flat(h0.clone().applyQuaternion(quat)).normalize(), out = quat.clone();
  let tilt = 0, g = gripTarget(H, hold, pos, out, size);
  for (let i = 0; i < 4; i++) {
    const fore = g.wrist.clone().sub(elbowAt(H, from, g.wrist, pole)).normalize(), across = flat(fore.clone()).addScaledVector(want, G.keep).normalize();
    out.copy(quat).premultiply(_t.setFromAxisAngle(d, Math.atan2(_a.crossVectors(want, across).dot(d), want.dot(across))));
    // the best slant points the knuckles along the forearm, seen in the plane of blade and hand
    tilt = Math.min(G.slant[1], Math.max(G.slant[0], square - Math.atan2(fore.dot(across), fore.dot(d))));
    g = gripTarget(H, hold, pos, out, size, tilt);
  }
  return { quat: out, tilt, ...g };
}
/** The wrist in weapon axes, for a weapon of this size: the palm stays at the hold. */
function wristAt(H, hold, size) { const f = fitOf(H, hold), p = V(...hold.p); return f ? V(...f.at).addScaledVector(p, size - 1) : p.multiplyScalar(size).sub(_a.copy(H.center).applyQuaternion(H.poses?.get(hold) ?? pose(H, hold))); }
function pose(H, hold) { const f = fitOf(H, hold), q = f ? new THREE.Quaternion(...f.q) : alignFrames(H.along, H.palm, V(...hold.along), V(...hold.palm)); (H.poses ||= new Map()).set(hold, q); return q; }
/** A palm laid flat on the weapon: it stays where it is and turns on the spot until the fingers carry on the line of the forearm. */
export function flatGrip(H, hold, pos, quat, size, from, pole) {
  const g = gripTarget(H, hold, pos, quat, size), n = H.palm.clone().applyQuaternion(g.q), p = V(...hold.p).multiplyScalar(size).applyQuaternion(quat).add(pos), t = Q();
  for (let i = 0; i < 3; i++) {
    const h = H.along.clone().applyQuaternion(g.q), fore = g.wrist.clone().sub(elbowAt(H, from, g.wrist, pole)).projectOnPlane(n).normalize();
    t.setFromAxisAngle(n, Math.atan2(_a.crossVectors(h, fore).dot(n), h.dot(fore)));
    g.q.premultiply(t); g.wrist.sub(p).applyQuaternion(t).add(p);
  }
  return g;
}
/** The other way round: where a weapon stands when it is held in a hand at `wrist` turned by `turn`. */
export function heldAt(H, hold, wrist, turn, size, pos, quat, tilt = 0) {
  const g = gripIn(H, hold, size, tilt);
  quat.copy(turn).multiply(g.q.invert());
  pos.copy(wrist).sub(g.at.applyQuaternion(quat));
}

/** How far the wrist is bent away from the forearm (rad), with both directions in the rig's axes: { bend, twist, fore, hand }; `twist` is the roll left between them. */
export function wristBend(H, R) {
  const [, M, E] = H.bones, hand = H.along.clone().applyQuaternion(rigTurn(R, E)), fore = rigPoint(R, E).sub(rigPoint(R, M)).normalize();
  const r = E.quaternion, twist = 2 * Math.atan2(_a.set(r.x, r.y, r.z).dot(H.lo), r.w);
  return { bend: fore.angleTo(hand), twist: Math.atan2(Math.sin(twist), Math.cos(twist)), fore, hand };
}
