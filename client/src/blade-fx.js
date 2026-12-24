// What a fighting blade looks like in the air: a ribbon that follows the blade itself, a lit edge while it winds up, and the ward of a guard.
// Used by systems/guard.js for every soldier and for the first-person weapon. Numbers: guard-ui-data.js.

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { abs, atan, clamp, dot, exp, float, fract, length, max, min, mix, mod, pow, select, sin, smoothstep, step, uniform, uv, vec2, vec3 } from 'three/tsl';
import { mulberry32 } from '../../shared/terrain.js';
import { GUARD_UI as U } from './guard-ui-data.js';

const SLICES = 48, KEEP = 24;
let ribbonTex = null, edgeTex = null;

/** Across the ribbon: a hot line at the tip, streaks behind it, nothing at the hilt; along it: fading with age. */
function ribbonTexture() {
  if (ribbonTex) return ribbonTex;
  const w = 64, h = 64, d = new Uint8Array(w * h * 4), rnd = mulberry32(77), rows = Array.from({ length: h }, () => rnd());
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = y / (h - 1), age = x / (w - 1), streak = 0.35 + 0.65 * (rows[y] * 0.6 + rows[(y + 1) % h] * 0.4), tip = Math.exp(-(((v - 0.95) / 0.035) ** 2));
    const a = Math.min(1, (v ** 1.6) * streak * 0.55 * (1 - age) ** 1.7 + tip * (1 - age) ** 0.9), i = (y * w + x) * 4, c = 150 + 105 * Math.max(tip, (1 - age) ** 4);
    d[i] = d[i + 1] = d[i + 2] = c; d[i + 3] = 255 * a * (v > 0.99 ? 0.3 : 1);
  }
  ribbonTex = new THREE.DataTexture(d, w, h); ribbonTex.magFilter = ribbonTex.minFilter = THREE.LinearFilter; ribbonTex.needsUpdate = true;
  return ribbonTex;
}
/** A soft line of light: bright in the middle, thinning toward the tip. */
function edgeTexture() {
  if (edgeTex) return edgeTex;
  const w = 64, h = 32, d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / (w - 1), v = Math.abs(y / (h - 1) * 2 - 1), i = (y * w + x) * 4, ends = Math.min(1, u * 9, (1 - u) * 5);
    d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = 255 * ends * Math.min(1, Math.exp(-v * v * 9) * 0.45 + Math.exp(-v * v * 160) * 0.8) * (1 - v ** 4);
  }
  edgeTex = new THREE.DataTexture(d, w, h); edgeTex.magFilter = edgeTex.minFilter = THREE.LinearFilter; edgeTex.needsUpdate = true;
  return edgeTex;
}
const additive = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();

/** The ribbon behind a cutting blade. `space`: the object it lives in (the scene, or the camera for the first-person blade). */
export class BladeTrail {
  constructor(space) {
    this.space = space;
    this.pos = new Float32Array(SLICES * 6); this.uv = new Float32Array(SLICES * 4);
    const idx = [];
    for (let i = 0; i < SLICES - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, additive(ribbonTexture())); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 5;
    space.add(this.mesh);
    this.marks = Array.from({ length: KEEP }, () => ({ p: new THREE.Vector3(), q: new THREE.Quaternion(), t: 0, s: 1 }));
    this.count = 0; this.time = 0; this.life = 0.15; this.tip = 0.78; this.from = null; this.open = false;
  }
  color(hex, hdr) { this.mesh.material.color.set(hex).multiplyScalar(hdr); }

