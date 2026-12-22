// Turning bones on top of the clips, one frame at a time, without it piling up.
//
// three.js's AnimationMixer only writes a bone when its blended value CHANGED since the last frame (PropertyMixer.apply compares
// the buffers), so on a steady pose it leaves the bone alone. A turn multiplied onto the bone every frame would then be applied
// again and again: the chest spun in play (strafing). So each frame: `release` (the clean pose goes back), the mixer, `keep` (it is
// remembered), and only then the turns, the reaching arms and the planted feet.

import * as THREE from 'three';

const _q = new THREE.Quaternion(), _p = new THREE.Quaternion();

export function makeTwister() { return { pre: null, at: null }; }

/** Call before `mixer.update`: puts the bones back to the pose the clips gave them last frame. `hips` (optional) also gets its position back. */
export function release(tw, bones, hips = null) {
  if (!tw.pre) return;
  bones.forEach((b, i) => b.quaternion.copy(tw.pre[i]));
  if (hips) hips.position.copy(tw.at);
}

/** Call after `mixer.update`, before anything is laid on top: remembers the clean pose. */
export function keep(tw, bones, hips = null) {
  tw.pre ||= bones.map(() => new THREE.Quaternion()); tw.at ||= new THREE.Vector3();
  bones.forEach((b, i) => tw.pre[i].copy(b.quaternion));
  if (hips) tw.at.copy(hips.position);
}

/** Turn `bone` by the world-space rotation `q`, whatever its own axes are. Children follow. */
export function rotateBoneWorld(bone, q) {
  bone.parent.getWorldQuaternion(_p);
  bone.quaternion.premultiply(_q.copy(_p).invert().multiply(q).multiply(_p));
  bone.updateMatrixWorld(true);
}
