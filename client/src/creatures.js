// Creature models (Q.7): loads client/public/models/creatures.glb (Quaternius Ultimate Monsters and Sci-Fi Essentials Kit enemies,
// CC0, thinned by tools/creatures/build-creatures.mjs) once, and hands the Vey and pet views ready-to-animate rigs: a
// SkeletonUtils clone of the model with its own AnimationMixer, scaled to the height in creature-models-data.js, with per-creature
// materials (tint, hit flash, glow). If the file is missing or broken the promise resolves to null and every caller keeps its
// procedural creature; `?proccreatures` in the URL skips the kit (the "before" look). Same pattern as vegetation.js / propkit.js.
// Presentation only: a rig is driven from the match's own states and timings (see CreatureRig).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { CREATURES_URL, OWN_MODELS, CREATURE_MODELS, CREATURE_VIEW as V } from './creature-models-data.js';
import { repaint, clipFor, fitTimeScale, locomotion, attackPlan, procCreaturesRequested } from './creature-models-logic.js';

let kit = null;
let started = null;
const listeners = [];

/** The loaded kit, or null while loading / when it failed / in Node / with ?proccreatures. */
export function getCreatureKit() { return kit; }

/** Calls `fn(kit)` now if the kit is loaded, else when it arrives (never if it fails). Returns an unsubscribe function. */
export function onCreatureKit(fn) {
  if (kit) { fn(kit); return () => {}; }
  listeners.push(fn);
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
}

/** Starts loading (once). Resolves to the kit, or null on failure. Browser only. */
export function startCreatureKit(url = CREATURES_URL) {
  if (started) return started;
  if (procCreaturesRequested(globalThis.location?.search)) return (started = Promise.resolve(null));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Our own models come in files of their own; one that fails only costs its own creature (which stays procedural).
  const own = OWN_MODELS.map((m) => loader.loadAsync(m.url).catch((err) => { console.warn(`${m.name} unavailable, keeping the built-in one.`, err); return null; }));
  started = Promise.all([loader.loadAsync(url), ...own]).then(([gltf, ...more]) => {
    kit = new CreatureKit(gltf.scene, gltf.animations);
    for (const g of more) if (g) kit.add(g.scene, g.animations);
    for (const fn of listeners.splice(0)) fn(kit);
    return kit;
  }).catch((err) => {
    console.warn('Creature models unavailable, keeping the built-in creatures.', err);
    return null;
  });
  return started;
}

const _tint = new THREE.Color();
const _flash = new THREE.Color();
const _glow = new THREE.Color();

const painted = new Map();   // one texture per model texture and owner colour, shared by all pets of that owner
function ownerMap(map, accent, rule) {
  const key = `${map.uuid} ${accent}`;
  if (!painted.has(key)) {
    const { width, height } = map.image, canvas = Object.assign(document.createElement('canvas'), { width, height }), ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(map.image, 0, 0);
    const data = ctx.getImageData(0, 0, width, height), c = _tint.set(accent).getHex();
    repaint(data.data, [c >> 16, (c >> 8) & 255, c & 255], rule);
    ctx.putImageData(data, 0, 0);
    const t = map.clone();
    t.source = new THREE.TextureSource(canvas); t.needsUpdate = true;
    painted.set(key, t);
  }
  return painted.get(key);
}

/** One model of the kit: the source scene node, its clips by name, its size at the pose the rig starts in. */
export class CreatureKit {
  constructor(scene, animations) {
    this.models = new Map();      // model name -> { root, clips: Map(clip name -> AnimationClip), dims: Vector3 }
    this.add(scene, animations);
  }

  /** Adds the models of one file. */
  add(scene, animations) {
    for (const node of scene.children) {
      if (!node.name) continue;
      const clips = new Map();
      for (const a of animations) {
        const bar = a.name.indexOf('|');
        if (bar > 0 && a.name.slice(0, bar) === node.name) { const c = a.clone(); c.name = a.name.slice(bar + 1); clips.set(c.name, c); }
      }
      this.models.set(node.name, { root: node, clips, dims: null });
    }
  }

  has(model) { return this.models.has(model); }

