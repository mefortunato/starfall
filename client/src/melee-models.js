// Melee kit loader (Q.9): reads client/public/models/melee-kit.glb (Quaternius Medieval Weapons, CC0, built by
// tools/melee/build-melee-kit.mjs) once and builds held swords and hammers from it, the way weapon-models.js does guns. If the
// file is missing or broken the promise resolves to null and viewmodel.js keeps its procedural melee weapons; `?procmelee` in
// the URL skips the kit (the "before" look).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MELEE_KIT, MELEE_PALETTE } from './melee-models-data.js';
import { meleeSpec, procMeleeRequested, roleIntensity } from './melee-models-logic.js';
import { bake } from './weapon-models.js';
import { TEAMS } from '../../shared/game/data.js';

let kit = null;
let started = null;
const listeners = [];

/** The loaded kit, or null while loading / when it failed / in Node / with ?procmelee. */
export function getMeleeKit() { return kit; }

/** Calls `fn(kit)` now if the kit is loaded, else when it arrives (never if it fails). Returns an unsubscribe function. */
export function onMeleeKit(fn) {
  if (kit) { fn(kit); return () => {}; }
  listeners.push(fn);
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
}

/** Starts loading (once). Resolves to the kit, or null on failure. Browser only. */
export function startMeleeKit(url = MELEE_KIT.url) {
  if (started) return started;
  if (procMeleeRequested(globalThis.location?.search)) return (started = Promise.resolve(null));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  started = loader.loadAsync(url).then((gltf) => {
    kit = new MeleeKit(gltf.scene);
    for (const fn of listeners.splice(0)) fn(kit);
    return kit;
  }).catch((err) => {
    console.warn('Melee kit unavailable, keeping the built-in melee weapons.', err);
    return null;
  });
  return started;
}

export class MeleeKit {
  constructor(scene) {
    this.models = new Map();     // name -> { parts: [{ geometry, material }], triangles }
    this.materials = new Map();  // (source material, role, faction, glow) -> shared material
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

  /** Shared material for a pack material playing `role` in a faction palette (and tier glow strength). */
  material(src, role, faction, glow = 0) {
    const key = `${src.uuid}|${role}|${faction}|${glow}`;
    let m = this.materials.get(key);
    if (!m) {
      const pal = MELEE_PALETTE[faction] || MELEE_PALETTE.aurex;
      m = src.clone();
      m.metalness = Math.min(m.metalness, MELEE_KIT.metalCap);
      m.roughness = Math.max(m.roughness, MELEE_KIT.roughnessMin);
      const paint = { steel: pal.steel, edge: pal.edge, dark: pal.dark, grip: pal.grip, trim: pal.trim, core: pal.core, blade: pal.trim }[role];
      if (paint) m.color.set(paint);
      if (role === 'steel' || role === 'edge') m.metalness = MELEE_KIT.metalCap;
      const k = roleIntensity(role, glow);
      if (k > 0) {
        const emit = role === 'core' ? pal.core : pal.trim;
        m.emissive = new THREE.Color(emit);
        m.emissiveIntensity = k;
      }
      this.materials.set(key, m);
    }
    return m;
  }

  /** A Group of the model's meshes in model space (not placed or scaled), materials by role from `mats`. */
  mesh(name, mats, faction, glow = 0) {
    const model = this.models.get(name);
    if (!model) return null;
    const g = new THREE.Group();
    g.name = name;
    for (const p of model.parts) {
      const m = new THREE.Mesh(p.geometry, this.material(p.material, mats[p.material.name] || 'steel', faction, glow));
      m.castShadow = true;
      m.userData.shared = true;   // geometry and materials belong to the kit
      g.add(m);
    }
    return g;
  }
}

const _basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0));   // model X -> -Y (edge up/down), Y -> -Z (forward), Z -> +X (flat sideways)

/**
 * The held melee weapon for a weapon id in the game's convention (blade along -Z, hand at the origin, up +Y), or null when the
 * kit is missing or has no model for it. `userData` carries `muzzle` (the blade tip, local; the view model puts its flare
 * there), `eject`, `view` (the first-person placement from the data) and `spec`.
 */
export function kitMelee(weapon, team, tier = 1) {
  if (!kit) return null;
  const spec = meleeSpec(weapon, tier);
  if (!spec || !kit.has(spec.model)) return null;
  const faction = TEAMS[team]?.faction === 'unbound' ? 'unbound' : 'aurex';
  const root = new THREE.Group();
  root.name = `melee:${weapon}`;
  const tilt = new THREE.Group();            // the blade rises a little, as the procedural weapons' do
  tilt.rotation.x = spec.tilt;
  root.add(tilt);
  const body = new THREE.Group();            // model space, scaled and turned into -Z forward
  body.scale.setScalar(spec.scale);
  body.quaternion.setFromRotationMatrix(_basis);
  body.position.set(...spec.offset);
  tilt.add(body);
  const main = kit.mesh(spec.model, spec.mats, faction, spec.glow);
  main.position.set(...spec.negGrip);
  body.add(main);
  const tip = new THREE.Vector3(...spec.tip.map((v, i) => v - spec.grip[i])).multiplyScalar(spec.scale)
    .applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(body.quaternion)).add(new THREE.Vector3(...spec.offset))
    .applyAxisAngle(new THREE.Vector3(1, 0, 0), spec.tilt);
  root.userData.muzzle = tip;
  root.userData.eject = tip.clone().multiplyScalar(0.35);
  root.userData.view = spec.view;
  root.userData.spec = spec;
  return root;
}
