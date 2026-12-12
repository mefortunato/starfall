// Track Q.1 spike: a Terran soldier on the Quaternius humanoid rig with Universal Animation Library clips and procedural sci-fi
// armour, behind a switch that is OFF by default (`starfall.qchar` = 1 in localStorage, or ?qchar in the URL).
//
// QCharacter extends Character, so game.js, the race picker and the capture tools keep the same API (animate, setWeapon, swing,
// flinch, die, revive, relocate, group, height, ...). Until the Quaternius model has loaded it simply is the old character.
// The locomotion state comes from the same inputs Character gets: the position and aim of `group` (the game passes
// motion.real) or the treadmill `speed` (the race picker), plus `airborne` and the action calls.
//
// Layers (all clips are retargeting-free: same rig, same bone names): the legs play idle / walk / jog / sprint / jump clips,
// blended by speed; the upper body plays the rifle aim pose (pitch blended with the aim up / down poses), or the same
// locomotion clips when unarmed, and takes the melee swing and the hit reaction on top; death takes the whole body.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Character } from './character.js';
import { getRace } from '../../shared/races.js';
import { Q_MODEL, Q_LOOKS, Q_BODIES, Q_HAIR, Q_CLIPS, Q_MOTION, Q_BONES, Q_WEAPON, Q_RETARGET, Q_RETARGET_ROOT, Q_LOOK_BY_RACE, Q_SKIN_BONES, Q_FACTIONS } from './q-character-data.js';
import { makeLocoState, locoStep, torsoTwist } from './q-locomotion.js';
import { san, wearArmour } from './q-armour.js';

// ------------------------------------------------------------------ the switch

const Q_DEFAULT_LOOK = 'terran';

export function qcharEnabled() {
  try {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('qchar')) return true;
    const v = globalThis.localStorage?.getItem('starfall.qchar');
    return v === '1' || v === 'true';
  } catch { return false; }
}
export function setQchar(on) { try { globalThis.localStorage?.setItem('starfall.qchar', on ? '1' : '0'); } catch { /* private mode */ } }

/** The game's one place that makes a body: the Quaternius soldier for the Terran when the switch is on, else the old character. */
export function makeCharacter(race, color, name, opts = {}) {
  const useQ = opts.q ?? qcharEnabled();
  return useQ && Q_LOOK_BY_RACE[getRace(race).id] ? new QCharacter(race, color, name, opts) : new Character(race, color, name, opts);
}

// ------------------------------------------------------------------ loading (once)

const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
const texLoader = new THREE.TextureLoader();
const once = (cache, key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
const caches = { clips: new Map(), body: new Map(), look: new Map(), tex: new Map(), hair: new Map() };
const loadGlb = (file) => gltfLoader.loadAsync(file.startsWith('/') ? file : Q_MODEL.base + file);
const loadTex = (file) => once(caches.tex, file, () => texLoader.loadAsync(Q_MODEL.base + file).then((t) => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }));

const suitMats = new Map();
function suitMaterial(faction) {
  if (!suitMats.has(faction)) {
    const F = Q_FACTIONS[faction];
    suitMats.set(faction, new THREE.MeshStandardMaterial({ color: F.suit, roughness: 0.72, metalness: 0.15 }));
  }
  return suitMats.get(faction);
}

/**
 * The base body is one mesh and one skin texture. Under the armour the soldier wears a flat-coloured bodysuit: split the
 * triangles into skin (head, neck, hands) and suit (everything else) by the bone that owns most of each triangle, as two
 * material groups. Material 0 is the skin texture, material 1 the suit (swapped per faction when a character is built).
 */
