// M.3f: re-proportions a loaded race model once (the result is cached with the GLB and cloned per character).
// A piecewise-linear vertical warp: everything below the knee is stretched by shinK, the thigh by thighK, and everything above
// the hip is carried along. Vertices of every skinned mesh and the bone rest positions are warped the same way, then the
// inverse bind matrices are recomputed, so the skinning stays consistent.

import * as THREE from 'three';
import { RACE_FIT } from './race-fit-data.js';

/** New height of a point at height y; kneeY and hipY are the knee and hip joint heights. Continuous, monotonic. */
export function warpY(y, kneeY, hipY, thighK, shinK) {
  if (y <= kneeY) return y * shinK;
  const kneeNew = kneeY * shinK;
  if (y <= hipY) return kneeNew + (y - kneeY) * thighK;
  return kneeNew + (hipY - kneeY) * thighK + (y - hipY);
}

/** Thigh / shin ratio after the fit, from the rest lengths. */
export function fitRatio(thigh, shin, thighK, shinK) { return (thigh * thighK) / (shin * shinK); }

const _p = new THREE.Vector3(), _m = new THREE.Matrix4(), _inv = new THREE.Matrix4();

/** Apply RACE_FIT[race] to `scene` in place (idempotent). Returns the info the humanmodel needs, or null for no fit. */
export function fitRaceModel(scene, race) {
  const fit = RACE_FIT[race];
  if (!fit) return null;
  if (scene.userData.fit) return scene.userData.fit;
  scene.updateMatrixWorld(true);
  const bones = new Map();
  scene.traverse((o) => { if (o.isBone) bones.set(o.name.replace(/^mixamorig:?/, ''), o); });
  const wy = (n) => bones.get(n).getWorldPosition(_p.set(0, 0, 0)).y;
  const hipY = wy('LeftUpLeg'), kneeY = wy('LeftLeg');
  const W = (y) => warpY(y, kneeY, hipY, fit.thighK, fit.shinK);

  // vertices (mesh-local -> world, warp, back)
  const skinned = [];
  scene.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
  for (const mesh of skinned) {
    const pos = mesh.geometry.attributes.position;
    _m.copy(mesh.matrixWorld); _inv.copy(_m).invert();
    for (let i = 0; i < pos.count; i++) {
      _p.fromBufferAttribute(pos, i).applyMatrix4(_m);
      _p.y = W(_p.y);
      _p.applyMatrix4(_inv);
      pos.setXYZ(i, _p.x, _p.y, _p.z);
    }
    pos.needsUpdate = true;
    mesh.geometry.computeBoundingBox();
    mesh.geometry.computeBoundingSphere();
  }
  // bones, top-down: world position warped, rotation kept
  const world = new Map();
  for (const b of bones.values()) world.set(b, b.getWorldPosition(new THREE.Vector3()));
  const place = (b) => {
    const target = world.get(b).clone();
    target.y = W(target.y);
    if (b.parent) { b.parent.updateMatrixWorld(true); b.position.copy(b.parent.worldToLocal(target)); }
    b.updateMatrixWorld(true);
    for (const c of b.children) if (c.isBone) place(c);
  };
  const roots = [...bones.values()].filter((b) => !b.parent?.isBone);
  roots.forEach(place);
  scene.updateMatrixWorld(true);
  for (const mesh of skinned) mesh.skeleton.calculateInverses();

  // The sculpted robe's skirt is replaced by the procedural coat: drop its triangles below the cut.
  if (fit.cutBelowHip != null) {
    const cut = W(hipY) - fit.cutBelowHip;
    for (const mesh of skinned) {
      if (!/robe/i.test(mesh.name) && !/robe/i.test(mesh.material?.name || '')) continue;
      const g = mesh.geometry, idx = g.index, pos = g.attributes.position, keep = [];
      _m.copy(mesh.matrixWorld);
      const ys = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) ys[i] = _p.fromBufferAttribute(pos, i).applyMatrix4(_m).y;
      for (let t = 0; t < idx.count; t += 3) {
        const a = idx.getX(t), b2 = idx.getX(t + 1), c = idx.getX(t + 2);
        if (Math.max(ys[a], ys[b2], ys[c]) > cut) keep.push(a, b2, c);
      }
      g.setIndex(keep);
      g.clearGroups();
    }
  }
  const info = { ...fit, hipY: W(hipY), kneeY: W(kneeY) };
  scene.userData.fit = info;
  return info;
}