  /** { x, y, z } extent in metres of a model at scale 1 in its idle pose (cached). */
  dims(model) {
    const m = this.models.get(model);
    if (!m) return null;
    if (!m.dims) {
      const probe = cloneSkinned(m.root);
      const idle = m.clips.values().next().value;
      posed(probe, idle);
      m.dims = boxOf(probe).getSize(new THREE.Vector3());
      m.floor = boxOf(probe).min.y;
    }
    return m.dims;
  }

  /** A new rig for a creature kind (a key of CREATURE_MODELS), or null if there is no model for it. */
  create(kind, opts = {}) {
    const spec = CREATURE_MODELS[kind];
    const m = spec && this.models.get(spec.model);
    if (!m) return null;
    const dims = this.dims(spec.model);
    return new CreatureRig(spec, { root: cloneSkinned(m.root), clips: m.clips, dims, floor: m.floor ?? 0 }, opts);
  }

  /**
   * A static copy of a kind for the far-away batch (one InstancedMesh per kind): one merged geometry of the model in its
   * idle pose, already scaled and turned to face -Z with its feet on y = 0, plus the (shared) material. { geometry, material }.
   */
  impostor(kind) {
    const spec = CREATURE_MODELS[kind];
    const m = spec && this.models.get(spec.model);
    if (!m) return null;
    const rig = this.create(kind);
    rig.root.updateMatrixWorld(true);
    const parts = [];
    rig.root.traverse((o) => {
      if (!o.isMesh) return;
      const n = o.geometry.attributes.position.count, g = new THREE.BufferGeometry();
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), v = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        if (o.isSkinnedMesh) o.getVertexPosition(i, v); else v.fromBufferAttribute(o.geometry.attributes.position, i);
        v.applyMatrix4(o.matrixWorld); pos.set([v.x, v.y, v.z], i * 3);
        v.fromBufferAttribute(o.geometry.attributes.normal, i).transformDirection(o.matrixWorld); nor.set([v.x, v.y, v.z], i * 3);
      }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      const uvs = o.geometry.attributes.uv, uv = new Float32Array(n * 2);   // quantised in the file: read through the accessor
      for (let i = 0; i < n; i++) { uv[i * 2] = uvs.getX(i); uv[i * 2 + 1] = uvs.getY(i); }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      if (o.geometry.index) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(o.geometry.index.array), 1));
      parts.push({ g, material: o.material });
    });
    // One material per kind: the atlas models have a single material; a model with several keeps the first (impostors are small).
    const material = parts[0].material;
    const merged = mergeParts(parts.map((p) => p.g));
    rig.dispose(false);
    return { geometry: merged, material };
  }

  dispose() { this.models.clear(); }
}

function mergeParts(geos) {
  let n = 0, ni = 0;
  for (const g of geos) { n += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = new Uint32Array(ni);
  let o = 0, oi = 0;
  for (const g of geos) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); uv.set(g.attributes.uv.array, o * 2);
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[oi++] = g.index.array[i] + o; else for (let i = 0; i < c; i++) idx[oi++] = o + i;
    o += c;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

/** Poses `root` at time 0 of `clip` (or leaves the bind pose). */
function posed(root, clip) {
  if (clip) { const mx = new THREE.AnimationMixer(root); mx.clipAction(clip).play(); mx.update(0); }
  root.updateMatrixWorld(true);
}

/** Bounding box of the meshes of `root` at their current pose (skinned meshes included). */
function boxOf(root) {
  const box = new THREE.Box3(), v = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const a = o.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) {
      if (o.isSkinnedMesh) o.getVertexPosition(i, v); else v.fromBufferAttribute(a, i);
      box.expandByPoint(v.applyMatrix4(o.matrixWorld));
    }
  });
  return box;
}

/**
 * One creature: the model under `root` (origin on the ground between its feet, facing -Z like soldiers; the caller sets
 * position and yaw), its mixer and the state machine over its clips.
 *   setLocomotion(speed)         idle / walk / run clip at a time scale that matches the ground speed
 *   setLoop(state)               the looping clip of another state (a worker digging) instead of locomotion
 *   attack(kind, dur)            a one-shot attack fitted to `dur` seconds (our attack time), back to locomotion after
 *   tell(windup)                 the attack's wind-up fitted to `windup` seconds, held at the strike pose until attack() comes
 *   cancelTell()                 drops a tell that turned out not to be an attack
 *   hit()                        the hit reaction (if the model has one), back to locomotion after
 *   die(dur)                     the death clip fitted to `dur` seconds, held at its last pose
 *   setFlash(k), setGlow(k)      0..1 hit flash and telegraph glow (emissive); setCharge(k) how strongly its own light shines
 *   update(dt, rate)             rate 'full' | 'slow' | 'frozen' (see mixerRate)
 */
