// The Vey hive model (V.11): loads client/public/models/vey-hive.glb once and hands out hives as a near/far THREE.LOD that share two
// materials (alive, cleared). If the file is missing or broken the promise resolves to null and buildNest (aliens-view.js) keeps its
// procedural mound; `?proccreatures` skips it too. Same pattern as creatures.js. Presentation only.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { HIVE_URL, HIVE } from './hive-kit-data.js';
import { procCreaturesRequested } from './creature-models-logic.js';

let kit = null;
let started = null;
const listeners = [];

/** The loaded kit, or null while loading / when it failed / in Node / with ?proccreatures. */
export function getHiveKit() { return kit; }

/** Calls `fn(kit)` now if the kit is loaded, else when it arrives (never if it fails). Returns an unsubscribe function. */
export function onHiveKit(fn) {
  if (kit) { fn(kit); return () => {}; }
  listeners.push(fn);
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
}

/** Starts loading (once). Resolves to the kit, or null on failure. Browser only. */
export function startHiveKit(url = HIVE_URL) {
  if (started) return started;
  if (procCreaturesRequested(globalThis.location?.search)) return (started = Promise.resolve(null));
  started = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url).then((gltf) => {
    kit = new HiveKit(gltf.scene);
    for (const fn of listeners.splice(0)) fn(kit);
    return kit;
  }).catch((err) => {
    console.warn('Hive model unavailable, keeping the built-in nests.', err);
    return null;
  });
  return started;
}

export class HiveKit {
  constructor(scene) {
    this.levels = [scene.getObjectByName('hive_lod0'), scene.getObjectByName('hive_lod1')];
    this.alive = this.levels[0].material;
    this.alive.color.set(HIVE.tint).multiplyScalar(HIVE.gain);
    this.alive.roughness = HIVE.roughness;
    this.alive.emissiveIntensity = HIVE.glow;
    this.dead = this.alive.clone();
    this.dead.color.set(HIVE.dead.tint).multiplyScalar(HIVE.dead.gain);
    this.dead.roughness = HIVE.dead.roughness;
    this.dead.emissiveIntensity = 0;
    for (const m of this.levels) m.material = this.alive;
  }

  /** A hive drawn at radius R (m). Its meshes carry userData.role 'hive'. */
  build(R) {
    const lod = new THREE.LOD(), s = R * HIVE.reach;
    this.levels.forEach((src, i) => {
      const m = src.clone();                      // shares geometry and material; the node's own transform undoes the quantisation
      m.castShadow = m.receiveShadow = true;
      m.userData.role = 'hive';
      lod.addLevel(m, i ? R * HIVE.farAt : 0, 0.05);
    });
    lod.scale.set(s, s * HIVE.squash, s);
    lod.position.y = -R * HIVE.sink;
    return lod;
  }

  /** The slow beat of the sacs; every living hive shares it. */
  beat(t) { this.alive.emissiveIntensity = HIVE.glow * (1 + HIVE.pulse * Math.sin(t * HIVE.pulseSpeed)); }
}
