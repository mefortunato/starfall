// Props kit loader (Q.10): reads client/public/models/props-kit.glb (Quaternius Sci-Fi Essentials Kit, CC0, shrunk by
// tools/props/build-essentials-kit.mjs) once and hands the outposts, cities, loot crates and effects ready-to-use geometry:
// one baked geometry per material of a model, base on y = 0 and centred on x / z, in metres. Nothing here knows about
// placement. If the file is missing or broken the promise resolves to null and every caller keeps its procedural prop;
// `?procprops` in the URL skips the kit (the "before" look). Same pattern as vegetation.js.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { PROPKIT as K } from './propkit-data.js';
import { procPropsRequested } from './propkit-logic.js';

let kit = null;
let started = null;
const listeners = [];

/** The loaded kit, or null while loading / when it failed / in Node / with ?procprops. */
export function getPropKit() { return kit; }

/** Calls `fn(kit)` now if the kit is loaded, else when it arrives (never if it fails). Returns an unsubscribe function. */
export function onPropKit(fn) {
  if (kit) { fn(kit); return () => {}; }
  listeners.push(fn);
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
}

/** Starts loading (once). Resolves to the kit, or null on failure. Browser only. */
export function startPropKit(url = K.url) {
  if (started) return started;
  if (procPropsRequested(globalThis.location?.search)) return (started = Promise.resolve(null));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  started = loader.loadAsync(url).then((gltf) => {
    kit = new PropKit(gltf.scene);
    for (const fn of listeners.splice(0)) fn(kit);
    return kit;
  }).catch((err) => {
    console.warn('Props kit unavailable, keeping the built-in props.', err);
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

export class PropKit {
  constructor(scene) {
    this.models = new Map();      // name -> { parts: [{ geometry, material }], dims: {x, y, z} }
    this.materials = new Map();   // source material -> shared kit material
    this.tints = new Map();       // kit material -> Map(colour|strength -> tinted clone)
    scene.updateMatrixWorld(true);
    // One top-level node per model (named after it); deeper nodes (the chest's lid, ...) belong to their model.
    for (const node of scene.children) {
      const name = node.name;
      if (!name.startsWith('Prop_')) continue;
      const meshes = [];
      node.traverse((o) => { if (o.isMesh) meshes.push(o); });
      if (!meshes.length) continue;
      const parts = meshes.map((m) => ({ geometry: bake(m), material: this.material(m.material) }));
      // Stand on y = 0 and centre on x / z of the whole model.
      const box = new THREE.Box3();
      for (const p of parts) { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox); }
      const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
      for (const p of parts) { p.geometry.translate(-cx, -box.min.y, -cz); p.geometry.computeBoundingSphere(); }
      const size = box.getSize(new THREE.Vector3());
      this.models.set(name, { parts, dims: { x: size.x, y: size.y, z: size.z } });
    }
  }

  has(name) { return this.models.has(name); }

  /** { x, y, z } extent in metres of a model at scale 1 (or null). */
  dims(name) { return this.models.get(name)?.dims ?? null; }

  /** Shared material of a source material (kit metal and roughness tamed: there is no environment map to reflect). */
  material(src) {
    let m = this.materials.get(src);
    if (!m) {
      m = src.clone();
      m.metalness = Math.min(m.metalness, K.metalCap);
      m.roughness = Math.max(m.roughness, K.roughnessMin);
      if (/Trim/i.test(src.name)) m.color.multiplyScalar(K.trimGain);
      this.materials.set(src, m);
    }
    return m;
  }

  /** The kit material with a self-lit tint (cached per colour and strength), for pickups that must read at a glance. */
  tinted(material, color, intensity) {
    const key = `${color}|${intensity}`;
    let map = this.tints.get(material);
    if (!map) this.tints.set(material, (map = new Map()));
    let m = map.get(key);
    if (!m) {
      m = material.clone();
      m.emissive = new THREE.Color(color);
      m.emissiveMap = material.map;   // the glow follows the texture, so the detail stays
      m.emissiveIntensity = intensity;
      map.set(key, m);
    }
    return m;
  }

  /** The kit material as decades in the sun leave it (cached): colours washed out by `wash` (0..1), then multiplied by `tint`. */
  faded(material, { wash, tint }) {
    const key = `faded|${wash}|${tint}`;
    let map = this.tints.get(material);
    if (!map) this.tints.set(material, (map = new Map()));
    let m = map.get(key);
    if (!m) {
      m = material.clone();
      const grey = m.color.r * 0.3 + m.color.g * 0.59 + m.color.b * 0.11, img = m.map?.image;
      m.color.lerp(new THREE.Color(grey, grey, grey), wash).multiply(new THREE.Color(...tint));
      if (img?.width) {
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        ctx.globalCompositeOperation = 'saturation';   // the picture keeps its light and dark and loses its colour
        ctx.globalAlpha = wash; ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, c.width, c.height);
        const t = new THREE.CanvasTexture(c);
        for (const k of ['wrapS', 'wrapT', 'flipY', 'colorSpace', 'anisotropy', 'channel']) t[k] = m.map[k];
        m.map = t; m.userData.ownMap = t;
      }
      map.set(key, m);
    }
    return m;
  }

  /**
   * One Mesh (a Group of Meshes when the model has several materials) sharing the kit geometry, scaled by `s`.
   * `glow` ({ color, intensity }) lights the materials from within in that colour.
   */
  mesh(name, s = 1, shadows = true, glow = null) {
    const model = this.models.get(name);
    if (!model) return null;
    const g = new THREE.Group();
    g.name = name;
    for (const p of model.parts) {
      const m = new THREE.Mesh(p.geometry, glow ? this.tinted(p.material, glow.color, glow.intensity) : p.material);
      m.castShadow = shadows; m.receiveShadow = true;
      m.userData.shared = true;   // geometry and material belong to the kit: whoever removes the mesh must not dispose them
      g.add(m);
    }
    g.scale.setScalar(s);
    return g;
  }

  /**
   * Static meshes for a list of placements `{ name, x, y, z, ry, rz?, s }`: every part is baked into world space and merged
   * per material, so a whole outpost's props cost one draw call per material (not one per model); `fade` ({ wash, tint }) weathers them. The meshes own their
   * (merged) geometry: the caller disposes it. Materials stay shared with the kit.
   */
  merged(list, { shadows = true, fade = null } = {}) {
    const by = new Map();   // material -> geometries
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    for (const it of list) {
      const model = this.models.get(it.name);
      if (!model) continue;
      q.setFromEuler(e.set(it.rx ?? 0, it.ry ?? 0, it.rz ?? 0, 'YXZ'));
      m.compose(p.set(it.x, it.y, it.z), q, sc.setScalar(it.s ?? 1));
      for (const part of model.parts) {
        if (!by.has(part.material)) by.set(part.material, []);
        by.get(part.material).push(part.geometry.clone().applyMatrix4(m));
      }
    }
    const out = [];
    for (const [material, geos] of by) {
      const geometry = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (geos.length > 1) for (const g of geos) g.dispose();
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, fade ? this.faded(material, fade) : material);
      mesh.name = 'kit:props';
      mesh.castShadow = shadows; mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      out.push(mesh);
    }
    return out;
  }

  dispose() {
    for (const v of this.models.values()) for (const p of v.parts) p.geometry.dispose();
    for (const m of this.materials.values()) m.dispose();
    for (const t of this.tints.values()) for (const m of t.values()) { m.userData.ownMap?.dispose(); m.dispose(); }
    this.models.clear(); this.materials.clear(); this.tints.clear();
  }
}
