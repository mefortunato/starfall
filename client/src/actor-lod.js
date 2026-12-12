// Batching helpers for crowds (V.2a): bake a multi-part model into one vertex-coloured geometry,
// draw any number of copies of it with a single InstancedMesh, and merge a model's static parts
// by role. A Vey that is far from the camera costs one slot in a shared batch instead of ~25 draw calls.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _c = new THREE.Color();

/**
 * Merge every mesh under `root` (at its current pose, in root space) into one geometry whose
 * vertex colours carry each part's material colour (plus a share of its emissive light). Parts
 * for which `skip(mesh)` is true are left out. Positions and normals only.
 */
export function bakeVertexColored(root, { skip = null, emissiveShare = 0.5 } = {}) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const parts = [];
  root.traverse((o) => {
    if (!o.isMesh || (skip && skip(o))) return;
    let g = o.geometry.clone();
    if (g.index) g = g.toNonIndexed();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    _c.copy(m.color);
    if (m.emissive && m.emissiveIntensity > 0) {
      _c.r += m.emissive.r * m.emissiveIntensity * emissiveShare;
      _c.g += m.emissive.g * m.emissiveIntensity * emissiveShare;
      _c.b += m.emissive.b * m.emissiveIntensity * emissiveShare;
    }
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  });
  const merged = parts.length ? mergeGeometries(parts, false) : new THREE.BufferGeometry();
  for (const g of parts) g.dispose();
  return merged;
}

/**
 * Merge the meshes under `parent` into one mesh per `key(mesh)` (they must share one material per
 * key). Used for static kit pieces: the merged meshes keep the first part's userData and take
 * castShadow if any part had it. Parts are removed and disposed. Returns the merged meshes.
 */
export function mergeByKey(parent, key, material) {
  parent.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const groups = new Map();
  parent.traverse((o) => {
    if (!o.isMesh) return;
    const k = key(o);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(o);
  });
  const out = [];
  for (const [k, meshes] of groups) {
    const geos = meshes.map((m) => {
      let g = m.geometry.clone();
      if (g.index) g = g.toNonIndexed();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      return g;
    });
    const merged = new THREE.Mesh(mergeGeometries(geos, false), material ? material(k, meshes[0]) : meshes[0].material);
    merged.castShadow = meshes.some((m) => m.castShadow);
    merged.userData = { ...meshes[0].userData };
    for (const g of geos) g.dispose();
    for (const m of meshes) m.removeFromParent();
    parent.add(merged);
    out.push(merged);
  }
  return out;
}

/** One InstancedMesh drawing up to `cap` copies of a geometry; refill it every frame with begin()/add()/end(). */
export class InstanceBatch {
  constructor(scene, geometry, material, cap = 256) {
    this.mesh = new THREE.InstancedMesh(geometry, material, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; // spread over the whole map; it is one draw call anyway
    this.mesh.count = 0;
    this.cap = cap;
    this.n = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    scene.add(this.mesh);
  }

  begin() { this.n = 0; }

  add(x, y, z, yaw = 0, sx = 1, sy = sx, sz = sx) {
    if (this.n >= this.cap) return false;
    this._q.setFromAxisAngle(this._up, yaw);
    this._m.compose(this._p.set(x, y, z), this._q, this._s.set(sx, sy, sz));
    this.mesh.setMatrixAt(this.n++, this._m);
    return true;
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() { this.mesh.removeFromParent(); this.mesh.dispose(); }
}