function splitSuit(mesh) {
  const g = mesh.geometry.clone();
  const idx = g.index, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, bones = mesh.skeleton.bones;
  const skinOf = new Uint8Array(g.attributes.position.count);
  for (let i = 0; i < skinOf.length; i++) {
    let best = 0, bw = -1;
    for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
    skinOf[i] = Q_SKIN_BONES.test(bones[best].name) ? 1 : 0;
  }
  const skin = [], suit = [];
  for (let t = 0; t < idx.count; t += 3) {
    const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
    (skinOf[a] + skinOf[b] + skinOf[c] >= 2 ? skin : suit).push(a, b, c);
  }
  g.setIndex([...skin, ...suit]);
  g.clearGroups(); g.addGroup(0, skin.length, 0); g.addGroup(skin.length, suit.length, 1);
  mesh.geometry = g;
}

const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion();

/**
 * Retarget the clips of the Universal Animation Library rig onto another Quaternius rig (same T-pose, similar bone axes).
 * Per frame: the source bone's world rotation relative to its rest world rotation (a delta in world axes) is applied to the
 * target bone's rest world rotation, then turned back into a local rotation through the target's own (animated) parent chain.
 * That keeps each rig's own rest tilt (the base characters lean their spine a few degrees more than the mannequin) and needs no
 * per-bone axis tables. The hips translation is copied scaled by the ratio of rest hip heights (leg length). Only the clips
 * named in `names` are converted. Returns { name: AnimationClip } with tracks on the target's bone names.
 */
export function retargetClips(srcScene, srcClips, tgtScene, names) {
  srcScene.updateMatrixWorld(true); tgtScene.updateMatrixWorld(true);
  const S = new Map(), T = new Map();
  srcScene.traverse((o) => { if (o.isBone) S.set(o.name, o); });
  tgtScene.traverse((o) => { if (o.isBone) T.set(o.name, o); });
  const pairs = [];   // target bones, parents first, with their source bone
  tgtScene.traverse((t) => {
    if (!t.isBone) return;
    const from = Object.keys(Q_RETARGET).find((k) => Q_RETARGET[k] === t.name);
    const s = from && S.get(san(from));
    if (s) pairs.push({ s, t, rs: s.getWorldQuaternion(new THREE.Quaternion()), rt: t.getWorldQuaternion(new THREE.Quaternion()) });
  });
  const srcBones = []; srcScene.traverse((o) => { if (o.isBone) srcBones.push(o); });
  const restWorld = new Map(srcBones.map((b) => [b, b.getWorldQuaternion(new THREE.Quaternion())]));
  const hipsS = S.get(san(Q_RETARGET_ROOT.from)), hipsT = T.get(Q_RETARGET_ROOT.to);
  const scale = hipsT.getWorldPosition(new THREE.Vector3()).y / hipsS.getWorldPosition(new THREE.Vector3()).y;
  const out = {};
  for (const name of names) {
    const clip = srcClips.find((c) => c.name === name);
    if (!clip) continue;
    const q = new Map(), pos = new Map();
    for (const tr of clip.tracks) {
      const i = tr.name.lastIndexOf('.'), node = tr.name.slice(0, i), prop = tr.name.slice(i + 1);
      if (prop === 'quaternion') q.set(node, tr.createInterpolant());
      else if (prop === 'position' && node === san(Q_RETARGET_ROOT.from)) pos.set(node, tr.createInterpolant());
    }
    const times = (clip.tracks.find((tr) => tr.name === `${san(Q_RETARGET_ROOT.from)}.quaternion`) || clip.tracks.find((tr) => /quaternion$/.test(tr.name))).times;
    const vals = new Map(pairs.map((p) => [p.t.name, new Float32Array(times.length * 4)]));
    const hipPos = new Float32Array(times.length * 3);
    const world = new Map();
    const tworld = new Map();
    for (let k = 0; k < times.length; k++) {
      const t = times[k];
      for (const b of srcBones) {   // animated world rotations of the source (parents come first in traverse order)
        const it = q.get(b.name);
        if (it) { const r = it.evaluate(t); _qa.set(r[0], r[1], r[2], r[3]); } else _qa.copy(b.quaternion);
        const pw = b.parent && world.get(b.parent);
        world.set(b, (pw ? pw.clone().multiply(_qa) : _qa.clone()));
      }
      for (const p of pairs) {
        _qb.copy(world.get(p.s)).multiply(_qc.copy(p.rs).invert()).multiply(p.rt);   // target world rotation = delta * rest
        const pw = tworld.get(p.t.parent) || (p.t.parent ? p.t.parent.getWorldQuaternion(new THREE.Quaternion()) : null);
        const local = pw ? _qa.copy(pw).invert().multiply(_qb) : _qb;
        tworld.set(p.t, _qb.clone());
        vals.get(p.t.name).set([local.x, local.y, local.z, local.w], k * 4);
      }
      const ip = pos.get(san(Q_RETARGET_ROOT.from));
      if (ip) { const r = ip.evaluate(t); hipPos.set([r[0] * scale, r[1] * scale, r[2] * scale], k * 3); }
      else hipPos.set([hipsT.position.x, hipsT.position.y, hipsT.position.z], k * 3);
    }
    const tracks = pairs.map((p) => new THREE.QuaternionKeyframeTrack(`${p.t.name}.quaternion`, times, vals.get(p.t.name)));
    tracks.push(new THREE.VectorKeyframeTrack(`${Q_RETARGET_ROOT.to}.position`, times, hipPos));
    out[name] = new THREE.AnimationClip(name, clip.duration, tracks);
  }
  void restWorld;
  return out;
}

