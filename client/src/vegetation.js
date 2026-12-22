// Vegetation kit loader (Q.6): reads client/public/models/nature-kit.glb (Quaternius Ultimate Stylized Nature Pack plus a few MegaKit models, CC0, shrunk
// by tools/vegetation/build-nature-kit.mjs) once and hands trees.js, flora.js and world.js ready-to-instance geometry:
// one merged geometry per model and LOD (a group per material), floats, scaled by the data entry, base on y = 0.
// Nothing here knows about placement. If the file is missing or broken the promise resolves to null and the callers keep
// their procedural meshes. `?procveg` in the URL skips the kit (the "before" look, for comparisons).

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { uniform, positionLocal, positionGeometry, positionWorld, max, sin, cos, vec3, texture, uv, mix, dot, normalize, cameraPosition, pow, smoothstep } from 'three/tsl';
import { SUN_DIR } from './atmosphere.js';
import { LOOK } from './look-data.js';
import { scanRock } from './surface-detail.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VEGETATION as V, kitModels, kitKind } from './vegetation-data.js';

let kit = null;
let started = null;
const listeners = [];

/** The loaded kit, or null while loading / when it failed / in Node. */
export function getNatureKit() { return kit; }

/** Calls `fn(kit)` now if the kit is loaded, else when it arrives (never if it fails). Returns nothing. */
export function onNatureKit(fn) {
  if (kit) fn(kit);
  else listeners.push(fn);
}

/** Starts loading (once). Resolves to the kit, or null on failure. Browser only. */
export function startNatureKit(url = V.url) {
  if (started) return started;
  if (globalThis.location?.search?.includes('procveg')) return (started = Promise.resolve(null));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  started = loader.loadAsync(url).then((gltf) => {
    kit = new NatureKit(gltf.scene);
    for (const fn of listeners.splice(0)) fn(kit);
    return kit;
  }).catch((err) => {
    console.warn('Vegetation kit unavailable, keeping the built-in trees and flora.', err);
    return null;
  });
  return started;
}

/** Float copy of a (possibly quantised) geometry with only position, normal and uv, in world space of its mesh. */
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

/** The pack's hedges are leaf-covered cubes: pull their corners in so they read as round shrubs (max-norm to 2-norm). */
function roundBush(g) {
  g.computeBoundingBox();
  const b = g.boundingBox, p = g.attributes.position, n = g.attributes.normal;
  const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, hx = (b.max.x - b.min.x) / 2 || 1, hz = (b.max.z - b.min.z) / 2 || 1, hy = b.max.y || 1;
  for (let i = 0; i < p.count; i++) {
    const x = (p.getX(i) - cx) / hx, y = (p.getY(i) / hy) * 1.25 - 0.25, z = (p.getZ(i) - cz) / hz;
    const l2 = Math.hypot(x, y, z) || 1, k = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) / l2;
    p.setXYZ(i, cx + x * k * hx, Math.max(0, ((y * k + 0.25) / 1.25) * hy), cz + z * k * hz);
    n.setXYZ(i, x / l2, Math.max(0.15, y / l2), z / l2);   // lit as one soft volume
  }
  g.boundingBox = null;
}

/**
 * Wind sway for instanced vegetation: vertices lean with height squared, phased by the instance's position (the same
 * motion as the procedural meshes). `uTime` is shared by every material this kit makes; the owner sets it per frame.
 */
function windify(mat, uTime, { amount, speed }) {
  const nMat = mat.isNodeMaterial ? mat : new MeshStandardNodeMaterial().copy(mat);
  // Height comes from the raw geometry: under NodeMaterial, positionLocal is already instance-transformed here, so
  // its y is the terrain height and the sway would scale with where the instance sits (and jump as the camera moves).
  const yPos = max(positionGeometry.y, 0.0);
  const ph = uTime.mul(speed).add(positionWorld.x.mul(0.13)).add(positionWorld.z.mul(0.17));
  const k = yPos.mul(yPos).mul(amount * 0.12);
  nMat.positionNode = positionLocal.add(vec3(sin(ph).mul(k), 0.0, cos(ph.mul(0.83)).mul(k).mul(0.7)));
  return nMat;
}

