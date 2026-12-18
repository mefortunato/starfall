// Building kit shared by every city asset.
//
// Assets are plain functions that draw into a Builder in their own local space:
//
//   function lamp(b) { b.box(steel, 0.2, 4, 0.2, 0, 2, 0); b.glow('#38e1ff', 3, 0, 4.1, 0); }
//   b.at(10, 0, 5, Math.PI / 2, () => lamp(b));   // place it somewhere
//
// Static parts are merged into one mesh per material when the builder is finished, so a
// whole city costs a few dozen draw calls. Moving parts (rotors, holograms, drones) are
// added as separate objects with an animator callback.

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getPropKit } from '../propkit.js';
import { heightScale } from '../propkit-logic.js';
import { PROPKIT } from '../propkit-data.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

/** flat-shaded standard material, the house style of the game */
export function mat(color, opts = {}) {
  return new MeshStandardNodeMaterial({ color, roughness: 0.8, flatShading: true, ...opts });
}
export function glowMat(color, intensity = 1.6, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.4, flatShading: true, ...opts });
}

/** Chamfered box w×h×d centred on x/z with its base on y = 0 (one flat bevel face per edge). */
export function chamferGeometry(w, h, d, c = 0.3) {
  c = Math.max(0.02, Math.min(c, w / 2 - 0.02, h / 2 - 0.02, d / 2 - 0.02));
  const sx = w / 2 - c, sz = d / 2 - c;
  const shape = new THREE.Shape();
  shape.moveTo(-sx, -sz); shape.lineTo(sx, -sz); shape.lineTo(sx, sz); shape.lineTo(-sx, sz); shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: h - 2 * c, bevelEnabled: true, bevelThickness: c, bevelSize: c, bevelOffset: 0, bevelSegments: 1, steps: 1 });
  g.rotateX(-Math.PI / 2); // extrusion axis z -> up, shape y -> -z
  g.translate(0, c, 0);
  return g;
}

export class Builder {
  constructor() {
    this.stack = [new THREE.Matrix4()];
    this.parts = new Map();    // material -> geometries (already in builder space)
    this.glows = new Map();    // "color|size|flicker" -> [x, y, z, ...]
    this.objects = [];
    this.animators = [];
    this.colliders = [];
  }

  get matrix() { return this.stack[this.stack.length - 1]; }

  /** Runs fn with the origin moved to (x, y, z) and turned by ry (then rx, rz). */
  at(x, y, z, ry, fn, rx = 0, rz = 0) {
    _e.set(rx, ry, rz, 'YXZ');
    _m.compose(_v.set(x, y, z), _q.setFromEuler(_e), _s.set(1, 1, 1));
    this.stack.push(this.matrix.clone().multiply(_m));
    try { fn(); } finally { this.stack.pop(); }
  }

