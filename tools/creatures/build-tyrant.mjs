#!/usr/bin/env node
// Builds client/public/models/hive-tyrant.glb from art/hive-tyrant/tyrant-raw.glb (the image-to-3D result, see the README there): thins
// it, paints it, gives it a skeleton and weights, and bakes the clips of tyrant-rig-data.mjs.   node tools/creatures/build-tyrant.mjs
import * as THREE from 'three';
import { CREATURE_MODELS } from '../../client/src/creature-models-data.js';
import { BONES, SIDED, PAD_SHARE, TYRANT_BUILD as B, region, clips } from './tyrant-rig-data.mjs';
import { readRaw, thin, paint, newModel, writeModel, placeKey } from './sculpt-lib.mjs';

const NAME = 'Hive_Tyrant', V3 = (a) => new THREE.Vector3(...a), spec = CREATURE_MODELS.tyrant;
const raw = await readRaw('art/hive-tyrant/tyrant-raw.glb'), { lo, hi } = raw;
const s = 1 / (hi[1] - lo[1]), cx = (lo[0] + hi[0]) / 2;
for (let i = 0; i < raw.pos.length; i += 3) { raw.pos[i] = (raw.pos[i] - cx) * s; raw.pos[i + 1] = (raw.pos[i + 1] - lo[1]) * s; raw.pos[i + 2] *= s; }
const mesh = thin(raw, B.triangles), n = mesh.pos.length / 3;

// ---- skeleton: name -> { index, parent, at }
const bones = [];
for (const [name, [parent, at]] of Object.entries(BONES)) {
  if (!SIDED.includes(name)) { bones.push({ name, parent, at: V3(at) }); continue; }
  for (const side of ['L', 'R']) bones.push({ name: name + side, parent: SIDED.includes(parent) ? parent + side : parent, at: V3([side === 'L' ? at[0] : -at[0], at[1], at[2]]) });
}
const order = new Map(bones.map((b, i) => [b.name, i])), bone = (name) => bones[order.get(name)];

// ---- weights: by region, softened over the surface (never across a gap, because only connected vertices share)
const ss = (a, b, v) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
const place = new Map(), placeOf = new Uint32Array(n);
for (let v = 0; v < n; v++) { const k = placeKey(mesh.pos, v); if (!place.has(k)) place.set(k, place.size); placeOf[v] = place.get(k); }
const NB = bones.length, near = Array.from({ length: place.size }, () => new Set());
let W = Array.from({ length: place.size }, () => new Float32Array(NB));
for (let v = 0; v < n; v++) {
  const [x, y, z] = mesh.pos.subarray(v * 3, v * 3 + 3), w = W[placeOf[v]].fill(0);
  for (const [name, k] of Object.entries(region(Math.abs(x), y, z, ss))) w[order.get(SIDED.includes(name) ? name + (x >= 0 ? 'L' : 'R') : name)] += k;
}
for (let t = 0; t < mesh.idx.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const p = placeOf[mesh.idx[t + a]], q = placeOf[mesh.idx[t + b]]; if (p !== q) { near[p].add(q); near[q].add(p); } }
for (let pass = 0; pass < B.smooth; pass++) W = W.map((w, i) => { const o = w.map((k) => k * 0.5), m = near[i].size || 1; for (const j of near[i]) for (let b = 0; b < NB; b++) o[b] += W[j][b] * 0.5 / m; return o; });
const joints = new Uint8Array(n * 4), weights = new Float32Array(n * 4);
for (let v = 0; v < n; v++) {
  const top = [...W[placeOf[v]].entries()].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((a, [, k]) => a + k, 0);
  top.forEach(([b, k], i) => { joints[v * 4 + i] = k > 0 ? b : 0; weights[v * 4 + i] = k / sum; });
}

// ---- poses: channels of tyrant-rig-data.mjs -> local rotations, with the legs solved from hip to ankle
const E = (a = [0, 0, 0]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(a[0], a[1], a[2], 'YXZ')), UNIT = new THREE.Quaternion();
function solve(pose) {
  const local = new Map(bones.map((b) => [b.name, new THREE.Quaternion()])), hipAt = bone('hips').at.clone().add(V3(pose.at ?? [0, 0, 0]));
  const q = E(pose.hips);
  local.set('hips', q);
  for (const k of ['spine', 'chest', 'head']) local.set(k, E(pose[k]));
  for (const S of ['L', 'R']) {
    const arm = E(pose[`arm${S}`]), pad = UNIT.clone().slerp(arm, PAD_SHARE);
    local.set(`pad${S}`, pad); local.set(`arm${S}`, pad.clone().invert().multiply(arm));
    local.set(`fore${S}`, E(pose[`fore${S}`])); local.set(`hand${S}`, E(pose[`hand${S}`]));
    const hip = bone(`thigh${S}`).at, knee = bone(`shin${S}`).at, ankle = bone(`foot${S}`).at;
    const H = hip.clone().sub(bone('hips').at).applyQuaternion(q).add(hipAt), T = ankle.clone().add(V3(pose[`step${S}`] ?? [0, 0, 0]));
    const l1 = hip.distanceTo(knee), l2 = knee.distanceTo(ankle), to = T.clone().sub(H), d = Math.min(to.length(), (l1 + l2) * 0.999);
    const dir = to.normalize(), bend = knee.clone().sub(hip).applyQuaternion(q);              // the knee goes forward and where it already points
    bend.add(V3([0, 0, 0.5]).applyQuaternion(q)).addScaledVector(dir, -bend.dot(dir)).normalize();
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const K = H.clone().addScaledVector(dir, along).addScaledVector(bend, out), A = H.clone().addScaledVector(dir, d);
    const turn = (from, to_) => new THREE.Quaternion().setFromUnitVectors(from.clone().applyQuaternion(q).normalize(), to_.clone().normalize()).multiply(q);
    const thigh = turn(knee.clone().sub(hip), K.clone().sub(H)), shin = turn(ankle.clone().sub(knee), A.clone().sub(K));
    local.set(`thigh${S}`, q.clone().invert().multiply(thigh)); local.set(`shin${S}`, thigh.clone().invert().multiply(shin));
    local.set(`foot${S}`, shin.clone().invert().multiply(E(pose[`sole${S}`])));
  }
  return { local, hipAt };
}
function sampled(clip, t) {
  if (clip.pose) return clip.pose(t / clip.dur);
  t = Math.min(t, clip.keys.at(-1)[0]);   // single-precision times can land just past the end
  const i = Math.max(0, clip.keys.findIndex(([at]) => at >= t) - 1), [t0, a] = clip.keys[i], [t1, b] = clip.keys[i + 1], k = ss(0, 1, (t - t0) / (t1 - t0)), out = {};
  for (const c of new Set([...Object.keys(a), ...Object.keys(b)])) out[c] = [0, 1, 2].map((j) => (a[c]?.[j] ?? 0) * (1 - k) + (b[c]?.[j] ?? 0) * k);
  return out;
}