function splitClips(retargeted) {
  const lower = Q_BONES.lower;
  const split = (clip, keep) => new THREE.AnimationClip(clip.name, clip.duration, clip.tracks.filter((t) => keep(t.name.slice(0, t.name.lastIndexOf('.')))));
  const clips = { lower: {}, upper: {}, full: {} };
  for (const [name, clip] of Object.entries(retargeted)) {
    clips.full[name] = clip;
    clips.lower[name] = split(clip, (n) => lower.test(n));
    clips.upper[name] = split(clip, (n) => !lower.test(n));
  }
  return clips;
}

/** The look's body (rest pose, skin texture, hair on the head), the retargeted clips, and numbers about it. Cached per look. */
export function loadQ(lookId = Q_DEFAULT_LOOK) {
  return once(caches.look, lookId, async () => {
    try {
      const look = Q_LOOKS[lookId], def = Q_BODIES[look.body];
      const [src, bodyGltf, skinTex, hairGltf] = await Promise.all([
        once(caches.clips, 'src', () => loadGlb(Q_MODEL.clips)),
        once(caches.body, look.body, () => loadGlb(def.glb)),
        loadTex(def.skin[look.skin]),
        look.hair ? once(caches.hair, look.hair, () => loadGlb(Q_HAIR[look.hair])) : null,
      ]);
      const scene = SkeletonUtils.clone(bodyGltf.scene);
      scene.name = `q-${lookId}`;
      const tint = look.hairTint ? new THREE.Color(look.hairTint) : null;
      const skinned = [];
      scene.traverse((o) => {
        if (!o.isSkinnedMesh) return;
        skinned.push(o);
        o.frustumCulled = false; o.castShadow = true;
        if (!Array.isArray(o.material)) o.material = o.material.clone();
        if (/Superhero|Body/i.test(o.material.name)) { o.material.map = skinTex; o.userData.qrole = 'body'; splitSuit(o); o.material = [o.material, suitMaterial('aurex')]; }
        else if (/Hair/i.test(o.material.name)) { if (tint) o.material.color.copy(tint); o.userData.qrole = 'brow'; }
        else o.userData.qrole = 'eyes';
        (Array.isArray(o.material) ? o.material[0] : o.material).side = THREE.FrontSide;
      });
      scene.updateMatrixWorld(true);
      if (hairGltf) {
        const head = scene.getObjectByName(Q_BONES.head);
        hairGltf.scene.updateMatrixWorld(true);
        hairGltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          const h = o.clone();
          h.material = o.material.clone();
          if (tint) h.material.color.copy(tint);
          h.userData.qrole = 'hair'; h.name = 'q-hair'; h.castShadow = true;
          head.attach(h);   // the hair file is authored in world space on the T-posed body: keep that placement
        });
      }
      const names = Object.values(Q_CLIPS);
      const retargeted = retargetClips(src.scene, src.animations, scene, names);
      const clips = splitClips(retargeted);
      let tris = 0; scene.traverse((o) => { if (o.isMesh) tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
      return { scene, clips, skinned, look, lookId, tris, names: src.animations.map((a) => a.name), srcScene: src.scene, srcClips: src.animations };
    } catch (err) { console.warn('Quaternius character unavailable, keeping the built-in model.', err); return null; }
  });
}