  /** Call every frame after the blade was posed. `cutting`: the blade leaves a mark now. */
  update(dt, blade, cutting) {
    this.time += dt;
    const M = this.marks;
    if (cutting && blade) {
      if (!this.open) { this.count = 0; this.open = true; }
      blade.updateWorldMatrix(true, false);
      _m.copy(this.space.matrixWorld).invert().multiply(blade.matrixWorld).decompose(_p, _q, _s);
      if (this.count === KEEP) { M.push(M.shift()); this.count--; }
      const k = M[this.count++]; k.p.copy(_p); k.q.copy(_q); k.s = _s.x; k.t = this.time; this.tip = -blade.userData.muzzle.z;
    } else this.open = false;
    while (this.count && this.time - M[0].t > this.life) { M.push(M.shift()); this.count--; }
    this.mesh.visible = this.count > 1;
    if (!this.mesh.visible) return;
    // newest first; between two marks the blade turned about its grip, so the ribbon stays an arc however few frames there were
    let n = 0;
    const put = (p, q, s, t) => {
      if (n >= SLICES) return;
      const age = Math.min(1, (this.time - t) / this.life);
      _s.set(0, 0, -(this.from ?? U.trail.from) * s).applyQuaternion(q).add(p).toArray(this.pos, n * 6); _s.set(0, 0, -this.tip * s).applyQuaternion(q).add(p).toArray(this.pos, n * 6 + 3);
      this.uv[n * 4] = this.uv[n * 4 + 2] = age; this.uv[n * 4 + 1] = 0; this.uv[n * 4 + 3] = 1; n++;
    };
    for (let i = this.count - 1; i > 0; i--) {
      const a = M[i], b = M[i - 1], steps = Math.max(1, Math.min(12, Math.ceil(a.q.angleTo(b.q) / U.trail.slice)));
      for (let j = 0; j < steps; j++) { const u = j / steps; put(_p.lerpVectors(a.p, b.p, u), _q.slerpQuaternions(a.q, b.q, u), a.s, a.t + (b.t - a.t) * u); }
    }
    put(M[0].p, M[0].q, M[0].s, M[0].t);
    this.geo.setDrawRange(0, (n - 1) * 6);
    this.geo.attributes.position.needsUpdate = this.geo.attributes.uv.needsUpdate = true;
  }
  dispose() { this.mesh.removeFromParent(); this.geo.dispose(); this.mesh.material.dispose(); }
}

/** The light along a blade that is about to strike: the thing to watch for. Hangs on the weapon. */
export class BladeEdge {
  constructor() {
    this.group = new THREE.Group(); this.mat = additive(edgeTexture()); this.group.visible = false;
    const g = this.geo = new THREE.PlaneGeometry(0.72, U.edge.size).rotateY(Math.PI / 2).translate(0, 0, -0.44);   // along the blade, standing on its flat
    for (const a of [0, Math.PI / 2]) { const m = new THREE.Mesh(g, this.mat); m.rotation.z = a; m.userData.shared = true; m.renderOrder = 4; this.group.add(m); }
  }
  update(blade, strength, hex) {
    if (blade && this.group.parent !== blade) blade.add(this.group);
    this.group.visible = !!blade && strength > 0.01;
    if (this.group.visible) { const maul = blade.userData.holds?.kind === 'maul'; this.group.scale.set(maul ? 3 : 1, maul ? 3 : 1, maul ? 0.45 : 1); this.group.position.z = maul ? blade.userData.muzzle.z + 0.42 : 0; }
    if (this.group.visible) this.mat.color.set(hex).multiplyScalar(strength * 1.7);
  }
  dispose() { this.group.removeFromParent(); this.geo.dispose(); this.mat.dispose(); }
}

/** A plate bent `arc` radians round the soldier, uv 0..1. The bulge faces +Z. */
function wardGeometry({ width, height, arc }) {
  const g = new THREE.PlaneGeometry(1, 1, 24, 14), p = g.attributes.position, r = width / arc;
  for (let i = 0; i < p.count; i++) { const a = p.getX(i) * arc, y = p.getY(i) * height, b = p.getY(i) * 0.55; p.setXYZ(i, Math.sin(a) * r, y, (Math.cos(a) - 1) * r + (Math.cos(b) - 1) * height); }
  g.computeVertexNormals();
  return g;
}

