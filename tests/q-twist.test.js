// Track Q.1b: the real per-frame application of the chest counter-twist (not just locoStep's numbers).
// Rig: group (aim yaw) > yaw group (legs turn here) > root > pelvis > spine_01..03, with a real AnimationMixer playing a STEADY pose
// (the case where three.js does not rewrite the bones), then a changing one. The chest must keep facing the aim at every frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeLocoState, locoStep, torsoTwist } from '../client/src/q-locomotion.js';
import { makeTwister, releaseTwist, applyTwist } from '../client/src/q-twist.js';
import { Q_MOTION as P } from '../client/src/q-character-data.js';

const DT = 1 / 60;
const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));

function rig(steady) {
  const group = new THREE.Group(), yaw = new THREE.Group(), root = new THREE.Bone(), pelvis = new THREE.Bone();
  root.name = 'root'; pelvis.name = 'pelvis';
  const spine = ['spine_01', 'spine_02', 'spine_03'].map((n, i) => { const b = new THREE.Bone(); b.name = n; b.position.set(0, 0.12, 0); b.rotation.x = -0.08 * (i + 1); return b; });
  group.add(yaw); yaw.add(root); root.rotation.x = -Math.PI / 2; root.add(pelvis); pelvis.rotation.x = 0.14;
  let prev = pelvis; for (const b of spine) { prev.add(b); prev = b; }
  const chestTip = new THREE.Object3D(); chestTip.position.set(1, 0, 0); spine[2].add(chestTip);   // the character's left shoulder direction
  // clip: spine bones breathe a little (or hold still)
  const tracks = spine.map((b, i) => {
    const q0 = b.quaternion.clone(), q1 = q0.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(steady ? 0 : 0.05, 0, 0)));
    return new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, [0, 1, 2], [...q0.toArray(), ...q1.toArray(), ...q0.toArray()]);
  });
  const mixer = new THREE.AnimationMixer(group);
  mixer.clipAction(new THREE.AnimationClip('c', 2, tracks)).play();
  return { group, yaw, spine, mixer, chestTip };
}

/** One game frame the way QCharacter.animate does it: legs yaw, release, mixer, twist. */
function frame(r, tw, offset) {
  r.yaw.rotation.y = offset;
  releaseTwist(tw, r.spine);
  r.mixer.update(DT);
  r.yaw.updateMatrixWorld(true);
  applyTwist(tw, r.spine, Math.abs(offset) > 0.01 ? torsoTwist(offset, P.chestShare) : null);
}
const chestYaw = (r) => { r.group.updateMatrixWorld(true); const v = new THREE.Vector3(); r.chestTip.getWorldPosition(v); r.spine[2].getWorldPosition(_o); return Math.atan2(v.x - _o.x, v.z - _o.z); };
const _o = new THREE.Vector3();

for (const steady of [true, false]) {
  test(`strafing: the chest keeps facing the aim at every frame, no drift (${steady ? 'steady pose' : 'moving pose'})`, () => {
    const r = rig(steady), tw = makeTwister();
    // reference: the chest's yaw without any leg turn or twist
    frame(r, tw, 0); const base = chestYaw(r);
    let st = makeLocoState(), worst = 0;
    const seq = [];
    for (let i = 0; i < 180; i++) seq.push([0, 8.5]);        // strafe left
    for (let i = 0; i < 180; i++) seq.push([0, -8.5]);       // then right
    for (let i = 0; i < 120; i++) seq.push([-8.5, 0]);       // then backwards
    for (let i = 0; i < 120; i++) seq.push([0, 0]);          // then stop
    for (const [f, l] of seq) {
      st = locoStep(st, f, l, DT, P);
      frame(r, tw, st.offset);
      // the legs yaw group turned by `offset`; the chest must still face where it faced with no twist (the aim)
      const err = Math.abs(wrap(chestYaw(r) - base)) * 180 / Math.PI;
      worst = Math.max(worst, steady ? err : 0);
      if (steady) assert.ok(err < 3.5, `chest off the aim by ${err.toFixed(1)} deg`);
      else assert.ok(err < 8, `chest off the aim by ${err.toFixed(1)} deg`);   // the moving pose itself nods a few degrees
    }
    // after standing still the chest is exactly where it started
    for (let i = 0; i < 30; i++) frame(r, tw, 0);
    if (steady) assert.ok(Math.abs(wrap(chestYaw(r) - base)) < 1e-4, 'chest returns to the aim');
  });
}

test('control: a twist multiplied onto the bones every frame without releasing it piles up (what spun the chest in play)', () => {
  const r = rig(true), tw = makeTwister();
  frame(r, tw, 0); const base = chestYaw(r);
  let worst = 0;
  for (let i = 0; i < 120; i++) {   // the old code: no release before the mixer
    r.yaw.rotation.y = 0.9;
    r.mixer.update(DT);
    r.yaw.updateMatrixWorld(true);
    applyTwist({ pre: null }, r.spine, torsoTwist(0.9, P.chestShare));
    worst = Math.max(worst, Math.abs(wrap(chestYaw(r) - base)));
  }
  assert.ok(worst > 0.5, `expected the old application to drift, worst ${worst}`);
});