// ------------------------------------------------------------------ helpers

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const follow = (dt, rate) => 1 - Math.exp(-rate * dt);
const _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _y = new THREE.Quaternion(), _v = new THREE.Vector3();
const _Y = new THREE.Vector3(0, 1, 0);

/** Turn `bone` by `ang` about the world vertical, whatever its own axes are. Children follow. */
function yawBone(bone, ang) {
  bone.parent.getWorldQuaternion(_p);
  _y.setFromAxisAngle(_Y, ang);
  bone.quaternion.premultiply(_q.copy(_p).invert().multiply(_y).multiply(_p));
  bone.updateMatrixWorld(true);
}

const LOCO = ['idle', 'walk', 'jog', 'sprint'];
const AIR = ['jumpStart', 'jumpLoop', 'jumpLand'];

// ------------------------------------------------------------------ the character

export class QCharacter extends Character {
  constructor(race, color, name, opts = {}) {
    super(race, color, name, opts);
    this.q = null;
    this.dead = false;
    this.armed = false;
    this.pos = { x: 0, z: 0, ok: false };
    this.vel = { f: 0, l: 0, s: 0 };
    this.offset = 0; this.reverse = false; this.legs = makeLocoState();
    this.aimP = 0;
    this.air = 'none'; this.airT = 0;
    this.w = {};            // smoothed layer weights
    this.swingT = -1; this.hitT = -1;
    this.pendingWeapon = undefined;
    this.lookId = opts.look || Q_LOOK_BY_RACE[getRace(race).id] || Q_DEFAULT_LOOK;
    loadQ(this.lookId).then((asset) => { if (asset && !this.disposed) this.installQ(asset); });
  }

  /** The old model finished loading: ignore it once the Quaternius body is in. */
  useModel(gltf) { if (!this.q) super.useModel(gltf); }

