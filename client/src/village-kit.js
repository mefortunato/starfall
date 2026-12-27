// Village kit loader (Q.11): reads client/public/models/village-kit.glb (Quaternius Medieval Village MegaKit, CC0, shrunk by
// tools/village/build-village-kit.mjs) once and merges an outpost's placements into one mesh per material, retinted per
// placement with vertex colours (weathered frontier palette, village-kit-data.js). Models keep their own frame (walls stand on
// y = 0 with their middle near z = -0.1; the logic accounts for that). If the file is missing or broken the promise
// resolves to null and the outposts keep their procedural look; `?procvillage` skips the kit. Same pattern as propkit.js.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { VILLAGE, VILLAGE_LOOK } from './village-kit-data.js';
import { RUIN } from './outpost-ruin-data.js';
import { hash3 } from './props.js';
import { procVillageRequested } from './village-kit-logic.js';

let kit = null;
let started = null;
const listeners = [];

/** The loaded kit, or null while loading / when it failed / in Node / with ?procvillage. */
export function getVillageKit() { return kit; }

/** Calls `fn(kit)` now if the kit is loaded, else when it arrives (never if it fails). Returns an unsubscribe function. */
export function onVillageKit(fn) {
  if (kit) { fn(kit); return () => {}; }
  listeners.push(fn);
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
}

/** Starts loading (once). Resolves to the kit, or null on failure. Browser only. */
export function startVillageKit(url = VILLAGE.url) {
  if (started) return started;
  if (procVillageRequested(globalThis.location?.search)) return (started = Promise.resolve(null));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  started = loader.loadAsync(url).then((gltf) => {
    kit = new VillageKit(gltf.scene);
    for (const fn of listeners.splice(0)) fn(kit);
    return kit;
  }).catch((err) => {
    console.warn('Village kit unavailable, keeping the procedural outposts.', err);
    return null;
  });
  return started;
}

/** Float copy of a (possibly quantised) geometry with position, normal, uv, in the world space of its mesh. */
function bake(mesh) {
  mesh.updateWorldMatrix(true, false);
  const src = mesh.geometry, n = src.attributes.position.count;
  const g = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
    const a = src.attributes[name];
    if (!a) continue;
    const f = new Float32Array(n * size);
    for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) f[i * size + k] = k === 0 ? a.getX(i) : k === 1 ? a.getY(i) : a.getZ(i);
    g.setAttribute(name, new THREE.BufferAttribute(f, size));
  }
  if (src.index) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(src.index.array), 1));
  g.applyMatrix4(mesh.matrixWorld);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

const A = RUIN.aging, MOSS = new THREE.Color(A.mossColor), aged = new THREE.Color();

/** Fills `out` with the tint `c` weathered per vertex: a damp foot, uneven bleaching, moss on roofs and other faces turned up. */
function age(g, c, ground, roof, out) {
  const p = g.attributes.position, nn = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), up = Math.max(0, nn.getY(i));
    const blot = 0.5 + 0.5 * Math.sin(x * 1.3 + Math.sin(z * 0.9) * 2) * Math.sin(z * 1.1 + Math.sin(x * 0.7) * 2);
    aged.copy(c).multiplyScalar(1 - A.spread / 2 + hash3(x, y, z, 5) * A.spread);
    aged.multiplyScalar(1 - A.foot * Math.max(0, 1 - (y - ground) / A.footHeight));
    if (roof || up > 0.5) aged.lerp(MOSS, A.moss * blot * (roof ? 0.4 + up * 0.6 : 0.5));
    out[i * 3] = aged.r; out[i * 3 + 1] = aged.g; out[i * 3 + 2] = aged.b;
  }
}

/** Copy of a roof's tiles (or the boards under them) without the triangles its wear took (village-kit-logic.js roofWear), edges ragged by a hash. */
function worn(src, it, tiles) {
  const g = src.clone(), p = g.attributes.position, idx = g.index ? g.index.array : Uint32Array.from({ length: p.count }, (_, i) => i), keep = [];
  const { holes, cut } = it.wear, rag = RUIN.roof.ragged, reach = tiles ? 0 : RUIN.roof.boards;
  for (let i = 0; i < idx.length; i += 3) {
    const x = (p.getX(idx[i]) + p.getX(idx[i + 1]) + p.getX(idx[i + 2])) / 3 * it.sx, z = (p.getZ(idx[i]) + p.getZ(idx[i + 1]) + p.getZ(idx[i + 2])) / 3 * it.sz;
    const r = (hash3(Math.round(x * 3), 0, Math.round(z * 3), 3) - 0.5) * rag;
    if (cut && (z - cut.z) * cut.side > reach + r) continue;
    if (holes.some((h) => Math.hypot(x - h.x, z - h.z) < h.r + r * 0.7)) continue;
    keep.push(idx[i], idx[i + 1], idx[i + 2]);
  }
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from(keep), 1));
  return g;
}

