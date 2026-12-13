// Track Q.1b: applying the chest counter-twist to the spine bones, one frame at a time, without it piling up.
//
// three.js's AnimationMixer only writes a bone when its blended value CHANGED since the last frame (PropertyMixer.apply compares
// the buffers), so on a steady pose it leaves the bone alone. A twist multiplied onto the bone every frame would then be applied
// again and again: the chest spun in play (strafing). So the twist is undone before the mixer runs, and the pre-twist pose is
// remembered: a twist is always applied to the clean pose, once per frame.

import * as THREE from 'three';

const _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _y = new THREE.Quaternion();
const _Y = new THREE.Vector3(0, 1, 0);

/** Turn `bone` by `ang` about the world vertical, whatever its own axes are. Children follow. */
export function yawBone(bone, ang) {
  bone.parent.getWorldQuaternion(_p);
  _y.setFromAxisAngle(_Y, ang);
  bone.quaternion.premultiply(_q.copy(_p).invert().multiply(_y).multiply(_p));
  bone.updateMatrixWorld(true);
}

export function makeTwister() { return { pre: null }; }

/** Call before `mixer.update`: puts the bones back to the pose they had before last frame's twist. */
export function releaseTwist(tw, bones) {
  if (tw.pre) bones.forEach((b, i) => b && tw.pre[i] && b.quaternion.copy(tw.pre[i]));
}

/** Call after `mixer.update`: twists each bone by its angle about the world vertical (angles null or all ~0: no twist). */
export function applyTwist(tw, bones, angles) {
  if (!angles) { tw.pre = null; return; }
  tw.pre = bones.map((b) => b && b.quaternion.clone());
  bones.forEach((b, i) => b && yawBone(b, angles[i]));
}

/** Turn `bone` by the world-space rotation `q` (Q.2: lean, sway, recoil and flinch about the character's own axes). Children follow. */
export function rotateBoneWorld(bone, q) {
  bone.parent.getWorldQuaternion(_p);
  bone.quaternion.premultiply(_q.copy(_p).invert().multiply(q).multiply(_p));
  bone.updateMatrixWorld(true);
}

/** Like applyTwist, with a world-space rotation per bone (a THREE.Quaternion or null). Parents must come before their children. */
export function applyRots(tw, bones, quats) {
  if (!quats || !quats.some(Boolean)) { tw.pre = null; return; }
  tw.pre = bones.map((b) => b && b.quaternion.clone());
  bones.forEach((b, i) => b && quats[i] && rotateBoneWorld(b, quats[i]));
}