  installQ(asset) {
    // remove the placeholder
    this.group.remove(this.root);
    if (this.hbody) { this.group.remove(this.hbody); this.model?.dispose?.(); this.model = null; this.look = null; }
    const faction = this.faction || 'aurex';

    const scene = SkeletonUtils.clone(asset.scene);
    scene.traverse((o) => { if (o.isSkinnedMesh) { o.frustumCulled = false; if (o.userData.qrole === 'body') o.material = [o.material[0], suitMaterial(faction)]; } });
    const bones = new Map();
    scene.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
    const get = (n) => bones.get(san(n));
    wearArmour(scene, faction, asset.scene);
    scene.traverse((o) => { if (o.userData.qrole === 'hair') o.visible = !asset.look.helmet; });   // the helmet shell covers the head: no hair through it

    this.yaw = new THREE.Group();            // legs turn here, toward the direction of travel
    this.yaw.add(scene);
    this.hbody = new THREE.Group();
    this.hbody.add(this.yaw);
    const raw = new THREE.Box3();
    scene.traverse((o) => { if (o.userData.qrole === 'body') raw.union(new THREE.Box3().setFromObject(o)); });   // the body only: helmet and hair do not set the height
    const k = (getRace(this.race.id).height / (raw.max.y + 0.02)) * 0.98;
    this.hbody.scale.setScalar(k);
    this.group.add(this.hbody);
    this.height = raw.max.y * k;
    if (this.label) this.label.position.y = this.height + 0.35;

    const mixer = new THREE.AnimationMixer(scene);
    const acts = { lower: {}, upper: {}, aim: {}, full: {} };
    const act = (clip, loop = THREE.LoopRepeat) => {
      const a = mixer.clipAction(clip);
      a.setLoop(loop, Infinity); a.clampWhenFinished = loop === THREE.LoopOnce; a.setEffectiveWeight(0); a.play();
      return a;
    };
    for (const id of [...LOCO, ...AIR]) { acts.lower[id] = act(asset.clips.lower[Q_CLIPS[id]], AIR.includes(id) && id !== 'jumpLoop' ? THREE.LoopOnce : THREE.LoopRepeat); }
    for (const id of [...LOCO, 'jumpLoop']) acts.upper[id] = act(asset.clips.upper[Q_CLIPS[id]]);
    for (const id of ['aim', 'aimUp', 'aimDown']) acts.aim[id] = act(asset.clips.upper[Q_CLIPS[id]]);
    acts.melee = act(asset.clips.upper[Q_CLIPS.melee], THREE.LoopOnce);
    acts.hit = act(asset.clips.upper[Q_CLIPS.hit], THREE.LoopOnce);
    acts.death = act(asset.clips.full[Q_CLIPS.death], THREE.LoopOnce);
    for (const a of [acts.lower.jumpStart, acts.lower.jumpLand, acts.melee, acts.hit, acts.death]) a.paused = true;   // started on demand

    this.q = {
      scene, mixer, acts, faction, hand: get(Q_BONES.handR), spine: Q_BONES.spine.map(get), hips: get(Q_BONES.hips), bones, asset,
      meleeLen: asset.clips.upper[Q_CLIPS.melee].duration,
    };
    this.bodyH = raw.max.y;
    this.relocate();
    if (this.weaponRig) this.placeWeapon();
  }

  // ---------------------------------------------------------------- actions

  setWeapon(obj, scale = 1.5) { this.armed = !!obj; super.setWeapon(obj, scale * Q_WEAPON.scale); }

  swing() {
    if (!this.q || this.dead) return;
    const a = this.q.acts.melee;
    a.reset(); a.paused = false; a.setEffectiveTimeScale(Q_MOTION.swingSpeed); a.play();
    this.swingT = 0;
  }

  recoil() { /* the standard pack has no firing clip for a rifle: the aim pose holds still (Q.2) */ }

  flinch(frac) {
    if (!this.q || this.dead || frac < 0.02) return;
    const a = this.q.acts.hit;
    a.reset(); a.paused = false; a.play();
    this.hitT = 0;
  }

  die() {
    if (this.dead) return;
    this.dead = true;
    if (!this.q) return;
    const a = this.q.acts.death;
    a.reset(); a.paused = false; a.play();
  }

  revive() {
    this.dead = false;
    this.swingT = this.hitT = -1;
    if (this.q) {
      const { acts } = this.q;
      for (const a of [acts.death, acts.melee, acts.hit]) { a.paused = true; a.reset(); a.setEffectiveWeight(0); }
      this.w.death = 0;
      this.yaw.rotation.y = 0; this.legs = makeLocoState(); this.offset = 0;
    }
    this.relocate();
  }

  relocate() { super.relocate(); this.pos.ok = false; this.air = 'none'; }

  // ---------------------------------------------------------------- per frame