/** The ward: cells of light inside a bright rim. The rim burns down while a fresh guard still staggers; a blow sends a ripple through the cells. */
export class Ward {
  constructor(parent, shape, strength) {
    const u = this.u = { color: uniform(new THREE.Color(U.colors.fresh)), open: uniform(0), level: uniform(1), left: uniform(1), time: uniform(0), hit: uniform(new THREE.Vector3(0, 0, 9)) };
    const q = uv().sub(0.5).mul(2), size = vec2(shape.width, shape.height);
    const taper = float(1).add(max(q.y.negate(), 0).mul(0.28)), x = abs(q.x).mul(taper), y = abs(q.y), r = pow(pow(max(x, 1e-4), 3).add(pow(max(y, 1e-4), 3)), 1 / 3);
    const inside = smoothstep(1.0, 0.965, r), rim = smoothstep(0.88, 0.955, r).mul(inside), glow = smoothstep(0.45, 1.0, r).mul(inside);
    // hexagonal cells, 7 cm (first person: smaller, by the plate's own size)
    const k = vec2(1, 1.7320508), p = q.mul(size).mul(6.2 * 1.15 / shape.width).add(40), a = mod(p, k).sub(k.mul(0.5)), b = mod(p.sub(k.mul(0.5)), k).sub(k.mul(0.5));
    const near = step(dot(a, a), dot(b, b)), gv = mix(b, a, near), id = p.sub(gv), ag = abs(gv), hex = max(dot(ag, vec2(0.5, 0.8660254)), ag.x);
    const line = smoothstep(0.41, 0.49, hex), rnd = fract(sin(dot(id, vec2(12.99, 78.23))).mul(4375.85));
    const shimmer = sin(u.time.mul(3).add(rnd.mul(6.283))).mul(0.5).add(0.5);
    const d = length(q.sub(u.hit.xy).mul(size.div(size.y))), age = u.hit.z, wave = exp(pow(d.sub(age.mul(5)).mul(5), 2).negate()).mul(exp(age.mul(-6))), burst = exp(d.mul(-2.6)).mul(exp(age.mul(-9)));
    const turn = abs(atan(q.x, q.y)).div(Math.PI), lit = mix(float(0.28), float(1), smoothstep(0.03, 0, turn.sub(u.left)));
    const reveal = smoothstep(u.open.mul(1.25), u.open.mul(1.25).sub(0.2), abs(q.y.sub(q.x.mul(0.35))));      // unfolds from the line of the blade
    const cells = line.mul(shimmer.mul(0.35).add(0.35)).mul(glow.mul(0.8).add(0.2)).add(rnd.mul(0.05)).mul(inside);
    const front = smoothstep(0.12, 0, abs(abs(q.y.sub(q.x.mul(0.35))).sub(u.open.mul(1.25)))).mul(float(1).sub(u.open)).mul(inside);
    const body = cells.mul(0.55).add(glow.mul(0.10)).add(rim.mul(lit).mul(0.95)).add(wave.mul(line.mul(0.9).add(0.12)).mul(inside)).add(burst.mul(inside).mul(0.45)).add(front.mul(0.8));
    this.mat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
    const hot = clamp(wave.add(burst).add(rim.mul(lit).mul(0.35)), 0, 1);
    this.mat.colorNode = mix(u.color, vec3(1), hot.mul(0.65)).mul(1.35);
    this.mat.opacityNode = clamp(body.mul(reveal).mul(u.level).mul(strength), 0, 1);
    this.geo = wardGeometry(shape); this.mesh = new THREE.Mesh(this.geo, this.mat); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 6;
    this.held = new THREE.Color(U.colors.held); this.fresh = new THREE.Color(U.colors.fresh);
    parent.add(this.mesh);
  }
  /** A blow met it at (x, y), -1..1 across the plate. */
  strike(x = 0, y = 0.1) { this.u.hit.value.set(x, y, 0); }
  /** `up`: the guard is up; `left`: share 1..0 of the time in which it still staggers. `show` false: out of sight now. */
  update(dt, up, left, show = true) {
    const u = this.u, W = U.ward;
    u.open.value = Math.max(0, Math.min(1, u.open.value + dt / (up ? W.open : -W.close)));
    u.time.value += dt; u.hit.value.z += dt; u.left.value = left;
    const t = 1 - Math.exp(-dt * 14); u.color.value.lerp(left > 0 ? this.fresh : this.held, t); u.level.value += ((left > 0 ? 1 : W.held) - u.level.value) * t;
    this.mesh.visible = show && u.open.value > 0;
  }
  dispose() { this.mesh.removeFromParent(); this.geo.dispose(); this.mat.dispose(); }
}
