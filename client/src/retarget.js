// Moves animation clips from one humanoid rig to another whose rest pose differs (the clips' T-pose, our bodies' relaxed A-pose).
//
// Per frame and bone: the source bone's rotation away from its rest, in world axes, is applied to our bone after `align`, the turn that
// brings our resting limb onto the source's resting limb. Limbs then point exactly where the clip's limbs point, whatever pose each rig was built in.

import * as THREE from 'three';
import { Q_RETARGET, Q_RETARGET_ROOT, Q_ALIGN } from './q-character-data.js';

export const san = (n) => THREE.PropertyBinding.sanitizeNodeName(n);
const Q = () => new THREE.Quaternion(), V = () => new THREE.Vector3();

/** Rotation taking the frame (dir a, second axis a2) onto (dir b, second axis b2); the second axes are squared up against the first. */
export function alignFrames(a, a2, b, b2) {
  const basis = (d, s) => { const x = d.clone().normalize(), z = s.clone().addScaledVector(x, -s.dot(x)).normalize(); return new THREE.Matrix4().makeBasis(x, V().crossVectors(z, x), z); };
  return Q().setFromRotationMatrix(basis(b, b2).multiply(basis(a, a2).transpose()));
}

/** Per target bone: the alignment turn. `S` and `T` map bone names to rest-pose bones (world matrices up to date). */
export function restAlignment(S, T) {
  const at = (b) => b.getWorldPosition(V()), out = new Map();
  const srcOf = new Map(Object.entries(Q_RETARGET).map(([s, t]) => [t, S.get(san(s))]));
  const dirs = (bone, child) => {
    const s = srcOf.get(bone), sc = srcOf.get(child), t = T.get(bone), tc = T.get(child);
    return s && sc && t && tc ? [at(tc).sub(at(t)), at(sc).sub(at(s))] : null;
  };
  for (const [bone, rule] of Object.entries(Q_ALIGN)) {
    const d = dirs(bone, rule.child); if (!d) continue;
    let second;
    if (rule.across) second = dirs(rule.across[0], rule.across[1]);                      // e.g. the knuckle line
    else if (rule.hinge) { const h = dirs(rule.hinge[0], rule.hinge[1]), f = dirs(rule.hinge[1], rule.hinge[2]); second = h && f && [h[0].cross(f[0]), new THREE.Vector3(...rule.source)]; }   // the elbow's axis: our forearm rests slightly bent
    else second = [new THREE.Vector3(...rule.up), new THREE.Vector3(...rule.up)];
    if (!second) continue;
    if (rule.flat) { d[0].y = 0; d[1].y = 0; }                                           // feet: only their heading, the sole stays level
    out.set(bone, alignFrames(d[0], second[0], d[1], second[1]));
  }
  // finger joints past the first follow the hand when nothing better is known
  for (const [t] of srcOf) if (!out.has(t)) { const m = /^(thumb|index|middle|ring|pinky)_\d\d_([lr])$/.exec(t); if (m) { const h = out.get(`${m[1]}_02_${m[2]}`) || out.get(`hand_${m[2]}`); if (h) out.set(t, h); } }
  return out;
}

/** Convert the clips in `names`; returns { name: AnimationClip } with tracks on the target's bone names. Both scenes must be in their rest pose. */
export function retargetClips(srcScene, srcClips, tgtScene, names) {
  srcScene.updateMatrixWorld(true); tgtScene.updateMatrixWorld(true);
  const S = new Map(), T = new Map(), srcBones = [], pairs = [];
  srcScene.traverse((o) => { if (o.isBone) { S.set(o.name, o); srcBones.push(o); } });
  tgtScene.traverse((o) => { if (o.isBone) T.set(o.name, o); });
  const align = restAlignment(S, T), from = new Map(Object.entries(Q_RETARGET).map(([s, t]) => [t, san(s)]));
  tgtScene.traverse((t) => {   // parents first
    const s = t.isBone && S.get(from.get(t.name));
    if (s) pairs.push({ s, t, unrest: s.getWorldQuaternion(Q()).invert(), rest: (align.get(t.name) || Q()).clone().multiply(t.getWorldQuaternion(Q())) });
  });
  const hipsS = S.get(san(Q_RETARGET_ROOT.from)), hipsT = T.get(Q_RETARGET_ROOT.to), rootS = hipsS.parent.matrixWorld, invT = hipsT.parent.matrixWorld.clone().invert();
  const restS = hipsS.getWorldPosition(V()), restT = hipsT.getWorldPosition(V()), scale = restT.y / restS.y;
  const out = {};
  const a = Q(), b = Q(), p = V();
  for (const name of names) {
    const clip = srcClips.find((c) => c.name === name);
    if (!clip) continue;
    const q = new Map(); let ip = null;
    for (const tr of clip.tracks) {
      const i = tr.name.lastIndexOf('.'), node = tr.name.slice(0, i), prop = tr.name.slice(i + 1);
      if (prop === 'quaternion') q.set(node, tr.createInterpolant());
      else if (prop === 'position' && node === hipsS.name) ip = tr.createInterpolant();
    }
    const times = clip.tracks.find((tr) => tr.name === `${hipsS.name}.quaternion`)?.times || clip.tracks[0].times;
    const vals = pairs.map(() => new Float32Array(times.length * 4)), hip = new Float32Array(times.length * 3), last = pairs.map(() => null);
    for (let k = 0; k < times.length; k++) {
      const ws = new Map(), wt = new Map();
      for (const s of srcBones) {
        const r = q.get(s.name)?.evaluate(times[k]);
        const local = r ? a.set(r[0], r[1], r[2], r[3]) : a.copy(s.quaternion);
        ws.set(s, (ws.get(s.parent) || (s.parent ? s.parent.getWorldQuaternion(Q()) : Q())).clone().multiply(local));
      }
      pairs.forEach((x, i) => {
        const w = ws.get(x.s).clone().multiply(x.unrest).multiply(x.rest), up = wt.get(x.t.parent) || x.t.parent.getWorldQuaternion(Q());
        wt.set(x.t, w);
        const l = b.copy(up).invert().multiply(w);
        if (last[i] && last[i].dot(l) < 0) l.set(-l.x, -l.y, -l.z, -l.w);   // the short way round between keys
        last[i] = l.clone(); l.toArray(vals[i], k * 4);
      });
      if (ip) { const r = ip.evaluate(times[k]); p.set(r[0], r[1], r[2]).applyMatrix4(rootS).sub(restS).multiplyScalar(scale).add(restT); } else p.copy(restT);
      p.applyMatrix4(invT).toArray(hip, k * 3);
    }
    out[name] = new THREE.AnimationClip(name, clip.duration, [...pairs.map((x, i) => new THREE.QuaternionKeyframeTrack(`${x.t.name}.quaternion`, times, vals[i])), new THREE.VectorKeyframeTrack(`${hipsT.name}.position`, times, hip)]);
  }
  return out;
}
