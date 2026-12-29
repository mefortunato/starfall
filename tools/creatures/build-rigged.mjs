#!/usr/bin/env node
// Builds client/public/models/<name>.glb from an image-to-3D mesh (art/<name>/, see the README there) and its rig in rigs/<name>.mjs:
// thins it, paints it, gives it a skeleton and weights, and bakes the clips.   node tools/creatures/build-rigged.mjs broodmother [...]
// The Hive Tyrant has its own older builder (build-tyrant.mjs). What a rig file holds:
//   node, kind     the model's name in the file, and its key in CREATURE_MODELS
//   raw, turn      the source mesh; turn: true when it faces -z, 'x' when it faces +x
//   adjust(x, y, z)  optional: where a point of the source mesh should really be, to put right a part that came out in the wrong place
//   build          triangles, texture, quality, fill, lime, eyes, accent (see paint in sculpt-lib.mjs), smooth (weight softening passes), fps
//   bones, sided   bone: [parent, joint]; units of the model's height, feet on y = 0, facing +z, left side at +x. A sided bone is
//                  written once for the left side and mirrored; its parent may be sided or not. The first bone is the root.
//   region(x, y, z, ss)   the weight of each bone at a point, x >= 0 (region(..., side) gets 'L' or 'R' for lopsided models)
//   legs           [{ hip, knee, foot }]: solved from hip to foot, so planted feet never slide
//   clips(stride)  { name: { dur, pose(t 0..1) } or { dur, keys: [[s, pose], ...] }, ground? }. Pose channels: at (root offset), <bone>
//                  (angles around the world axes of the rest pose: +x leans forward, +y turns left, +z on the left lifts outwards),
//                  move_<bone> (slides a bone that is not the root, along its parent's axes), step_<foot> (foot offset), sole_<foot> (foot angles), size_<bone> (added to its scale of 1)
import * as THREE from 'three';
import { CREATURE_MODELS } from '../../client/src/creature-models-data.js';
import { readRaw, thin, paint, newModel, writeModel, placeKey } from './sculpt-lib.mjs';

const V3 = (a) => new THREE.Vector3(...a), ONE = V3([1, 1, 1]);
const ss = (a, b, v) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
const E = (a = [0, 0, 0]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(a[0], a[1], a[2], 'YXZ'));

