// An arm by its joints: where the elbow points, how far the forearm is rolled, how the wrist bends and how the handle lies in the fist. Fights are played
// in these terms (blade-moves.js), not as places a hand must be at, so between two poses every joint travels the short way and stays in a real arm's range.
//
// Axes are a rig's own (hands.js): x the soldier's left, y up, z forward, metres of a 1.8 m body. H is a hand of handRest(). Angles are radians:
//   roll    the forearm turned from thumb up: + palm down (pronation), - palm up
//   flex    the hand bent toward the palm, - toward its back
//   radial  the hand bent toward the thumb, - toward the little finger
//   slant   how far the handle lies slanted across the palm (hands.js gripTarget `tilt`)

import * as THREE from 'three';
import { alignFrames } from './retarget.js';
import { gripTarget } from './hands.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const _a = V(), _b = V(), _f = V(), _p = V(), _t = Q(), _X = V(1), _Y = V(0, 1), _Z = V(0, 0, 1);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sideOf = (H) => (H.side === 'l' ? -1 : 1);

/** Turn of `q` about the unit axis `ax`, -pi..pi: the twist part of a rotation. */
export function twistAbout(q, ax) { const a = 2 * Math.atan2(q.x * ax.x + q.y * ax.y + q.z * ax.z, q.w); return Math.atan2(Math.sin(a), Math.cos(a)); }
const thumbOf = (H) => (H.thumb ||= V().crossVectors(H.along, H.palm).multiplyScalar(sideOf(H)));

/** Where the upper arm points when only the forearm is known: down and a little out (for the left side). A forearm must not lie along the same line. */
const HANG = V(0.45, -0.89, 0).normalize(), FLARE = V(0.97, -0.24, 0).normalize();
/** The same for a hand H, whose elbow may be lifted out to the side: `H.flare` 0..1, as it is for a palm that pushes forward. */
export const hangOf = (H, out = V()) => { out.copy(HANG).lerp(FLARE, H.flare || 0).normalize(); out.x *= -sideOf(H); return out; };

/**
 * The bent arm from the shoulder `S` to the wrist `W`, the elbow toward `pole`; or, with `fore`, the forearm lying along that direction (the upper arm
 * is then as long as it must be, and out of the picture: the roll is counted from an elbow hanging down and out). Returns { elbow, lo: the forearm's direction, up: the upper arm's, q: the forearm's turn before it rolls, far: how far out of reach }.
 */
export function bendArm(H, S, W, pole, fore = null) {
  const dir = W.clone().sub(S), d0 = dir.length(), elbow = V();
  dir.divideScalar(d0 || 1);
  if (fore) elbow.copy(W).addScaledVector(fore, -H.b);
  else {
    const d = clamp(d0, Math.abs(H.a - H.b) + 0.01, (H.a + H.b) * 0.998), cos = clamp((H.a * H.a + d * d - H.b * H.b) / (2 * H.a * d), -1, 1);
    elbow.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize().multiplyScalar(H.a * Math.sqrt(1 - cos * cos)).addScaledVector(dir, H.a * cos).add(S);
  }
  const up = elbow.clone().sub(S).normalize(), lo = fore ? fore.clone() : W.clone().sub(elbow).normalize();
  const hinge = fore ? hangOf(H, _a).cross(fore).normalize().clone() : _a.copy(up).addScaledVector(dir, -up.dot(dir)).cross(dir).normalize().clone();
  return { elbow, up, lo, hinge, q: alignFrames(H.lo, H.hinge, lo, hinge), far: Math.max(0, d0 - H.a - H.b) };
}

/** The hand's turn against a forearm that has not rolled, for these joint angles. */
export function handTurn(H, roll, flex, radial, out = Q()) {
  const c = Math.cos(radial);
  _f.copy(H.along).multiplyScalar(c * Math.cos(flex)).addScaledVector(H.palm, -c * Math.sin(flex)).addScaledVector(thumbOf(H), -Math.sin(radial)).normalize();
  return out.setFromUnitVectors(_f, H.lo).premultiply(_t.setFromAxisAngle(H.lo, -roll * sideOf(H)));
}
/** The other way: the joint angles of a hand turned by `q` against a forearm that has not rolled. */
export function handAngles(H, q) {
  _f.copy(H.lo).applyQuaternion(_t.copy(q).invert());
  return { roll: -twistAbout(q, H.lo) * sideOf(H), flex: Math.atan2(-_f.dot(H.palm), _f.dot(H.along)), radial: Math.asin(clamp(-_f.dot(thumbOf(H)), -1, 1)) };
}
/** The joint angles of an arm as its bones stand now, with `elbow` (0 = straight) and `skin`: the part of the roll that falls on the wrist's own skin. */
export function armAngles(H) {
  const [, M, E] = H.bones, m = twistAbout(M.quaternion, H.lo), e = twistAbout(E.quaternion, H.lo), t = H.twist ? twistAbout(H.twist.quaternion, H.lo) : 0, out = handAngles(H, E.quaternion);
  out.roll = H.frame ? handAngles(H, H.frame).roll : -Math.atan2(Math.sin(m + e), Math.cos(m + e)) * sideOf(H);
  out.skin = -(e - t) * sideOf(H);
  out.elbow = H.up.angleTo(_f.copy(H.lo).applyQuaternion(M.quaternion));
  return out;
}