/** Leaves, grass and flowers: the pack's flat bright greens graded to natural ones, darker inside the crown, and lit through from behind. */
function foliage(mat, map, L) {
  const tex = texture(map, uv());
  const lum = dot(tex.rgb, vec3(0.2126, 0.7152, 0.0722));
  const vary = sin(positionWorld.x.mul(0.31).add(positionWorld.z.mul(0.23))).mul(0.5).add(0.5);
  const c = mix(vec3(lum), tex.rgb, L.saturation).mul(mix(vec3(...L.cool), vec3(...L.warm), vary)).mul(L.gain ?? 1)
    .mul(mix(L.inner, 1.0, smoothstep(0.0, 0.9, positionGeometry.y)));
  mat.colorNode = c;
  mat.opacityNode = tex.a;
  mat.roughness = 0.7;
  const view = normalize(positionWorld.sub(cameraPosition));
  const sun = new THREE.Color(LOOK.sun.color);
  mat.emissiveNode = c.mul(vec3(sun.r, sun.g, sun.b)).mul(pow(max(dot(view, vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z)), 0.0), 3.0).mul(L.glow));
}

export class NatureKit {
  constructor(scene) {
    this.uTime = uniform(0);
    this.sources = new Map();   // model name -> { lods: [Mesh[]] }
    this.cache = new Map();     // `${name}|${scale}` -> variant
    this.materials = new Map(); // source material -> shared instanced material
    const nodes = new Map();
    scene.traverse((o) => { if (o.name) nodes.set(o.name, o); });
    for (const name of kitModels()) {
      const lods = [];
      for (const key of [name, `${name}_lod1`, `${name}_lod2`]) {
        const node = nodes.get(key);
        if (!node) continue;
        const meshes = [];
        node.traverse((o) => { if (o.isMesh) meshes.push(o); });
        // A node without meshes (the empty LOD1 of a single-LOD model) is skipped.
        if (meshes.length) lods.push(meshes);
      }
      if (lods.length) this.sources.set(name, { lods });
    }
  }

  has(name) { return this.sources.has(name); }

  /** Sets the shared wind clock (seconds). */
  setTime(t) { this.uTime.value = t; }

  material(src, wind) {
    const key = `${src.uuid}|${wind}`;
    let m = this.materials.get(key);
    if (!m) {
      m = new MeshStandardNodeMaterial({
        map: src.map ?? null, color: 0xffffff, roughness: 1, metalness: 0,
        alphaTest: src.alphaTest > 0 ? V.alphaCut : 0,
        side: src.side === THREE.DoubleSide ? THREE.DoubleSide : THREE.FrontSide,
      });
      if (/Leaf|Leaves/i.test(src.name)) m.color.multiplyScalar(V.leafGain);
      if (V.gain[src.name]) m.color.multiplyScalar(V.gain[src.name]);
      if (/^(Rock|PathRocks)/.test(src.name)) scanRock(m, V.rock);
      else if (src.map && !/Bark/i.test(src.name)) foliage(m, src.map, /Flower/i.test(src.name) ? V.leaf.flower : V.leaf);
      if (wind && V.wind[wind]) windify(m, this.uTime, V.wind[wind]);
      this.materials.set(key, m);
    }
    return m;
  }

  /**
   * One model as instancing parts: `{ lods: [{ geometry, materials }] }` (a group per material, geometry scaled by
   * `scale`). `wind` is 'tree', 'cover' or null (rocks stand still). Cached per name, scale and wind.
   */
  variant(name, scale = 1, wind = null) {
    const key = `${name}|${scale}|${wind}`;
    let v = this.cache.get(key);
    if (v) return v;
    const src = this.sources.get(name);
    if (!src) return null;
    v = { name, lods: src.lods.map((meshes) => {
      const parts = meshes.map((m) => { const g = bake(m); if (kitKind(name) === 'bush') roundBush(g); return g; }), mats = meshes.map((m) => this.material(m.material, wind));
      // Merge parts that share a material so each material is one group (one draw call).
      const order = [...new Set(mats)];
      const grouped = order.map((mat) => {
        const list = parts.filter((_, i) => mats[i] === mat);
        return list.length === 1 ? list[0] : mergeGeometries(list, false);
      });
      const geometry = mergeGeometries(grouped, true);
      geometry.scale(scale, scale, scale);
      geometry.computeBoundingSphere();
      return { geometry, materials: order.length === 1 ? order[0] : order };
    }) };
    this.cache.set(key, v);
    return v;
  }

  dispose() {
    for (const v of this.cache.values()) for (const l of v.lods) l.geometry.dispose();
    for (const m of this.materials.values()) m.dispose();
    this.cache.clear();
    this.materials.clear();
  }
}