export class VillageKit {
  constructor(scene) {
    this.models = new Map();      // name -> { parts: [{ geometry, material, palette }], dims: {x, y, z} }
    this.materials = new Map();   // source material -> shared kit material (vertex colours on)
    this.colours = new Map();     // palette key -> THREE.Color[]
    for (const [key, list] of Object.entries(VILLAGE.tint)) this.colours.set(key, (Array.isArray(list) ? list : [list]).map((c) => new THREE.Color(c)));
    scene.updateMatrixWorld(true);
    for (const node of scene.children) {
      const meshes = [];
      node.traverse((o) => { if (o.isMesh) meshes.push(o); });
      if (!meshes.length) continue;
      const parts = meshes.map((m) => ({ geometry: bake(m), material: this.material(m.material), palette: VILLAGE_LOOK.materialTint[m.material.name] || 'stone' }));
      const box = new THREE.Box3();
      for (const p of parts) { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox); }
      const size = box.getSize(new THREE.Vector3());
      this.models.set(node.name, { parts, dims: { x: size.x, y: size.y, z: size.z } });
    }
  }

  has(name) { return this.models.has(name); }

  /** { x, y, z } extent in metres of a model at scale 1 (or null). */
  dims(name) { return this.models.get(name)?.dims ?? null; }

  material(src) {
    let m = this.materials.get(src);
    if (!m) {
      m = src.clone();
      m.metalness = Math.min(m.metalness, VILLAGE.metalCap);
      m.roughness = Math.max(m.roughness, VILLAGE.roughnessMin);
      m.vertexColors = true;
      m.color.set(0xffffff);
      this.materials.set(src, m);
    }
    return m;
  }

  /**
   * Static meshes for a list of placements `{ name, x, y, z, ry, sx, sy, sz, tone, shade }` (world x / z, y above `ground`): every
   * part is baked into world space, tinted with its palette colour (tone picks the entry, shade scales it) as vertex colours
   * and merged per material, so a whole outpost costs one draw call per material. The meshes own their geometry (the caller
   * disposes it); materials stay shared with the kit.
   */
  merged(list, ground, { shadows = true } = {}) {
    const by = new Map();
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
    for (const it of list) {
      const model = this.models.get(it.name);
      if (!model) continue;
      q.setFromEuler(e.set(0, it.ry ?? 0, 0, 'YXZ'));
      m.compose(p.set(it.x, ground + (it.y ?? 0), it.z), q, sc.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1));
      for (const part of model.parts) {
        const pal = this.colours.get(part.palette);
        const base = pal[Math.min(pal.length - 1, Math.floor((it.tone ?? 0) * pal.length))];
        const g = (it.wear && (part.palette === 'tiles' || it.wear.cut) ? worn(part.geometry, it, part.palette === 'tiles') : part.geometry.clone()).applyMatrix4(m);
        c.copy(base).multiplyScalar((it.shade ?? 1) * (VILLAGE.gain[part.palette] ?? 1));
        const n = g.attributes.position.count, col = new Float32Array(n * 3);
        age(g, c, ground, part.palette === 'tiles', col);
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        if (!by.has(part.material)) by.set(part.material, []);
        by.get(part.material).push(g);
      }
    }
    const out = [];
    for (const [material, geos] of by) {
      const geometry = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (geos.length > 1) for (const g of geos) g.dispose();
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'kit:village';
      mesh.castShadow = shadows; mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      out.push(mesh);
    }
    return out;
  }

  dispose() {
    for (const v of this.models.values()) for (const p of v.parts) p.geometry.dispose();
    for (const m of this.materials.values()) m.dispose();
    this.models.clear(); this.materials.clear();
  }
}