/** Where a hand on a gun likes to be (rad), and how far (rad) an elbow may leave its usual place to get it there. */
const EASY = { flex: [-0.61, 0.35], radial: [-0.44, 0.35], roll: [-1.31, 1.31] }, SWIVEL = { most: 1.2, dear: 0.10, step: 0.10, rate: 9, every: 12 };
const strain = (H, S, W, pole, q, dir, turn) => {
  const A = bendArm(H, S, W, _p.copy(pole).applyAxisAngle(dir, turn)), J = handAngles(H, A.q.invert().multiply(q));
  if (J.roll > 1.9) J.roll -= 2 * Math.PI;   // a palm turned up got there the short way
  let s = SWIVEL.dear * turn * turn;
  for (const k in EASY) s += Math.max(0, EASY[k][0] - J[k], J[k] - EASY[k][1]) ** 2;
  return s;
};
/**
 * Where the elbow goes when hand and shoulder are given (a hand on a gun): `pole` turned about the line from shoulder to wrist until forearm and wrist lie as easily as
 * they can. It follows over a few frames (`dt`), so that an elbow never jumps; `fresh`: at once.
 */
export function easyPole(H, S, W, pole, q, dt, fresh = false, out = V()) {
  const dir = W.clone().sub(S).normalize(), f = (t) => strain(H, S, W, pole, q, dir, t), E = H.ease ||= { goal: 0, at: 0, n: 0 }, all = fresh || E.n % SWIVEL.every === 0;
  E.n++;
  if (all) { let best = f(E.goal) - (fresh ? 0 : 0.03); for (let i = -4; i <= 4; i++) { const t = i / 4 * SWIVEL.most, c = f(t); if (c < best) { best = c; E.goal = t; } } }   // now and then: is there a better place altogether?
  for (let i = fresh ? 4 : 1; i > 0; i--) {   // else one step of Newton's a frame
    const h = SWIVEL.step, a = f(E.goal - h), b = f(E.goal), c = f(E.goal + h), bend = (a - 2 * b + c) / (h * h), slope = (c - a) / (2 * h);
    E.goal = clamp(E.goal + clamp(bend > 1e-3 ? -slope / bend : -Math.sign(slope) * h, -0.4, 0.4), -SWIVEL.most, SWIVEL.most);
  }
  E.at = fresh ? E.goal : E.at + (E.goal - E.at) * (1 - Math.exp(-dt * SWIVEL.rate));
  return out.copy(pole).applyAxisAngle(dir, E.at);
}

/** The furthest a hand on a weapon goes (rad): what an arm can do, with a fist closed round something. */
export const JOINT_LIMITS = { flex: [-0.92, 0.70], radial: [-0.58, 0.38], roll: [-1.42, 1.42] };
/** `J` brought into those limits; its roll is read as the one nearest to `roll`. */
function within(J, roll) {
  J.roll = roll + Math.atan2(Math.sin(J.roll - roll), Math.cos(J.roll - roll));
  for (const [k, [lo, hi]] of Object.entries(JOINT_LIMITS)) J[k] = clamp(J[k], lo, hi);
  return J;
}

const BLADE = V(0, 0, -1);
/**
 * The second hand on a weapon standing at `pos`, `quat`: the wrist's place and the hand's turn. The fist may go round the handle by `spin` (a flat hold turns
 * on the spot instead) and hold it slanted.
 */
export function secondHand(H, hold, pos, quat, size, spin, slant) {
  const p = _b.set(...hold.p).multiplyScalar(size).clone(), g = gripTarget(H, hold, V(), Q(), size, hold.flat ? 0 : slant), t = Q().setFromAxisAngle(hold.flat ? _a.set(...hold.palm).normalize() : BLADE, spin);
  g.wrist.sub(p).applyQuaternion(t).add(p).applyQuaternion(quat).add(pos); g.q.premultiply(t).premultiply(quat);
  return g;
}

const _n = Q(), _m = Q(), _k = Q();
/**
 * How far round a handle the fist sits when the hand is to have the joints `want` { roll, flex, radial } on a forearm turned `fore`: a closed hand slides
 * round a handle, so the arm takes the place that suits it. `q`: the hand's turn at no spin, `ax`: the handle.
 */