  /** Adds any geometry (consumed: don't reuse it) with a local transform. */
  geo(geometry, material, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    _e.set(rx, ry, rz, 'YXZ');
    _m.compose(_v.set(x, y, z), _q.setFromEuler(_e), _s.set(sx, sy, sz));
    const g = (geometry.index ? geometry.toNonIndexed() : geometry);
    g.applyMatrix4(_m.premultiply(this.matrix));
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'trimEdge') g.deleteAttribute(name);
    }
    // trimEdge (face size in metres, box faces only) feeds the edge highlight of structure-trim.js; 0 = no edge.
    if (!g.attributes.trimEdge) g.setAttribute('trimEdge', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material).push(g);
    if (geometry !== g) geometry.dispose();
  }

  /** Box of size w×h×d centred on (x, y, z). */
  box(material, w, h, d, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
    const g = UNIT_BOX.clone().toNonIndexed();
    const nrm = g.attributes.normal, te = new Float32Array(nrm.count * 2);
    for (let i = 0; i < nrm.count; i++) {
      const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i));
      const fw = ax > 0.5 ? d : w, fh = ay > 0.5 ? d : h; // face size in metres: x faces d×h, y faces w×d, z faces w×h
      te[i * 2] = fw; te[i * 2 + 1] = fh;
    }
    g.setAttribute('trimEdge', new THREE.BufferAttribute(te, 2));
    this.geo(g, material, x, y, z, ry, rx, rz, w, h, d);
  }

  /**
   * Q.10: one Essentials Kit model (`name`) standing on y at (x, y, z), `height` metres tall, turned by ry, merged into the
   * city like any other part (one draw call per material of the whole city). `solid` adds a collision box of the model's
   * footprint (for new dressing; replacements of old props keep the solids they already declared). Returns false when
   * the kit is not loaded or lacks the model, so the caller draws its procedural prop instead.
   */
  kitProp(name, height, x = 0, y = 0, z = 0, ry = 0, { solid = false } = {}) {
    const kit = getPropKit();
    if (!kit?.has(name)) return false;
    const dims = kit.dims(name), s = heightScale(dims, height);
    for (const part of kit.models.get(name).parts) this.geo(part.geometry.clone(), part.material, x, y, z, ry, 0, 0, s, s, s);
    if (solid) this.solid(dims.x * s, dims.y * s, dims.z * s, x, y, z, ry);
    return true;
  }

  /** Q.10: a hand-placed dressing cluster (PROPKIT.cityDressing.clusters) in the current frame, with solids; nothing without the kit. */
  kitCluster(key) {
    for (const e of PROPKIT.cityDressing.clusters[key] ?? []) this.kitProp(e.name, e.size, e.x, 0, e.z, e.ry, { solid: true });
  }

  /** Box with 45° chamfered edges (all twelve) standing on y: the Aurex silhouette. c is the chamfer size. */
  chamfer(material, w, h, d, x = 0, y = 0, z = 0, c = 0.3, ry = 0) {
    this.geo(chamferGeometry(w, h, d, c), material, x, y, z, ry);
  }

  /** Box standing on y (its base at y). Most buildings are easiest to place this way. */
  block(material, w, h, d, x = 0, y = 0, z = 0, ry = 0) {
    this.box(material, w, h, d, x, y + h / 2, z, ry);
  }

  /** Cylinder/prism standing on y. seg 6 = hex, 4 = diamond, etc. */
  cyl(material, rTop, rBot, h, seg, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1);
    g.translate(0, h / 2, 0);
    this.geo(g, material, x, y, z, ry, rx, rz);
  }

  /** Beam from point a to point b with a square cross-section of size t. */
  beam(material, a, b, t) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    const g = new THREE.BoxGeometry(t, len, t);
    // Point the box's +Y axis from a to b.
    _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
    _m.compose(_v.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), _q, _s.set(1, 1, 1));
    g.applyMatrix4(_m);
    this.geo(g, material);
  }

  // ---- Solids: invisible collision shapes, declared next to the visuals they stand for.
  // They follow the builder's position and turn (yaw); tilts about X/Z are ignored, so
  // tilted structures declare their solids outside the tilted frame.

  /** True inside a frame tipped more than ~10° from upright: solids there are skipped. */
  tilted() { return this.matrix.elements[5] < 0.985; }

  /** Solid box w×h×d standing on y (like block). gx/gz slope its top along local x/z. */
  solid(w, h, d, x = 0, y = 0, z = 0, ry = 0, gx = 0, gz = 0) {
    const e = this.matrix.elements;
    if (this.tilted()) return;
    _v.set(x, y, z).applyMatrix4(this.matrix);
    const yaw = Math.atan2(-e[2], e[0]) + ry;
    this.colliders.push({ kind: 'box', x: _v.x, z: _v.z, yaw, hx: w / 2, hz: d / 2, y0: _v.y, top: _v.y + h, gx, gz });
  }

  /** Walkable ramp w wide along local z (length d): top at yA at -d/2 and yB at +d/2. */
  ramp(w, d, yA, yB, x = 0, y = 0, z = 0, ry = 0) {
    this.solid(w, (yA + yB) / 2, d, x, y, z, ry, 0, (yB - yA) / d);
  }

  /** Solid upright cylinder of radius r and height h standing on y. */
  solidCyl(r, h, x = 0, y = 0, z = 0) {
    if (this.tilted()) return;
    _v.set(x, y, z).applyMatrix4(this.matrix);
    this.colliders.push({ kind: 'cyl', x: _v.x, z: _v.z, r, y0: _v.y, top: _v.y + h });
  }

  /** Soft additive light blob: windows, lamps, fires. Cheap: all glows share a few draw calls. */
  glow(color, size, x, y, z, flicker = false) {
    const key = `${color}|${size}|${flicker ? 1 : 0}`;
    if (!this.glows.has(key)) this.glows.set(key, []);
    _v.set(x, y, z).applyMatrix4(this.matrix);
    this.glows.get(key).push(_v.x, _v.y, _v.z);
  }

  /** Adds a separate (usually animated) object, placed at the current origin. */
  object(obj) {
    obj.applyMatrix4(this.matrix);
    this.objects.push(obj);
    return obj;
  }

  /** fn(dt, time) is called every frame while the asset is visible. */
  animate(fn) { this.animators.push(fn); }

  /** Merges everything into a group. Returns { group, update(dt, time), dispose() }. */
  build() {
    const group = new THREE.Group();
    for (const [material, geos] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), material);
      for (const g of geos) g.dispose();
      const solid = !material.transparent;
      mesh.castShadow = solid;
      mesh.receiveShadow = solid;
      group.add(mesh);
    }
    const flickering = [];
    for (const [key, pts] of this.glows) {
      const [color, size, flicker] = key.split('|');
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
      const m = new THREE.PointsMaterial({
        color, size: Number(size), map: glowTexture(), transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, sizeAttenuation: true,
      });
      const points = new THREE.Points(g, m);
      points.frustumCulled = false;
      group.add(points);
      if (flicker === '1') flickering.push(m);
    }
    for (const o of this.objects) group.add(o);
    const animators = this.animators;
    if (flickering.length) {
      animators.push((dt, t) => {
        flickering.forEach((m, i) => {
          m.opacity = 0.75 + 0.25 * Math.sin(t * 17 + i * 3) * Math.sin(t * 7.3 + i);
        });
      });
    }
    return {
      group,
      colliders: this.colliders,
      update(dt, t) { for (const fn of animators) fn(dt, t); },
      dispose() {
        group.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
        });
      },
    };
  }
}

let _glowTex = null;
function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.2, 'rgba(255,255,255,0.75)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  _glowTex = new THREE.CanvasTexture(c);
  _glowTex.colorSpace = THREE.SRGBColorSpace;
  return _glowTex;
}

/** Canvas texture helper: draw(ctx, w, h) paints it. */
export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Points along a sagging cable from a to b (for string lights and wires). */
export function catenary(a, b, sag, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * sag,
      a[2] + (b[2] - a[2]) * t,
    ]);
  }
  return pts;
}
