// How an authored blade pose (blade-moves-data.js) is read: the turn of the weapon and which way its edge looks. Shared by the player of the moves and the solver.

import * as THREE from 'three';
import { BLADE_SETS, OFF_HOLDS } from './blade-moves-data.js';

const V = (a) => new THREE.Vector3(...a);

/** The turn of a weapon (blade along -Z, +Y toward the wrist) pointing along `dir`. */
export function bladeTurn(dir, up) {
  const z = V(dir).normalize().negate(), x = V(up).cross(z).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z));
}
/** The wrist side at key `i` of a move: opposite to where the blade is going, so the edge leads. */
export function edgeUp(keys, i) {
  // the first pose of a windup already holds the blade for the blow, not for the way up
  const d = V(keys[i].dir).normalize(), go = V((keys[i ? i + 1 : 2] || keys[i]).dir).normalize().sub(V((keys[i - 1] || keys[i]).dir).normalize());
  go.addScaledVector(d, -go.dot(d));
  return go.lengthSq() < 1e-6 ? [0, 1, 0] : go.normalize().negate().toArray();
}
/** A short sum of all poses: tells whether blade-arms-data.js was made from the poses as they are now. */
export function poseHash() {
  let h = 2166136261;
  for (const ch of JSON.stringify([BLADE_SETS, OFF_HOLDS])) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0).toString(16);
}