export function spinFor(H, fore, q, ax, want) {
  _k.copy(fore).invert();
  const miss = (spin) => {
    const J = handAngles(H, _n.setFromAxisAngle(ax, spin).multiply(q).premultiply(_k)), d = Math.atan2(Math.sin(J.roll - want.roll), Math.cos(J.roll - want.roll)), r = want.roll + d;
    let s = 0.35 * d * d + (J.flex - want.flex) ** 2 + (J.radial - want.radial) ** 2;
    for (const [k, v] of [['roll', r], ['flex', J.flex], ['radial', J.radial]]) s += 4 * Math.max(0, JOINT_LIMITS[k][0] - v, v - JOINT_LIMITS[k][1]) ** 2;
    return s;
  };
  let at = 0, best = Infinity, step = Math.PI / 8;
  for (let i = 0; i < 16; i++) { const f = miss(i * step); if (f < best) { best = f; at = i * step; } }
  for (let i = 0; i < 7; i++) { step /= 2; for (const x of [at - step, at + step]) { const f = miss(x); if (f < best) { best = f; at = x; } } }
  return at;
}

/**
 * The left arm of a fight pose `o` (blade-moves.js `out`): the wrist and the hand's joints between the weapon's holds that it is on, by their weights, and being free at
 * `free`. `loose`: the joints of the free hand. Returns { wrist, roll, flex, radial, on: 0..1 }; the joints are found with `bend(wrist)`, the caller's bendArm.
 */
export function offHand(H, HOLDS, o, pos, quat, size, free, loose, bend) {
  const parts = ['grip', 'brace'].filter((k) => o[k] > 0.001).map((k) => { const hold = HOLDS[o.hold[k]]; 
    if (hold.flat) return { w: o[k], g: secondHand(H, hold, pos, quat, size, o.flatL, o.slantL) };
    const g = secondHand(H, hold, pos, quat, size, 0, o.slantL);   // the elbow first, then the fist round the handle, twice: the wrist moves a little with it
    let spin = 0; for (let i = 0; i < 2; i++) { const s = secondHand(H, hold, pos, quat, size, spin, o.slantL); spin = spinFor(H, bend(s.wrist).q, g.q, _a.copy(BLADE).applyQuaternion(quat).normalize().clone(), { roll: o.rollL, flex: o.flexL, radial: o.radialL }); }
    return { w: o[k], g: secondHand(H, hold, pos, quat, size, spin, o.slantL) };
  });
  const on = parts.reduce((s, p) => s + p.w, 0), rest = Math.max(0, 1 - on), all = on + rest, wrist = V().addScaledVector(free, rest / all), out = { wrist, on: Math.min(1, on), roll: loose.roll * rest / all, flex: loose.flex * rest / all, radial: loose.radial * rest / all };
  for (const p of parts) {   // each hold as the hand has it when it is there; where the arm cannot turn that far the hand turns less and the palm stays on the handle
    const A = bend(p.g.wrist), J = within(handAngles(H, A.q.clone().invert().multiply(p.g.q)), o.rollL), sure = p.w * p.w;
    J.roll += (o.rollL - J.roll) * (1 - sure); J.flex += (o.flexL - J.flex) * (1 - sure); J.radial += (o.radialL - J.radial) * (1 - sure);   // on its way there it already bends as it will
    const q = A.q.multiply(handTurn(H, J.roll, J.flex, J.radial));
    wrist.addScaledVector(p.g.wrist.add(_a.copy(H.center).applyQuaternion(p.g.q)).sub(_b.copy(H.center).applyQuaternion(q)), p.w / all);
    for (const k of ['roll', 'flex', 'radial']) out[k] += J[k] * p.w / all;
  }
  return out;
}

/** The chest's turn in a fight pose; REST is how the stance clip itself holds the chest. */
export const chestTurn = (yaw, lean, tilt, REST, out = Q()) => out.setFromAxisAngle(_Y, yaw + REST.yaw).multiply(_t.setFromAxisAngle(_X, lean + REST.lean)).multiply(_t.setFromAxisAngle(_Z, -tilt));

/**
 * The collarbone helps the arm: its turn when the hand goes to `W`, from the joint `C` with the shoulder at `S` (both as they stand). It lifts and swings
 * the shoulder toward the hand once the upper arm would leave its easy range. `K`: { from (rad), share, most (rad) }.
 */
export function shrug(C, S, W, down, K, out = Q()) {
  const arm = _a.copy(W).sub(S), reach = arm.length(), open = Math.acos(clamp(arm.divideScalar(reach || 1).dot(down), -1, 1)), bone = _b.copy(S).sub(C).normalize();
  const w = clamp((open - K.from) / (Math.PI - K.from), 0, 1) + clamp((reach - K.reach) / 0.12, 0, 1) * 0.5, axis = _f.crossVectors(bone, arm), s = axis.length();
  if (w <= 0 || s < 1e-4) return out.identity();
  return out.setFromAxisAngle(axis.divideScalar(s), Math.min(K.most, Math.atan2(s, bone.dot(arm)) * K.share * Math.min(1, w)));
}