/** Lowest vertex of the posed model. */
function lowest({ local, hipAt }) {
  const world = [], v = new THREE.Vector3(), m = new THREE.Matrix4(), ONE = V3([1, 1, 1]);
  bones.forEach((b, i) => {
    const p = b.parent && order.get(b.parent);
    world[i] = new THREE.Matrix4().compose(b.parent ? b.at.clone().sub(bones[p].at) : hipAt, local.get(b.name), ONE);
    if (b.parent) world[i].premultiply(world[p]);
  });
  const skinned = world.map((w, i) => w.clone().multiply(m.makeTranslation(bones[i].at.clone().negate())));
  let low = Infinity;
  for (let i = 0; i < n; i++) { let y = 0; for (let k = 0; k < 4; k++) if (weights[i * 4 + k]) y += v.fromArray(mesh.pos, i * 3).applyMatrix4(skinned[joints[i * 4 + k]]).y * weights[i * 4 + k]; low = Math.min(low, y); }
  return low;
}

// ---- write
const maps = paint(raw.image, B), { doc, scene, mat, acc } = newModel('tyrant', maps);
const top = doc.createNode(NAME), nodes = bones.map((b) => doc.createNode(b.name));
scene.addChild(top);
const skin = doc.createSkin(NAME), inv = new Float32Array(NB * 16);
bones.forEach((b, i) => {
  const p = b.parent && bone(b.parent);
  nodes[i].setTranslation((p ? b.at.clone().sub(p.at) : b.at).toArray());
  (p ? nodes[order.get(b.parent)] : top).addChild(nodes[i]);
  skin.addJoint(nodes[i]);
  inv.set(new THREE.Matrix4().makeTranslation(b.at.clone().negate()).toArray(), i * 16);
});
skin.setSkeleton(nodes[0]).setInverseBindMatrices(acc('MAT4', inv));
top.addChild(doc.createNode('tyrant_body').setSkin(skin).setMesh(doc.createMesh('tyrant_body').addPrimitive(doc.createPrimitive()
  .setAttribute('POSITION', acc('VEC3', mesh.pos)).setAttribute('NORMAL', acc('VEC3', mesh.normal)).setAttribute('TEXCOORD_0', acc('VEC2', mesh.uv))
  .setAttribute('JOINTS_0', acc('VEC4', joints)).setAttribute('WEIGHTS_0', acc('VEC4', weights)).setIndices(acc('SCALAR', mesh.idx)).setMaterial(mat))));
for (const [name, clip] of Object.entries(clips(spec.stride / spec.height))) {
  const count = Math.round(clip.dur * B.fps) + 1, times = Float32Array.from({ length: count }, (_, i) => i / (count - 1) * clip.dur), anim = doc.createAnimation(`${NAME}|${name}`);
  const rot = bones.map(() => new Float32Array(count * 4)), move = new Float32Array(count * 3), input = acc('SCALAR', times);
  let floor = 0;
  times.forEach((t, f) => {
    const pose = sampled(clip, t);
    if (clip.ground) for (let i = 0; i < 4; i++) { const low = lowest(solve(pose)); if (low > -0.004) break; pose.at = [pose.at?.[0] ?? 0, (pose.at?.[1] ?? 0) - low, pose.at?.[2] ?? 0]; }
    const { local, hipAt } = solve(pose);
    if (f % 5 === 0) floor = Math.min(floor, lowest({ local, hipAt }));
    move.set(hipAt.toArray(), f * 3);
    bones.forEach((b, i) => { const r = local.get(b.name); if (f && r.dot(new THREE.Quaternion().fromArray(rot[i], (f - 1) * 4)) < 0) r.set(-r.x, -r.y, -r.z, -r.w); rot[i].set(r.toArray(), f * 4); });
  });
  const track = (node, path, type, data) => { const sm = doc.createAnimationSampler().setInput(input).setOutput(acc(type, data)); anim.addSampler(sm).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sm)); };
  if (floor < -0.02) console.warn(`${name}: goes ${(-floor * spec.height).toFixed(2)} m under the ground`);
  bones.forEach((b, i) => track(nodes[i], 'rotation', 'VEC4', rot[i]));
  track(nodes[0], 'translation', 'VEC3', move);
}
const kb = await writeModel(doc, 'client/public/models/hive-tyrant.glb');
console.log(`${raw.idx.length / 3} -> ${mesh.idx.length / 3} triangles, ${n} vertices, ${NB} bones; ${(maps.lit * 100).toFixed(1)}% glows; wrote hive-tyrant.glb (${kb} KB)`);
