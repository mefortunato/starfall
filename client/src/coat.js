// M.3f: procedural coat skirt and trouser tubes for the Lumen (original design, in the style of character.js's procedural
// rigs). The skirt hangs from the pelvis bone; every frame its rings are moved by `coatOffsets` (pure, tested in
// tests/coat.test.js): the front and back panels are pushed clear of the swinging legs and the hem lags behind the body's
// velocity through a damped spring, with a little flutter at speed. The trousers are rigid tubes on the leg bones.

import * as THREE from 'three';
import { COAT, LEGWEAR } from './coat-data.js';

const lerp = (a, b, t) => a + (b - a) * t;

/** Height-dependent leg z (forward positive) at `depth` below the hip, for a thigh at angle `a` (rad forward) and knee flexion `kf`. */
export function legZ(depth, a, kf, thigh) {
  if (depth <= thigh) return Math.sin(a) * depth;
  return Math.sin(a) * thigh + Math.sin(a - kf) * (depth - thigh);
}

/** Damped spring state for the hem lag: { x, z, vx, vz } advanced by dt towards the target. */
export function springStep(s, tx, tz, dt, P) {
  const steps = Math.max(1, Math.ceil(dt / 0.008)), h = dt / steps;
  for (let i = 0; i < steps; i++) {
    s.vx += (P.spring * (tx - s.x) - 2 * P.damping * Math.sqrt(P.spring) * s.vx) * h;
    s.vz += (P.spring * (tz - s.z) - 2 * P.damping * Math.sqrt(P.spring) * s.vz) * h;
    s.x += s.vx * h; s.z += s.vz * h;
  }
  const m = Math.hypot(s.x, s.z);
  if (m > P.maxSway) { s.x *= P.maxSway / m; s.z *= P.maxSway / m; }
}

/** The lag target (model-local x right/left, z forward) for a model-local velocity. */
export function swayTarget(vx, vz, P) {
  return [Math.max(-P.maxSway, Math.min(P.maxSway, -vx * P.dragSide)), Math.max(-P.maxSway, Math.min(P.maxSway, -vz * P.dragFront))];
}

/**
 * Vertex positions of the skirt (flat array, rings x segments x 3), relative to the pelvis bone, in model axes.
 * `rest(k, j)` ring k (0 waist .. R-1 hem), segment j; angle 0 is the front (+z). legs: [{ a, kf }, { a, kf }] thigh angle
 * (rad, forward positive) and knee flexion; thigh the thigh length; sway {x, z} the spring state; speed m/s; t seconds.
 */
export function coatOffsets(P, geo, legs, thigh, sway, speed, t, out) {
  const { R, N, waistY, hemY } = geo;
  const speedF = Math.min(1, speed / P.flutterSpeed);
  let n = 0;
  for (let k = 0; k < R; k++) {
    const f = k / (R - 1), w = Math.pow(f, 1.3);
    const y0 = lerp(waistY, hemY, f);
    const fl = Math.pow(f, P.flare);
    const rx = lerp(P.waistRX, P.hemRX, fl), rz = lerp(P.waistRZ, P.hemRZ, fl);
    const depth = -y0;                       // below the pelvis bone
    const dd = Math.max(0, depth);
    let zF = -1e9, zB = 1e9;
    for (const L of legs) { const z = legZ(dd, L.a, L.kf, thigh); zF = Math.max(zF, z); zB = Math.min(zB, z); }
    const mag = Math.hypot(sway.x, sway.z);
    for (let j = 0; j < N; j++) {
      const th = (j / N) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      let x = s * rx, z = c * rz, y = y0;
      if (c > 0) z = Math.max(z, (zF + P.legClear) * c);
      else z = Math.min(z, (zB - P.legClear) * -c);
      x += sway.x * w; z += sway.z * w;
      y += mag * P.lift * w;                // the hem rises as it swings out
      y += Math.sin(t * P.flutterRate + th * 2 + f * 3) * P.flutter * speedF * w;
      out[n++] = x; out[n++] = y; out[n++] = z;
    }
  }
  return out;
}

/** Index buffer for rings x segments (wraps around, open at top and hem). */
export function skirtIndex(R, N) {
  const idx = [];
  for (let k = 0; k < R - 1; k++) for (let j = 0; j < N; j++) {
    const a = k * N + j, b = k * N + (j + 1) % N, c = (k + 1) * N + j, d = (k + 1) * N + (j + 1) % N;
    idx.push(a, c, b, b, c, d);
  }
  return idx;
}

export class Coat {
  /**
   * hips: the pelvis bone; hipsWorldQ its rest world quaternion; geo { hipsY, kneeY, hipY } in model units (rest world heights);
   * legDims { thigh, shin, up: [boneL, boneR], knee: [bonL, bonR] } the leg bones.
   */
  constructor(race, hips, hipsWorldQ, rest) {
    const P = this.P = COAT[race];
    this.race = race;
    this.group = new THREE.Group();
    this.group.name = 'coat';
    this.group.quaternion.copy(hipsWorldQ).invert();
    hips.add(this.group);
    const N = P.segments, R = P.rings;
    this.geo = { R, N, waistY: P.waistUp, hemY: rest.kneeY - P.hemBelowKnee - rest.hipsY };
    this.thigh = rest.thigh;
    this.pos = new Float32Array(R * N * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(skirtIndex(R, N));
    this.geometry = g;
    this.material = new THREE.MeshStandardMaterial({ color: P.color, roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide });
    this.material.name = 'Human.coat';
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'coat-skirt';
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
    this.sway = { x: 0, z: 0, vx: 0, vz: 0 };
    this.t = 0;
    this.update(0, { x: 0, z: 0 }, [{ a: 0, kf: 0 }, { a: 0, kf: 0 }]);
  }

  /** v: model-local velocity {x (left of the model's +x), z (forward)}, m/s; legs: [{a, kf}] x2. */
  update(dt, v, legs) {
    const P = this.P;
    this.t += dt;
    const [tx, tz] = swayTarget(v.x, v.z, P);
    if (dt > 0) springStep(this.sway, tx, tz, Math.min(dt, 0.1), P);
    coatOffsets(P, this.geo, legs, this.thigh, this.sway, Math.hypot(v.x, v.z), this.t, this.pos);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  dispose() { this.geometry.dispose(); this.material.dispose(); }
}

/** Rigid trouser tubes on the leg bones (model-axes groups, so cylinders are built along the rest-pose bone direction). */
export function addTrousers(race, legBones, material) {
  const W = LEGWEAR[race];
  const out = [];
  for (const { bone, restQ, vec, kind, closeEnd } of legBones) {
    const [r0, r1] = W[kind];
    const len = vec.length();
    const grp = new THREE.Group();
    grp.quaternion.copy(restQ).invert();
    bone.add(grp);
    const geo = new THREE.CylinderGeometry(r0, r1, len * 1.04, W.seg, 1, true);   // +y (top) points back to the hip: wide end first
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    // cylinder axis +y -> the bone direction (hip->knee), centred on the segment
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vec.clone().normalize().negate());
    mesh.quaternion.copy(q);
    mesh.position.copy(vec).multiplyScalar(0.5);
    mesh.position.z -= W.backShift;
    grp.add(mesh);
    if (closeEnd) {
      const knee = new THREE.Mesh(new THREE.SphereGeometry(r1 * 1.02, W.seg, 6), material);
      knee.position.copy(vec); knee.castShadow = true; knee.frustumCulled = false; grp.add(knee);
    }
    out.push(mesh);
  }
  return out;
}