export class CreatureRig {
  constructor(spec, source, { accent = null } = {}) {
    this.spec = spec;
    this.clips = source.clips;
    this.durs = {};
    for (const [n, c] of source.clips) this.durs[n] = c.duration;
    this.root = new THREE.Group();
    this.body = source.root;                         // the clone: scaled, turned and lifted to stand on y = 0
    const s = spec.height / Math.max(1e-3, source.dims.y);
    this.scale = s;
    this.body.scale.setScalar(s);
    this.body.rotation.y = spec.yaw ?? Math.PI;       // glTF models face +Z, ours face -Z
    this.body.position.y = -source.floor * s;
    this.root.add(this.body);
    this.height = spec.height;
    this.mixer = new THREE.AnimationMixer(this.body);
    this.actions = new Map();
    this.cur = null; this.curName = null;
    this.one = null;          // { action, name, hold }
    this.tellHold = null;
    this.dead = false;
    this.lagged = 0; this.skip = 0;
    this.materials = [];
    this.flash = 0; this.glowK = 0; this.charge = 1;
    this.accent = accent;
    let big = null, bigN = -1;
    this.body.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;                        // the bounding sphere is the bind pose's; the mesh moves with the clip
      const m = o.material.clone();
      m.metalness = Math.min(m.metalness ?? 0, V.metalCap);
      m.roughness = Math.max(m.roughness ?? 1, V.roughnessMin);
      if (accent && spec.paint && m.map) m.map = ownerMap(m.map, accent, spec.paint);
      if (accent && spec.paint?.glow && m.emissiveMap) m.emissiveMap = ownerMap(m.emissiveMap, accent, spec.paint);
      o.material = m;
      this.materials.push(m);
      o.castShadow = false;
      const n = o.geometry.attributes.position.count;
      if (n > bigN) { bigN = n; big = o; }
    });
    if (big) big.castShadow = true;
    this._applyColour();
    this._start();
  }

  _applyColour() {
    const sp = this.spec;
    for (const m of this.materials) {
      if (sp.tint) m.color.set(sp.tint).multiplyScalar(sp.gain ?? 1);
      m.userData.base = { r: m.color.r, g: m.color.g, b: m.color.b };
    }
    this._emissive();
  }

  _emissive() {
    const sp = this.spec;
    _glow.set(sp.glow?.[0] ?? '#000000').multiplyScalar((sp.glow?.[1] ?? 0) * this.charge);
    if (this.accent) _glow.add(_tint.set(this.accent).multiplyScalar(V.accentGlow));
    _flash.set(sp.flash).multiplyScalar(this.flash * V.flashGain);
    _tint.set(sp.telegraph ?? '#ff6a1f').multiplyScalar(this.glowK * 1.2);
    for (const m of this.materials) {
      m.emissive.copy(_glow).add(_flash).add(_tint);
      if (m.emissiveMap) { const b = m.userData.base; m.color.setRGB(b.r, b.g, b.b).lerp(_flash, this.flash * V.flashGain); }  // a glow map keeps the flash off the body: tint the paint too
    }
  }

  action(name) {
    let a = this.actions.get(name);
    if (!a && this.clips.has(name)) { a = this.mixer.clipAction(this.clips.get(name)); this.actions.set(name, a); }
    return a ?? null;
  }

  _start() {
    const idle = this.action(clipFor(this.spec, 'idle'));
    if (idle) { idle.play(); idle.time = Math.random() * idle.getClip().duration; this.cur = idle; this.curName = 'idle'; }
  }

  _fadeTo(a, fade = V.fade) {
    if (!a || a === this.cur) return;
    a.enabled = true;
    a.paused = false;
    a.reset().play();
    if (this.cur) a.crossFadeFrom(this.cur, fade, false); else a.fadeIn(fade);
    this.cur = a;
  }

  setLocomotion(speed) {
    if (this.dead || this.one) return;
    const loco = locomotion(this.spec, speed, this.durs);
    const a = this.action(clipFor(this.spec, loco.state));
    if (!a) return;
    if (a !== this.cur) {
      this._fadeTo(a);
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.time = Math.random() * a.getClip().duration;
      this.curName = loco.state;
    }
    a.timeScale = loco.scale;
  }

  setLoop(state) {
    if (this.dead || this.one) return;
    const a = this.action(clipFor(this.spec, state));
    if (!a || a === this.cur) return;
    this._fadeTo(a);
    a.setLoop(THREE.LoopRepeat, Infinity);
    a.timeScale = 1;
    this.curName = state;
  }

  _oneShot(name, from, scale, hold = null) {
    const a = this.action(name);
    if (!a) return null;
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    this._fadeTo(a, V.fade * 0.6);
    a.time = from;
    a.timeScale = scale;
    this.one = { action: a, name, hold };
    return a;
  }

  attack(kind, dur) {
    if (this.dead) return;
    const name = clipFor(this.spec, 'attack', kind);
    const a = this.action(name);
    if (!a) return;
    const clipDur = a.getClip().duration;
    if (this.tellHold !== null && this.one?.name === name) {  // continue the wind-up that is being held
      this.tellHold = null;
      this.one.hold = null;
      a.paused = false;
      a.timeScale = fitTimeScale(Math.max(0.01, clipDur - a.time), dur);
      return;
    }
    const plan = attackPlan(this.spec, clipDur, dur, 0);
    this.tellHold = null;
    this._oneShot(name, plan.strike.from, plan.strike.scale);
  }

  tell(windup) {
    if (this.dead || this.tellHold !== null) return;
    const name = clipFor(this.spec, 'attack', 'slam');
    const a = this.action(name);
    if (!a) return;
    const plan = attackPlan(this.spec, a.getClip().duration, 0.5, windup);
    this._oneShot(name, plan.tell.from, plan.tell.scale, plan.tell.to);
    this.tellHold = plan.tell.to;
  }

  cancelTell() {
    if (this.tellHold === null) return;
    this.tellHold = null;
    this.one = null;          // the next setLocomotion crossfades out of the held pose
  }

  hit() {
    if (this.dead || this.tellHold !== null || (this.one && this.one.name === clipFor(this.spec, 'attack'))) return;
    const name = clipFor(this.spec, 'hit');
    if (!name || !this.clips.has(name)) return;
    const a = this.action(name);
    this._oneShot(name, 0, fitTimeScale(a.getClip().duration, Math.min(a.getClip().duration, V.hitTime)));
  }

  /** Starts the death clip fitted to `dur` seconds and holds its last pose. false when the model has no death clip. */
  die(dur) {
    const name = clipFor(this.spec, 'death');
    const a = name && this.action(name);
    this.tellHold = null;
    this.dead = true;
    if (!a) return false;
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    this._fadeTo(a, V.fade * 0.5);
    a.time = 0;
    a.timeScale = fitTimeScale(a.getClip().duration, dur);
    this.one = null;
    return true;
  }

  setFlash(k) { if (Math.abs(k - this.flash) > 0.01) { this.flash = k; this._emissive(); } }
  setGlow(k) { if (Math.abs(k - this.glowK) > 0.01) { this.glowK = k; this._emissive(); } }

  /** Hangs `object` (placed in metres from the feet, like the root) on a bone, so that it moves with the animation. */
  mount(object, bone) {
    this.root.add(object);
    this.root.updateWorldMatrix(true, true);
    this.body.getObjectByName(bone)?.attach(object);
  }

  /** How strongly its own light shines, 1 = as authored (the Hoarfur's crystals). */
  setCharge(k) { if (Math.abs(k - this.charge) > 0.01) { this.charge = k; this._emissive(); } }

  update(dt, rate = 'full') {
    if (rate === 'frozen') return;
    this.lagged += dt;
    if (rate === 'slow' && ++this.skip % V.slowEvery) return;
    const step = this.lagged;
    this.lagged = 0;
    this.mixer.update(step);
    const o = this.one;
    if (o) {
      const a = o.action, d = a.getClip().duration;
      if (o.hold !== null && a.time >= o.hold) { a.time = o.hold; a.paused = true; }
      else if (o.hold === null && a.time >= d - 1e-3) this.one = null;   // done: setLocomotion crossfades back
    }
  }

  dispose(materials = true) {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.body);
    if (materials) for (const m of this.materials) m.dispose();
    this.root.removeFromParent();
  }
}
