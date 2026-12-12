// Gun kit loader (Q.8): reads client/public/models/gun-kit.glb (Quaternius Sci-Fi Modular Gun Pack, CC0, built by
// tools/guns/build-gun-kit.mjs) once and builds held guns from it: one baked geometry per material of each model, in the pack's
// model space (barrel +X, up +Y). If the file is missing or broken the promise resolves to null and viewmodel.js keeps its
// procedural guns; `?procgun` in the URL skips the kit (the "before" look). Same pattern as propkit.js.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GUN_KIT, GUN_PALETTE } from './weapon-models-data.js';
import { gunSpec, procGunRequested } from './weapon-models-logic.js';
import { TEAMS } from '../../shared/game/data.js';

let kit = null;
let started = null;
const listeners = [];

/** The loaded kit, or null while loading / when it failed / in Node / with ?procgun. */
export function getGunKit() { return kit; }

/** Calls `fn(kit)` now if the kit is loaded, else when it arrives (never if it fails). Returns an unsubscribe function. */
export function onGunKit(fn) {
  if (kit) { fn(kit); return () => {}; }
  listeners.push(fn);
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
}

/** Starts loading (once). Resolves to the kit, or null on failure. Browser only. */
export function startGunKit(url = GUN_KIT.url) {
  if (started) return started;
  if (procGunRequested(globalThis.location?.search)) return (started = Promise.resolve(null));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  started = loader.loadAsync(url).then((gltf) => {
    kit = new GunKit(gltf.scene);
    for (const fn of listeners.splice(0)) fn(kit);
    return kit;
  }).catch((err) => {
    console.warn('Gun kit unavailable, keeping the built-in guns.', err);
    return null;
  });
  return started;
}

/** Float copy of a (possibly quantised) geometry in the world space of its mesh. */
export function bake(mesh) {
  mesh.updateWorldMatrix(true, false);
  const src = mesh.geometry, n = src.attributes.position.count;
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const a = src.attributes[name];
    if (!a) continue;
    const f = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
    g.setAttribute(name, new THREE.BufferAttribute(f, 3));
  }
  if (src.index) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(src.index.array), 1));
  g.applyMatrix4(mesh.matrixWorld);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

export class GunKit {
  constructor(scene) {
    this.models = new Map();     // name -> { parts: [{ geometry, material }], triangles }
    this.materials = new Map();  // (source material, palette key) -> shared material
    scene.updateMatrixWorld(true);
    for (const node of scene.children) {
      const meshes = [];
      node.traverse((o) => { if (o.isMesh) meshes.push(o); });
      if (!meshes.length) continue;
      const parts = meshes.map((m) => ({ geometry: bake(m), material: m.material }));
      const triangles = parts.reduce((s, p) => s + (p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count) / 3, 0);
      this.models.set(node.name, { parts, triangles });
    }
  }

  has(name) { return this.models.has(name); }

  /** Shared material for a source material in a faction palette (and tier glow strength). */
  material(src, faction, glow = 0) {
    const key = `${src.uuid}|${faction}|${glow}`;
    let m = this.materials.get(key);
    if (!m) {
      const pal = GUN_PALETTE[faction] || GUN_PALETTE.aurex;
      m = src.clone();
      m.metalness = Math.min(m.metalness, GUN_KIT.metalCap);
      m.roughness = Math.max(m.roughness, GUN_KIT.roughnessMin);
      if (src.name === 'White') m.color.set(pal.body);
      if (src.name === 'Main') { m.color.set(pal.trim); m.emissive = new THREE.Color(pal.trim); m.emissiveIntensity = 0.45 + glow; }   // the pack's accent stripes carry the faction trim
      if (src.name === 'Glass') { m.color.set(pal.glass); m.emissive = new THREE.Color(pal.glass); m.emissiveIntensity = 1.4 + glow; }
      this.materials.set(key, m);
    }
    return m;
  }

  /** A Group of the model's meshes in model space (not placed or scaled). */
  mesh(name, faction, glow = 0) {
    const model = this.models.get(name);
    if (!model) return null;
    const g = new THREE.Group();
    g.name = name;
    for (const p of model.parts) {
      const m = new THREE.Mesh(p.geometry, this.material(p.material, faction, glow));
      m.castShadow = true;
      m.userData.shared = true;   // geometry and materials belong to the kit
      g.add(m);
    }
    return g;
  }
}

/**
 * The held gun for a weapon id in the game's convention (barrel along -Z, hand at the origin, up +Y), or null when the kit
 * is missing or has no model for the weapon. `userData` carries the sockets in this group's local space: `muzzle`, `eject`
 * (Vector3) and `view` (the first-person placement from the data). Muzzle flash, tracer and shell origins read these.
 */
export function kitGun(weapon, team, tier = 1) {
  if (!kit) return null;
  const spec = gunSpec(weapon, tier);
  if (!spec || !kit.has(spec.model)) return null;
  const faction = TEAMS[team]?.faction === 'unbound' ? 'unbound' : 'aurex';
  const root = new THREE.Group();
  root.name = `gun:${weapon}`;
  const body = new THREE.Group();            // model space, then scale and the turn from +X to -Z
  body.scale.setScalar(spec.scale);
  body.rotation.y = Math.PI / 2;
  body.position.set(...spec.offset);
  root.add(body);
  const main = kit.mesh(spec.model, faction, spec.glow);
  main.position.set(...spec.negGrip);
  body.add(main);
  for (const part of spec.parts) {
    if (!kit.has(part.name)) continue;
    const p = kit.mesh(part.name, faction, spec.glow);
    p.position.set(part.at[0] + spec.negGrip[0], part.at[1] + spec.negGrip[1], part.at[2] + spec.negGrip[2]);
    p.scale.setScalar(part.scale ?? 1);
    body.add(p);
  }
  const sock = (s) => new THREE.Vector3(s[0] + spec.negGrip[0], s[1] + spec.negGrip[1], s[2] + spec.negGrip[2])
    .multiplyScalar(spec.scale).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2).add(new THREE.Vector3(...spec.offset));
  root.userData.muzzle = sock(spec.muzzle);
  root.userData.eject = sock(spec.eject);
  root.userData.view = spec.view;
  root.userData.spec = spec;
  return root;
}