async function build(file) {
  const rig = (await import(`./rigs/${file}.mjs`)).default, B = rig.build, spec = CREATURE_MODELS[rig.kind], NAME = rig.node;
  const raw = await readRaw(rig.raw), { lo, hi } = raw, s = 1 / (hi[1] - lo[1]), f = rig.turn ? -1 : 1, cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2;
  for (let i = 0; i < raw.pos.length; i += 3) { raw.pos[i] = (raw.pos[i] - cx) * s * f; raw.pos[i + 1] = (raw.pos[i + 1] - lo[1]) * s; raw.pos[i + 2] = (raw.pos[i + 2] - cz) * s * f; }
  if (rig.turn === 'x') for (const a of [raw.pos, raw.normal]) for (let i = 0; a && i < a.length; i += 3) [a[i], a[i + 2]] = [a[i + 2], -a[i]];   // (x, z) -> (z, -x), on top of the half turn above
  if (rig.adjust) for (let i = 0; i < raw.pos.length; i += 3) { const q = rig.adjust(raw.pos[i], raw.pos[i + 1], raw.pos[i + 2]); for (let k = 0; k < 3; k++) raw.pos[i + k] = q[k]; }
  const mesh = thin(raw, B.triangles), n = mesh.pos.length / 3;

  // ---- skeleton
  const bones = [], sided = new Set(rig.sided ?? []);
  for (const [name, [parent, at]] of Object.entries(rig.bones)) {
    if (!sided.has(name)) { bones.push({ name, parent, at: V3(at) }); continue; }
    for (const S of ['L', 'R']) bones.push({ name: name + S, parent: sided.has(parent) ? parent + S : parent, at: V3([S === 'L' ? at[0] : -at[0], at[1], at[2]]) });
  }
  const order = new Map(bones.map((b, i) => [b.name, i])), NB = bones.length, rootBone = bones[0];
  const legs = (rig.legs ?? []).flatMap((l) => ['L', 'R'].map((S) => ({ hip: l.hip + S, knee: l.knee + S, foot: l.foot + S, fwd: l.fwd ?? 0.5 })));
  const legOf = new Map(legs.map((l) => [l.hip, l])), solved = new Set(legs.flatMap((l) => [l.hip, l.knee, l.foot]));

  // ---- weights: by region, softened over the surface (never across a gap, because only connected vertices share)
  const place = new Map(), placeOf = new Uint32Array(n);
  for (let v = 0; v < n; v++) { const k = placeKey(mesh.pos, v); if (!place.has(k)) place.set(k, place.size); placeOf[v] = place.get(k); }
  const near = Array.from({ length: place.size }, () => new Set());
  let W = Array.from({ length: place.size }, () => new Float32Array(NB));
  for (let v = 0; v < n; v++) {
    const [x, y, z] = mesh.pos.subarray(v * 3, v * 3 + 3), w = W[placeOf[v]].fill(0), S = x >= 0 ? 'L' : 'R';
    for (const [name, k] of Object.entries(rig.region(Math.abs(x), y, z, ss, S))) {
      const i = order.get(sided.has(name) ? name + S : name);
      if (i === undefined) throw new Error(`${file}: region names an unknown bone ${name}`);
      w[i] += Math.max(0, k);
    }
  }
  for (let t = 0; t < mesh.idx.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const p = placeOf[mesh.idx[t + a]], q = placeOf[mesh.idx[t + b]]; if (p !== q) { near[p].add(q); near[q].add(p); } }
  for (let pass = 0; pass < B.smooth; pass++) W = W.map((w, i) => { const o = w.map((k) => k * 0.5), m = near[i].size || 1; for (const j of near[i]) for (let b = 0; b < NB; b++) o[b] += W[j][b] * 0.5 / m; return o; });
  const joints = new Uint8Array(n * 4), weights = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) {
    const top = [...W[placeOf[v]].entries()].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((a, [, k]) => a + k, 0);
    top.forEach(([b, k], i) => { joints[v * 4 + i] = k > 0 ? b : 0; weights[v * 4 + i] = k / sum; });
  }

  // ---- poses -> { local, world, sizes }: rotations of every bone, with the legs solved
  function solve(pose) {
    const local = new Map(), turn = new Map(), at = new Map(), sizes = new Map(), moves = new Map();
    for (const b of bones) {
      const p = b.parent ? bones[order.get(b.parent)] : null, pq = p ? turn.get(p.name) : new THREE.Quaternion();
      at.set(b.name, p ? b.at.clone().sub(p.at).add(V3(pose[`move_${b.name}`] ?? [0, 0, 0])).applyQuaternion(pq).add(at.get(p.name)) : b.at.clone().add(V3(pose.at ?? [0, 0, 0])));
      if (pose[`size_${b.name}`]) sizes.set(b.name, V3(pose[`size_${b.name}`]).add(ONE));
      if (p && pose[`move_${b.name}`]) moves.set(b.name, V3(pose[`move_${b.name}`]).add(b.at).sub(p.at));
      const l = legOf.get(b.name);
      if (l) {
        const knee = bones[order.get(l.knee)].at, foot = bones[order.get(l.foot)].at, H = at.get(b.name), T = foot.clone().add(V3(pose[`step_${l.foot}`] ?? [0, 0, 0]));
        const l1 = b.at.distanceTo(knee), l2 = knee.distanceTo(foot), to = T.sub(H), d = Math.min(to.length(), (l1 + l2) * 0.999), dir = to.normalize();
        const bend = knee.clone().sub(b.at).applyQuaternion(pq);                       // the knee goes where it already points, helped by fwd
        bend.add(V3([0, 0, l.fwd * l1]).applyQuaternion(pq)).addScaledVector(dir, -bend.dot(dir)).normalize();
        const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
        const K = H.clone().addScaledVector(dir, along).addScaledVector(bend, out), A = H.clone().addScaledVector(dir, d);
        const aim = (from, to_) => new THREE.Quaternion().setFromUnitVectors(from.clone().applyQuaternion(pq).normalize(), to_.clone().normalize()).multiply(pq);
        turn.set(l.hip, aim(knee.clone().sub(b.at), K.clone().sub(H))); turn.set(l.knee, aim(foot.clone().sub(knee), A.clone().sub(K))); turn.set(l.foot, E(pose[`sole_${l.foot}`]));
      } else if (!solved.has(b.name)) turn.set(b.name, pq.clone().multiply(E(pose[b.name])));
      local.set(b.name, pq.clone().invert().multiply(turn.get(b.name)));
    }
    return { local, turn, at, sizes, moves };
  }
  function sampled(clip, t) {
    if (clip.pose) return clip.pose(t / clip.dur);
    t = Math.min(t, clip.keys.at(-1)[0]);   // single-precision times can land just past the end
    const i = Math.max(0, clip.keys.findIndex(([at]) => at >= t) - 1), [t0, a] = clip.keys[i], [t1, b] = clip.keys[i + 1], k = ss(0, 1, (t - t0) / (t1 - t0)), out = {};
    for (const c of new Set([...Object.keys(a), ...Object.keys(b)])) out[c] = [0, 1, 2].map((j) => (a[c]?.[j] ?? 0) * (1 - k) + (b[c]?.[j] ?? 0) * k);
    return out;
  }
  /** Lowest vertex of the posed model. */
  function lowest({ turn, at }) {
    const m = bones.map((b) => new THREE.Matrix4().compose(at.get(b.name), turn.get(b.name), ONE).multiply(new THREE.Matrix4().makeTranslation(b.at.clone().negate())));
    let low = Infinity; const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) { let y = 0; for (let k = 0; k < 4; k++) if (weights[i * 4 + k]) y += v.fromArray(mesh.pos, i * 3).applyMatrix4(m[joints[i * 4 + k]]).y * weights[i * 4 + k]; low = Math.min(low, y); }
    return low;
  }

  // ---- write
  const maps = paint(raw.image, B), { doc, scene, mat, acc } = newModel(rig.kind, maps);
  const top = doc.createNode(NAME), nodes = bones.map((b) => doc.createNode(b.name)), skin = doc.createSkin(NAME), inv = new Float32Array(NB * 16);
  scene.addChild(top);
  bones.forEach((b, i) => {
    const p = b.parent && bones[order.get(b.parent)];
    nodes[i].setTranslation((p ? b.at.clone().sub(p.at) : b.at).toArray());
    (p ? nodes[order.get(b.parent)] : top).addChild(nodes[i]);
    skin.addJoint(nodes[i]);
    inv.set(new THREE.Matrix4().makeTranslation(b.at.clone().negate()).toArray(), i * 16);
  });
  skin.setSkeleton(nodes[0]).setInverseBindMatrices(acc('MAT4', inv));
  top.addChild(doc.createNode(`${file}_body`).setSkin(skin).setMesh(doc.createMesh(`${file}_body`).addPrimitive(doc.createPrimitive()
    .setAttribute('POSITION', acc('VEC3', mesh.pos)).setAttribute('NORMAL', acc('VEC3', mesh.normal)).setAttribute('TEXCOORD_0', acc('VEC2', mesh.uv))
    .setAttribute('JOINTS_0', acc('VEC4', joints)).setAttribute('WEIGHTS_0', acc('VEC4', weights)).setIndices(acc('SCALAR', mesh.idx)).setMaterial(mat))));
  for (const [name, clip] of Object.entries(rig.clips((spec.stride ?? 1) / spec.height))) {
    const count = Math.round(clip.dur * B.fps) + 1, times = Float32Array.from({ length: count }, (_, i) => i / (count - 1) * clip.dur), anim = doc.createAnimation(`${NAME}|${name}`);
    const rot = bones.map(() => new Float32Array(count * 4)), move = new Float32Array(count * 3), size = new Map(), slid = new Map(), input = acc('SCALAR', times);
    let floor = 0;
    times.forEach((t, f) => {
      const pose = sampled(clip, t);
      if (clip.ground) for (let i = 0; i < 4; i++) { const low = lowest(solve(pose)); if (low > -0.004) break; pose.at = [pose.at?.[0] ?? 0, (pose.at?.[1] ?? 0) - low, pose.at?.[2] ?? 0]; }
      const o = solve(pose);
      if (!rig.floats && f % 5 === 0) floor = Math.min(floor, lowest(o));
      move.set(o.at.get(rootBone.name).toArray(), f * 3);
      bones.forEach((b, i) => { const r = o.local.get(b.name); if (f && r.dot(new THREE.Quaternion().fromArray(rot[i], (f - 1) * 4)) < 0) r.set(-r.x, -r.y, -r.z, -r.w); rot[i].set(r.toArray(), f * 4); });
      for (const b of o.moves.keys()) if (!slid.has(b)) { const home = nodes[order.get(b)].getTranslation(), d = new Float32Array(count * 3); for (let i = 0; i < count; i++) d.set(home, i * 3); slid.set(b, d); }
      for (const [b, v] of o.moves) slid.get(b).set(v.toArray(), f * 3);
      for (const [b, v] of o.sizes) { if (!size.has(b)) size.set(b, new Float32Array(count * 3).fill(1)); size.get(b).set(v.toArray(), f * 3); }
    });
    const track = (node, path, type, data) => { const sm = doc.createAnimationSampler().setInput(input).setOutput(acc(type, data)); anim.addSampler(sm).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sm)); };
    if (floor < -0.02) console.warn(`${file} ${name}: goes ${(-floor * spec.height).toFixed(2)} m under the ground`);
    bones.forEach((b, i) => { if (rot[i].some((v, k) => Math.abs(v - (k % 4 === 3 ? 1 : 0)) > 1e-5)) track(nodes[i], 'rotation', 'VEC4', rot[i]); });
    track(nodes[0], 'translation', 'VEC3', move);
    for (const [b, data] of slid) track(nodes[order.get(b)], 'translation', 'VEC3', data);
    for (const [b, data] of size) track(nodes[order.get(b)], 'scale', 'VEC3', data);
  }
  const out = `client/public/models/${file}.glb`, kb = await writeModel(doc, out);
  console.log(`${file}: ${raw.idx.length / 3} -> ${mesh.idx.length / 3} triangles, ${n} vertices, ${NB} bones; ${(maps.lit * 100).toFixed(1)}% glows; ${out} (${kb} KB)`);
}
for (const file of process.argv.slice(2)) await build(file);