  animate(dt, speed, airborne, motion = null) {
    if (!this.q) { super.animate(dt, speed, airborne, motion); return; }
    this.time += dt;
    const Q = this.q, M = Q_MOTION, g = this.group;

    // --- velocity in the aim frame (from the position when the game moves the group, else the treadmill speed)
    const vel = this.vel;
    if (motion?.real) {
      const x = g.position.x, z = g.position.z;
      let vx = 0, vz = 0;
      if (this.pos.ok && dt > 1e-5) {
        vx = (x - this.pos.x) / dt; vz = (z - this.pos.z) / dt;
        if (Math.hypot(vx, vz) > 60) { vx = 0; vz = 0; }                      // a warp, not a run
      }
      this.pos.x = x; this.pos.z = z; this.pos.ok = true;
      const a = g.rotation.y, f = vx * Math.sin(a) + vz * Math.cos(a), l = vx * Math.cos(a) - vz * Math.sin(a);
      const t = follow(dt, M.velocitySmooth);
      vel.f += (f - vel.f) * t; vel.l += (l - vel.l) * t;
    } else {
      vel.f += (speed - vel.f) * follow(dt, M.velocitySmooth); vel.l += (0 - vel.l) * follow(dt, M.velocitySmooth);
    }
    vel.s = Math.hypot(vel.f, vel.l);
    const moving = vel.s > M.idleBelow;

    // --- which way the legs face (clamped, smoothed), and whether the jog plays backwards (q-locomotion.js)
    const lo0 = locoStep(this.legs, vel.f, vel.l, dt, M);
    this.legs = lo0;
    const reverse = lo0.mode < 0;
    this.reverse = reverse;
    this.offset = lo0.offset;

    // --- air state
    if (airborne && this.air === 'none') { this.air = 'start'; this.airT = 0; const a = Q.acts.lower.jumpStart; a.reset(); a.paused = false; a.play(); }
    if (!airborne && (this.air === 'start' || this.air === 'loop')) { this.air = 'land'; this.airT = 0; const a = Q.acts.lower.jumpLand; a.reset(); a.paused = false; a.play(); }
    this.airT += dt;
    if (this.air === 'start' && this.airT > M.jumpStartTime) this.air = 'loop';
    if (this.air === 'land' && this.airT > M.landTime) this.air = 'none';

    // --- target weights
    const sp = vel.s, at = M.speedAt, rs = this.race.speed;
    const lo = { idle: 0, walk: 0, jog: 0, sprint: 0, jumpStart: 0, jumpLoop: 0, jumpLand: 0 };
    if (this.air !== 'none') lo[this.air === 'start' ? 'jumpStart' : this.air === 'loop' ? 'jumpLoop' : 'jumpLand'] = 1;
    else if (!moving) lo.idle = 1;
    else {
      const c = [0, at.walk, at.jog * rs, at.sprint * rs], ids = ['idle', 'walk', 'jog', 'sprint'];
      if (sp <= c[1]) { const t = clamp(sp / c[1], 0, 1); lo.idle = 1 - t; lo.walk = t; }
      else if (sp <= c[2]) { const t = (sp - c[1]) / (c[2] - c[1]); lo.walk = 1 - t; lo.jog = t; }
      else { const t = clamp((sp - c[2]) / (c[3] - c[2]), 0, 1); lo.jog = 1 - t; lo.sprint = t; }
      void ids;
    }
    const swinging = this.swingT >= 0, hit = this.hitT >= 0;
    const armW = this.armed ? 1 : 0;
    const up = { idle: lo.idle, walk: lo.walk, jog: lo.jog, sprint: lo.sprint, jumpLoop: lo.jumpStart + lo.jumpLoop + lo.jumpLand };
    // aim pose: pitch blends the up / down poses
    this.aimP += (clamp(motion?.pitch || 0, -1.4, 1.4) - this.aimP) * follow(dt, 12);
    const pu = clamp(this.aimP / M.aimPitchBlend, 0, 1), pd = clamp(-this.aimP / M.aimPitchBlend, 0, 1);
    const meleeW = swinging ? clamp(Math.min(this.swingT / M.swingFade, (this.q.meleeLen / M.swingSpeed - this.swingT) / M.swingFade), 0, 1) : 0;
    const hitW = hit ? clamp(Math.min(this.hitT / 0.05, (M.hitTime - this.hitT) / 0.12), 0, 1) * 0.8 : 0;
    const over = Math.max(meleeW, hitW);
    const deathT = this.dead ? 1 : 0;

    const W = this.w, t = follow(dt, 1 / M.fade);
    const set = (key, v, rate = t) => { W[key] = (W[key] ?? v) + (v - (W[key] ?? v)) * rate; return W[key]; };
    const lower = {};
    let sum = 0;
    for (const id of [...LOCO, ...AIR]) { lower[id] = set(`l.${id}`, lo[id]); sum += lower[id]; }
    for (const id of Object.keys(lower)) lower[id] /= sum || 1;
    const upper = {}, uw = {};
    sum = 0;
    for (const id of [...LOCO, 'jumpLoop']) { upper[id] = set(`u.${id}`, up[id] * (1 - armW)); sum += upper[id]; }
    const aimW = set('aim', armW);
    uw.aim = aimW * (1 - pu - pd); uw.aimUp = aimW * pu; uw.aimDown = aimW * pd;
    sum += aimW;
    const norm = 1 / (sum || 1);
    const mix = (1 - over) * (1 - set('death', deathT, follow(dt, 1 / 0.12)));
    const d = W.death;
    const A = Q.acts;
    for (const id of [...LOCO, ...AIR]) A.lower[id].setEffectiveWeight(lower[id] * (1 - d));
    for (const id of [...LOCO, 'jumpLoop']) A.upper[id].setEffectiveWeight(upper[id] * norm * mix);
    for (const id of ['aim', 'aimUp', 'aimDown']) A.aim[id].setEffectiveWeight(uw[id] * norm * mix);
    A.melee.setEffectiveWeight(meleeW * (1 - d) * (meleeW >= hitW ? 1 : 0));
    A.hit.setEffectiveWeight(hitW * (1 - d) * (hitW > meleeW ? 1 : 0));
    A.death.setEffectiveWeight(d);

    // --- clip speeds follow the real ground speed; backwards when moving backwards
    const dir = this.legs.dir;
    A.lower.idle.setEffectiveTimeScale(1); A.upper.idle.setEffectiveTimeScale(1);
    for (const id of ['walk', 'jog', 'sprint']) {
      const ts = clamp(sp / (M.nominal[id] * (id === 'walk' ? 1 : 1)), M.minTime, M.maxTime) * dir;
      A.lower[id].setEffectiveTimeScale(ts); A.upper[id].setEffectiveTimeScale(ts);
    }

    if (swinging) { this.swingT += dt; if (this.swingT > this.q.meleeLen / M.swingSpeed) { this.swingT = -1; A.melee.paused = true; } }
    if (hit) { this.hitT += dt; if (this.hitT > M.hitTime) { this.hitT = -1; A.hit.paused = true; } }

    Q.mixer.update(dt);

    // --- legs turn toward the travel direction, the chest takes it back so the weapon keeps aiming where the player looks
    this.yaw.rotation.y = this.dead ? 0 : this.offset;
    if (!this.dead && Math.abs(this.offset) > 0.01) {
      this.yaw.updateMatrixWorld(true);
      const tw = torsoTwist(this.offset, M.chestShare);
      Q.spine.forEach((b, i) => b && yawBone(b, tw[i]));
    }

    this.placeWeapon();
  }

  /** The rifle in the right hand: at the hand bone, pointing where the player aims (the aim pose holds the arms there). */
  placeWeapon() {
    const rig = this.weaponRig;
    if (!this.q) { super.placeWeapon(); return; }
    if (!rig) return;
    this.group.updateMatrixWorld(true);
    this.q.hand.getWorldPosition(_v);
    this.group.worldToLocal(_v);
    const o = Q_WEAPON.offset, p = this.aimP;
    rig.position.set(_v.x + o[0], _v.y + o[1] * Math.cos(p) + o[2] * Math.sin(p), _v.z + o[2] * Math.cos(p) - o[1] * Math.sin(p));
    rig.rotation.set(this.dead ? 0 : p, Math.PI, 0);
  }

  dispose() {
    this.q?.mixer.stopAllAction();
    if (this.q) this.q.mixer.uncacheRoot(this.q.scene);
    super.dispose();
  }
}
