// Track Q: the soldier on the Quaternius humanoid rig with Universal Animation Library clips and procedural sci-fi armour. Since Q.2
// it is the DEFAULT body of every soldier (all four races, own body, remote players, bots, race picker); `?oldchar` or
// `starfall.qchar` = 0 in localStorage brings back the old MakeHuman model, and the game falls back to it by itself when the
// Quaternius files do not load.
//
// QCharacter extends Character, so game.js, the race picker and the capture tools keep the same API (animate, setWeapon, swing,
// flinch, die, revive, relocate, group, height, ...). Until the Quaternius model has loaded it simply is the old character.
// The locomotion state comes from the same inputs Character gets: the position and aim of `group` (the game passes
// motion.real) or the treadmill `speed` (the race picker), plus `airborne` and the action calls.
//
// Layers (the clips are retargeted onto the base character's rig once at load, see retargetClips): the legs play idle / walk / jog /
// sprint / jump clips blended by speed, turn toward the travel direction (strafe) or play backwards (back-pedal), and step round
// when the aim turns on the spot; the upper body plays the rifle aim pose (pitch blended), the sword stance when a blade or hammer is
// held, or the locomotion clips when unarmed. On top: the melee swing clip (the weapon is locked to the right hand bone), the M.3d
// action layer (action-anim.js: recoil, flinch, swing lean) as bone rotations about the character's own axes, and the hit clip for
// hard hits. Death plays the whole-body clip, turned so the body falls away from the attacker.

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Character } from './character.js';
import { loadRaceModel } from './humanmodel.js';
import { isMelee } from '../../shared/game/melee-data.js';
import { FLINCH } from './action-anim-data.js';
import { deathParams } from './action-anim.js';
import { loadGait } from './gait-look.js';
import { getRace } from '../../shared/races.js';
import { Q_MODEL, Q_LOOKS, Q_BODIES, Q_HAIR, Q_CLIPS, Q_MOTION, Q_BONES, Q_WEAPON, Q_RETARGET, Q_RETARGET_ROOT, Q_LOOK_BY_RACE, Q_SKIN_BONES, Q_FACTIONS, Q_RACE_SHAPE, Q_GAIT, Q_ACTION, Q_DEATH, Q_LOD } from './q-character-data.js';
import { Q_ACCENT, Q_ARMOUR_STYLES, pickLook, lookPrefs } from './q-race-data.js';
import { makeLocoState, locoStep, torsoTwist } from './q-locomotion.js';
import { makeTwister, releaseTwist, applyRots } from './q-twist.js';
import { san, armourDetail } from './q-armour.js';
import { moulded } from './surface-detail.js';
import { wearGear, helmIsOpen } from './gear-sockets.js';

// ------------------------------------------------------------------ the switch

const Q_DEFAULT_LOOK = 'terran';

let qFailed = false;   // set when the Quaternius files could not be loaded: every body made after that is the old one

/** Is the Quaternius soldier in use? Yes by default; `?oldchar` or localStorage `starfall.qchar` = 0 (or false) turns it off. */
export function qcharEnabled() {
  if (qFailed) return false;
  try {
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
    if (q?.has('oldchar')) return false;
    if (q?.has('qchar')) return true;
    const v = globalThis.localStorage?.getItem('starfall.qchar');
    return !(v === '0' || v === 'false');
  } catch { return true; }
}
export function setQchar(on) { try { globalThis.localStorage?.setItem('starfall.qchar', on ? '1' : '0'); } catch { /* private mode */ } }
/** Your own soldier's picker choices (Q.4): body 'auto' | 'male' | 'female', helm 'auto' | 'open' | 'closed'. Others see it too (join `look`, Q.4b) unless it is 'auto'. */
export function qPrefs() {
  try { return { body: globalThis.localStorage?.getItem('starfall.qbody') || 'auto', helm: globalThis.localStorage?.getItem('starfall.qhelm') || 'auto' }; } catch { return { body: 'auto', helm: 'auto' }; }
}
export function setQPref(key, value) { try { globalThis.localStorage?.setItem(`starfall.q${key}`, value); } catch { /* private mode */ } }
/** True once the Quaternius assets failed to load (the old model is used from then on). */
export const qcharFailed = () => qFailed;

/** The game's one place that makes a body: the Quaternius soldier for every race unless the old model is asked for (or the files failed). */
export function makeCharacter(race, color, name, opts = {}) {
  const useQ = (opts.q ?? qcharEnabled()) && !qFailed;
  return useQ && Q_LOOK_BY_RACE[getRace(race).id] ? new QCharacter(race, color, name, opts) : new Character(race, color, name, opts);
}

// ------------------------------------------------------------------ loading (once)

const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
const texLoader = new THREE.TextureLoader();
const once = (cache, key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
const caches = { clips: new Map(), body: new Map(), look: new Map(), tex: new Map(), hair: new Map(), mat: new Map() };
const loadGlb = (file) => gltfLoader.loadAsync(file.startsWith('/') ? file : Q_MODEL.base + file);
const loadTex = (file) => once(caches.tex, file, () => texLoader.loadAsync(Q_MODEL.base + file).then((t) => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }));

const suitMats = new Map();
function suitMaterial(faction) {
  const worn = armourDetail.on, key = `${faction}${worn ? '/worn' : ''}`;
  if (!suitMats.has(key)) {
    const F = Q_FACTIONS[faction], look = { roughness: 0.72, metalness: 0.15 };
    suitMats.set(key, worn ? moulded(new MeshStandardNodeMaterial(), { base: F.suit, rough: look.roughness, metalness: look.metalness, cloth: true })
      : new THREE.MeshStandardMaterial({ color: F.suit, ...look }));
  }
  return suitMats.get(key);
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
  const arms = Q_BONES.arms, node = (n) => n.slice(0, n.lastIndexOf('.'));
  const clips = { lower: {}, upper: {}, full: {}, arms: {}, spine: {} };
  for (const [name, clip] of Object.entries(retargeted)) {
    clips.full[name] = clip;
    clips.lower[name] = split(clip, (n) => lower.test(n));
    clips.upper[name] = split(clip, (n) => !lower.test(n));
    clips.arms[name] = new THREE.AnimationClip(name, clip.duration, clip.tracks.filter((t) => arms.test(node(t.name))));
    clips.spine[name] = new THREE.AnimationClip(name, clip.duration, clip.tracks.filter((t) => !lower.test(node(t.name)) && !arms.test(node(t.name))));
  }
  return clips;
}

/** The body key ('male' | 'female') of a body or of a Q_LOOKS id (older callers pass 'terran'). */
const bodyKeyOf = (id) => (Q_BODIES[id] ? id : Q_LOOKS[id]?.body || 'male');

/**
 * A body (male or female) in rest pose with the retargeted clips and numbers about it. Cached per body. Skin, hair and armour are per
 * soldier (see installQ and q-race-data.js pickLook): the asset only holds what every soldier of that body shares.
 */
export function loadQ(id = Q_DEFAULT_LOOK) {
  const bodyKey = bodyKeyOf(id);
  return once(caches.look, bodyKey, async () => {
    try {
      const def = Q_BODIES[bodyKey];
      const [src, bodyGltf, skinTex] = await Promise.all([
        once(caches.clips, 'src', () => loadGlb(Q_MODEL.clips)),
        once(caches.body, bodyKey, () => loadGlb(def.glb)),
        Promise.all([loadTex(def.skin.light), loadTex(def.skin.dark)]),   // both skins: a soldier picks one when it is built
      ]);
      const scene = SkeletonUtils.clone(bodyGltf.scene);
      scene.name = `q-${bodyKey}`;
      const skinned = [];
      scene.traverse((o) => {
        if (!o.isSkinnedMesh) return;
        skinned.push(o);
        o.frustumCulled = false; o.castShadow = true;
        if (!Array.isArray(o.material)) o.material = o.material.clone();
        if (/Superhero|Body/i.test(o.material.name)) { o.material.map = skinTex[0]; o.userData.qrole = 'body'; splitSuit(o); o.material = [o.material, suitMaterial('aurex')]; }
        else if (/Hair/i.test(o.material.name)) o.userData.qrole = 'brow';
        else o.userData.qrole = 'eyes';
        (Array.isArray(o.material) ? o.material[0] : o.material).side = THREE.FrontSide;
      });
      scene.updateMatrixWorld(true);
      const names = Object.values(Q_CLIPS);
      const retargeted = retargetClips(src.scene, src.animations, scene, names);
      const clips = splitClips(retargeted);
      let tris = 0; scene.traverse((o) => { if (o.isMesh) tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
      return { scene, clips, skinned, bodyKey, tris, skinTex: { light: skinTex[0], dark: skinTex[1] }, names: src.animations.map((a) => a.name), srcScene: src.scene, srcClips: src.animations };
    } catch (err) { qFailed = true; console.warn('Quaternius character unavailable, using the old model.', err); return null; }
  });
}

/** A hair mesh set (the glb scene, authored in world space on the T-posed body); null for no hair. Cached. */
const loadHair = (key) => (key ? once(caches.hair, key, () => loadGlb(Q_HAIR[key]).catch(() => null)) : Promise.resolve(null));

/** Per-look materials, shared by every soldier with the same look (the body mesh is not cloned, only its material). */
function bodyMaterial(asset, look, faction) {
  const glow = look.glow ? `${faction}:${look.glow.intensity}` : '-';
  const key = `body|${asset.bodyKey}|${look.skin}|${look.tint}|${glow}`;
  return once(caches.mat, key, () => {
    const base = asset.skinned.find((o) => o.userData.qrole === 'body').material[0].clone();
    base.map = asset.skinTex[look.skin];
    if (look.tint) base.color.set(look.tint);
    if (look.glow) { base.emissive = new THREE.Color(Q_ACCENT[faction]?.light || '#6fe3ff'); base.emissiveMap = base.map; base.emissiveIntensity = look.glow.intensity; }
    return base;
  });
}
function tintedMaterial(src, tint, key) {
  return once(caches.mat, `${key}|${tint}`, () => { const m = src.clone(); m.color.set(tint); return m; });
}

// ------------------------------------------------------------------ helpers

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const follow = (dt, rate) => 1 - Math.exp(-rate * dt);
const lerp = (a, b, t) => a + (b - a) * t;
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _v = new THREE.Vector3(), _p = new THREE.Vector3();
const _gq = new THREE.Quaternion(), _hq = new THREE.Quaternion(), _tq = new THREE.Quaternion(), _rq = new THREE.Quaternion();
const _X = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0), _Z = new THREE.Vector3();
const _eu = new THREE.Euler();
const _PI_Y = new THREE.Quaternion().setFromAxisAngle(_Y, Math.PI);

const LOCO = ['idle', 'walk', 'jog', 'sprint'];
const AIR = ['jumpStart', 'jumpLoop', 'jumpLand'];
const AIMS = ['aim', 'aimUp', 'aimDown'];
// Bones the action layer and the chest counter-twist drive each frame (parents first): see applyRots in q-twist.js.
const DRIVEN = ['spine0', 'spine1', 'spine2', 'neck', 'head', 'armL', 'armR'];
const zeroPose = () => ({ lean: 0, sway: 0, chestYaw: 0, headPitch: 0, arms: [{ shoulder: 0, elbow: 0 }, { shoulder: 0, elbow: 0 }] });

// ------------------------------------------------------------------ the character

export class QCharacter extends Character {
  constructor(race, color, name, opts = {}) {
    super(race, color, name, { ...opts, skipModel: true });
    this.q = null;
    this.dead = false;
    this.armed = false; this.meleeHeld = false;
    this.pos = { x: 0, z: 0, ok: false };
    this.vel = { f: 0, l: 0, s: 0 };
    this.offset = 0; this.reverse = false; this.legs = makeLocoState();
    this.aimYaw = 0; this.aimOk = false;
    this.aimP = 0;
    this.air = 'none'; this.airT = 0;
    this.w = {};            // smoothed layer weights
    this.hitT = -1; this.hitAmp = 0;
    this.deathYaw = 0;
    this.zero = zeroPose();
    this.gaitCadence = (Q_GAIT[this.gaitLook] || Q_GAIT.sprinter).cadence;
    // Q.4: this soldier's look is picked from the race by a seed (the player id; bots and remote players look the same on every screen).
    // `opts.mine` takes the picker's body and helm choices; `opts.prefs` forces them (the picker preview).
    this.qlook = pickLook(getRace(race).id, opts.seed ?? `${race}:preview`, opts.prefs || lookPrefs(opts.look) || (opts.mine ? qPrefs() : {}));   // Q.4b: a look chosen by the player (roster) wins over the seeded pick
    this.lookId = this.qlook.body;
    this.worn = opts.worn !== undefined ? opts.worn : null;
    Promise.all([loadQ(this.lookId), loadHair(this.qlook.hair)]).then(([asset, hair]) => {
      if (this.disposed) return;
      if (asset) this.installQ(asset, hair);
      else loadRaceModel(this.race.id).then((gltf) => { if (gltf && !this.disposed) this.useModel(gltf); });   // the files failed: the old body
    });
  }

  /** Level of detail: far soldiers drop the eyes, brows and the small armour parts (Q_LOD). */
  setLod(tier) {
    super.setLod(tier);
    if (!this.q || this.qLod === tier) return;
    this.qLod = tier;
    const hide = Q_LOD[Math.min(tier, Q_LOD.length - 1)] || [];
    const headWorn = this.worn?.head;
    const hairBlocked = this.worn !== null ? !!(headWorn && headWorn.f && !helmIsOpen(headWorn.f, this.q.look)) : !this.qlook.open;
    this.q.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData.qrole === 'hair' && hairBlocked) { o.visible = false; return; }
      if (['eyes', 'brow', 'hair'].includes(o.userData.qrole) || o.name.startsWith('armour-')) {
        o.visible = !(hide.includes(o.userData.qrole) || hide.includes(o.name));
      }
    });
  }

  /** G.4: update the character's worn armor pieces (`{ head?: { f, t }, ... }` or `{}` for bodysuit). */
  setGear(worn) {
    this.worn = worn ? { ...worn } : {};
    if (!this.q) return;
    wearGear(this.q.scene, this.q.look, this.q.template, this.worn);
    const tier = this.qLod ?? 0;
    this.qLod = -1;
    this.setLod(tier);
  }

  /** The old model finished loading: ignore it once the Quaternius body is in. */
  useModel(gltf) { if (!this.q) super.useModel(gltf); }

  installQ(asset, hairGltf = null) {
    // remove the placeholder
    this.group.remove(this.root);
    if (this.hbody) { this.group.remove(this.hbody); this.model?.dispose?.(); this.model = null; this.look = null; }
    const faction = this.faction || 'aurex';
    const L = this.qlook;
    const gearLook = { bodyKey: asset.bodyKey, faction, style: L.style, helm: L.helm, open: L.open, race: this.race.id };

    const scene = SkeletonUtils.clone(asset.scene);
    const tint = new THREE.Color(L.hairTint);
    scene.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      o.frustumCulled = false;
      if (o.userData.qrole === 'body') o.material = [bodyMaterial(asset, L, faction), suitMaterial(faction)];
      else if (o.userData.qrole === 'brow') o.material = tintedMaterial(o.material, `#${tint.getHexString()}`, `brow|${asset.bodyKey}`);
    });
    const bones = new Map();
    scene.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
    const get = (n) => bones.get(san(n));
    if (hairGltf) {   // attached first so wearGear can show/hide it depending on whether a closed helm is worn
      const head = scene.getObjectByName(Q_BONES.head);
      hairGltf.scene.updateMatrixWorld(true);
      hairGltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        const h = o.clone();
        h.material = tintedMaterial(o.material, `#${tint.getHexString()}`, `hair|${L.hair}`);
        h.userData.qrole = 'hair'; h.name = 'q-hair'; h.castShadow = true;
        h.visible = !!L.open;
        head.attach(h);   // the hair file is authored in world space on the T-posed body: keep that placement
      });
    }
    wearGear(scene, gearLook, asset.scene, this.worn);

    // Per-race proportions on the shared body (data: Q_RACE_SHAPE): bone scales. Children inherit a bone's scale, so each bone below carries
    // the ratio to its parent's. The feet are put back on the ground afterwards from the measured body (see `raw` below).
    const S = { ...Q_RACE_SHAPE.terran, ...(Q_RACE_SHAPE[this.race.id] || {}) };
    for (const side of ['l', 'r']) {
      get(`thigh_${side}`)?.scale.setScalar(S.legs);
      get(`calf_${side}`)?.scale.setScalar(S.calf);
      get(`foot_${side}`)?.scale.setScalar(S.foot / (S.legs * S.calf));
      get(`clavicle_${side}`)?.scale.setScalar(S.clav);
      get(`upperarm_${side}`)?.scale.setScalar(S.arms / S.clav);
      get(`hand_${side}`)?.scale.setScalar(S.hand / S.arms);
    }
    get(Q_BONES.neck)?.scale.setScalar(S.neck);
    get(Q_BONES.head)?.scale.setScalar(S.head / S.neck);
    const shape = S;

    this.yaw = new THREE.Group();            // legs turn here, toward the direction of travel
    this.yaw.add(scene);
    this.hbody = new THREE.Group();
    this.hbody.add(this.yaw);
    const raw = new THREE.Box3();
    scene.updateMatrixWorld(true);
    scene.traverse((o) => { if (o.userData.qrole === 'body') { o.computeBoundingBox(); raw.union(new THREE.Box3().setFromObject(o)); } });   // the body only: helmet and hair do not set the height
    scene.position.y -= raw.min.y; raw.max.y -= raw.min.y; raw.min.y = 0;   // stretched legs or bigger feet: the soles are on the ground
    const k = (getRace(this.race.id).height / (raw.max.y + 0.02)) * 0.98;
    this.hbody.scale.set(k * shape.w, k, k * shape.w);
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
    for (const id of AIMS) acts.aim[id] = act(asset.clips.upper[Q_CLIPS[id]]);
    acts.spine = {};   // torso, neck and head of the locomotion clips, for a soldier who holds a blade (the sword clips only move the arms)
    for (const id of [...LOCO, 'jumpLoop']) acts.spine[id] = act(asset.clips.spine[Q_CLIPS[id]]);
    acts.stance = act(asset.clips.arms[Q_CLIPS.meleeIdle]);
    acts.melee = act(asset.clips.arms[Q_CLIPS[Q_ACTION.swingClip]], THREE.LoopOnce);
    acts.hit = act(asset.clips.upper[Q_CLIPS.hit], THREE.LoopOnce);
    acts.death = act(asset.clips.full[Q_CLIPS.death], THREE.LoopOnce);
    for (const a of [acts.lower.jumpStart, acts.lower.jumpLand, acts.melee, acts.hit, acts.death]) a.paused = true;   // started on demand; melee, hit and death are timed by hand

    this.q = {
      twist: makeTwister(), scene, mixer, acts, faction, hand: get(Q_BONES.handR), spine: Q_BONES.spine.map(get), hips: get(Q_BONES.hips), bones, asset,
      look: gearLook, template: asset.scene,
      driven: [...Q_BONES.spine.map(get), get(Q_BONES.neck), get(Q_BONES.head), get('upperarm_l'), get('upperarm_r')],
      meleeLen: asset.clips.arms[Q_CLIPS[Q_ACTION.swingClip]].duration,
      hitLen: asset.clips.upper[Q_CLIPS.hit].duration,
      deathLen: asset.clips.full[Q_CLIPS.death].duration,
      grip: null,
    };
    this.bodyH = raw.max.y;
    this.calibrateGrip();
    this.relocate();
    if (this.weaponRig) this.placeWeapon();
  }

  /**
   * Head and neck as fractions of the race's height (for the head-hit check: the match counts a hit above `0.8 * race.height` as a head
   * hit): the head bone's vertices (skin) give the chin and the crown in the rest pose. Used by tools and tests.
   */
  measureHead() {
    let b = null;
    this.q.scene.traverse((o) => { if (!b && o.isSkinnedMesh && o.userData.qrole === 'body') b = o; });
    const names = b.skeleton.bones.map((x) => x.name), hi = names.indexOf(Q_BONES.head), ni = names.indexOf(Q_BONES.neck);
    const pos = b.geometry.attributes.position, si = b.geometry.attributes.skinIndex, sw = b.geometry.attributes.skinWeight;
    this.group.updateMatrixWorld(true);
    b.skeleton.update();
    const y0 = this.group.getWorldPosition(_p).y;
    let min = Infinity, max = -Infinity, nmin = Infinity;
    for (let i = 0; i < pos.count; i++) {
      let best = 0, bw = -1;
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
      if (best !== hi && best !== ni) continue;
      const y = b.getVertexPosition(i, _v).applyMatrix4(b.matrixWorld).y - y0;
      if (best === hi) { min = Math.min(min, y); max = Math.max(max, y); } else nmin = Math.min(nmin, y);
    }
    const H = this.race.height;
    return { chin: min / H, crown: max / H, neckBase: nmin / H, height: this.height / H };
  }

  /**
   * Where the weapon sits in the right hand, measured once in the rifle aim pose: the hand bone's rotation (and the grip offset)
   * relative to the aim frame, so a weapon that is locked to the hand (melee swings, the sword stance) looks the way the rifle
   * does in the aim pose, whatever the hand does.
   */
  calibrateGrip() {
    const Q = this.q, A = Q.acts;
    for (const a of Object.values(A.lower)) a.setEffectiveWeight(0);
    for (const a of Object.values(A.upper)) a.setEffectiveWeight(0);
    for (const a of [A.melee, A.hit, A.death, A.stance, ...Object.values(A.spine)]) a.setEffectiveWeight(0);
    for (const id of AIMS) A.aim[id].setEffectiveWeight(id === 'aim' ? 1 : 0);
    Q.mixer.update(0);
    this.group.updateMatrixWorld(true);
    this.group.getWorldQuaternion(_gq);
    Q.hand.getWorldQuaternion(_hq);
    const hl = _gq.clone().invert().multiply(_hq);                       // hand rotation in the aim frame
    const inv = hl.clone().invert();
    const o = Q_WEAPON.offset;
    Q.grip = { q: inv.clone().multiply(_PI_Y), off: new THREE.Vector3(o[0], o[1], o[2]).applyQuaternion(inv) };
    for (const id of AIMS) A.aim[id].setEffectiveWeight(0);
  }

  // ---------------------------------------------------------------- actions

  setWeapon(obj, scale = 1.5) {
    const id = obj?.userData?.weapon;
    this.armed = !!obj;
    this.meleeHeld = !!obj && (id ? isMelee(id) : /^melee:/.test(obj.name || ''));
    super.setWeapon(obj, scale * Q_WEAPON.scale);
  }

  /** A melee swing: the M.3d layer times it (the weapon's attack interval, style, special) and the sword clip is played over that time. */
  swing(w, special = null) {
    super.swing(w, special);
    if (this.q && !this.dead) { const a = this.q.acts.melee; a.paused = true; a.time = 0; }
  }

  flinch(frac, from = null) {
    super.flinch(frac, from);
    if (!this.q || this.dead || frac < Q_ACTION.hitClipFrom) return;
    const amp = clamp(frac / FLINCH.full, 0.3, 1) * Q_ACTION.hitClipMax;
    if (this.hitT >= 0 && this.hitAmp >= amp && this.hitT < Q_ACTION.hitClipTime * 0.5) return;
    this.hitT = 0; this.hitAmp = amp;
  }

  die(from = null) {
    if (this.dead) return;
    super.die(from);                       // the M.3d layer: fall direction and race timings
    this.dead = true;
    this.hitT = -1;
    const d = this.act.fallDir, c = Q_DEATH.clipFall;
    // turn the whole body so that the clip's fall (backwards) points the way the layer says
    this.deathYaw = Math.atan2(-d[0], -d[1]) - Math.atan2(-c[0], -c[1]);
    if (this.q) { const a = this.q.acts.death; a.paused = true; a.time = 0; }
  }

  revive() {
    this.dead = false;
    this.hitT = -1;
    super.revive();
    if (this.q) {
      const { acts } = this.q;
      for (const a of [acts.death, acts.melee, acts.hit]) { a.paused = true; a.time = 0; a.setEffectiveWeight(0); }
      this.w.death = 0;
      this.yaw.rotation.y = 0;
    }
    this.legs = makeLocoState(); this.offset = 0;
  }

  relocate() {
    super.relocate();
    if (!this.pos) return;
    this.pos.ok = false; this.aimOk = false; this.air = 'none';
    this.legs = makeLocoState(); this.offset = 0;
    if (this.yaw && !this.dead) this.yaw.rotation.y = 0;
  }

  // ---------------------------------------------------------------- per frame

  animate(dt, speed, airborne, motion = null) {
    if (!this.q) { super.animate(dt, speed, airborne, motion); return; }
    this.time += dt;
    const Q = this.q, M = Q_MOTION, g = this.group, A = Q.acts, act = this.act;
    act.update(dt);                                  // M.3d: swing, recoil spring, flinch envelope, death clock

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

    // --- which way the legs face (clamped, smoothed), whether the jog plays backwards, and turn-in-place (q-locomotion.js)
    const aim = g.rotation.y;
    const dAim = this.aimOk && !this.dead ? wrapPi(aim - this.aimYaw) : 0;
    this.aimYaw = aim; this.aimOk = true;
    const lo0 = locoStep(this.legs, vel.f, vel.l, dt, M, dAim);
    this.legs = lo0;
    const reverse = lo0.mode < 0;
    this.reverse = reverse;
    this.offset = lo0.offset;

    // --- air state
    if (airborne && this.air === 'none') { this.air = 'start'; this.airT = 0; const a = A.lower.jumpStart; a.reset(); a.paused = false; a.play(); }
    if (!airborne && (this.air === 'start' || this.air === 'loop')) { this.air = 'land'; this.airT = 0; const a = A.lower.jumpLand; a.reset(); a.paused = false; a.play(); }
    this.airT += dt;
    if (this.air === 'start' && this.airT > M.jumpStartTime) this.air = 'loop';
    if (this.air === 'land' && this.airT > M.landTime) this.air = 'none';

    // --- target weights
    const sp = vel.s, at = M.speedAt, rs = this.race.speed;
    const lo = { idle: 0, walk: 0, jog: 0, sprint: 0, jumpStart: 0, jumpLoop: 0, jumpLand: 0 };
    if (this.air !== 'none') lo[this.air === 'start' ? 'jumpStart' : this.air === 'loop' ? 'jumpLoop' : 'jumpLand'] = 1;
    else if (!moving) {
      const tw = lo0.turning ? M.turnStepWeight : 0;   // the feet step round to the aim: the walk clip comes in
      lo.idle = 1 - tw; lo.walk = tw;
    } else {
      const c = [0, at.walk, at.jog * rs, at.sprint * rs];
      if (sp <= c[1]) { const t = clamp(sp / c[1], 0, 1); lo.idle = 1 - t; lo.walk = t; }
      else if (sp <= c[2]) { const t = (sp - c[1]) / (c[2] - c[1]); lo.walk = 1 - t; lo.jog = t; }
      else { const t = clamp((sp - c[2]) / (c[3] - c[2]), 0, 1); lo.jog = 1 - t; lo.sprint = t; }
    }
    const sw = act.sw, hit = this.hitT >= 0;
    const stanceRifle = this.armed && !this.meleeHeld ? 1 : 0, stanceMelee = this.meleeHeld ? 1 : 0, stanceNone = 1 - stanceRifle - stanceMelee;
    const up = { idle: lo.idle, walk: lo.walk, jog: lo.jog, sprint: lo.sprint, jumpLoop: lo.jumpStart + lo.jumpLoop + lo.jumpLand };
    // aim pose: pitch blends the up / down poses
    this.aimP += (clamp(motion?.pitch || 0, -1.4, 1.4) - this.aimP) * follow(dt, 12);
    const pu = clamp(this.aimP / M.aimPitchBlend, 0, 1), pd = clamp(-this.aimP / M.aimPitchBlend, 0, 1);
    const swingU = sw ? sw.t / sw.dur : 0;
    const fadeU = Q_ACTION.swingFade / (sw ? sw.dur : 1);
    const meleeW = sw && !this.dead ? clamp(Math.min(swingU / fadeU, (1 - swingU) / fadeU), 0, 1) : 0;
    const hitU = hit ? this.hitT / Q_ACTION.hitClipTime : 0;
    const hitW = hit ? clamp(Math.min(this.hitT / 0.05, (1 - hitU) / 0.4), 0, 1) * this.hitAmp : 0;
    const over = Math.max(meleeW, hitW);
    const deathGo = this.dead && act.dt >= (act.P?.delay ?? 0) ? 1 : 0;

    const W = this.w, t = follow(dt, 1 / M.fade);
    const set = (key, v, rate = t) => { W[key] = (W[key] ?? v) + (v - (W[key] ?? v)) * rate; return W[key]; };
    const lower = {};
    let sum = 0;
    for (const id of [...LOCO, ...AIR]) { lower[id] = set(`l.${id}`, lo[id]); sum += lower[id]; }
    for (const id of Object.keys(lower)) lower[id] /= sum || 1;
    const upper = {}, uw = {};
    sum = 0;
    for (const id of [...LOCO, 'jumpLoop']) { upper[id] = set(`u.${id}`, up[id] * stanceNone); sum += upper[id]; }
    const aimW = set('aim', stanceRifle), stW = set('stance', stanceMelee);
    const spineW = {};
    for (const id of [...LOCO, 'jumpLoop']) spineW[id] = set(`s.${id}`, up[id] * stanceMelee);
    uw.aim = aimW * (1 - pu - pd); uw.aimUp = aimW * pu; uw.aimDown = aimW * pd;
    sum += aimW + stW;
    const norm = 1 / (sum || 1);
    const d = set('death', deathGo, follow(dt, 1 / Q_DEATH.fadeIn));
    const mix = (1 - over) * (1 - d);
    for (const id of [...LOCO, ...AIR]) A.lower[id].setEffectiveWeight(lower[id] * (1 - d));
    for (const id of [...LOCO, 'jumpLoop']) A.upper[id].setEffectiveWeight(upper[id] * norm * mix);
    for (const id of AIMS) A.aim[id].setEffectiveWeight(uw[id] * norm * mix);
    A.stance.setEffectiveWeight(stW * norm * mix);
    const hitOnly = hitW > meleeW ? hitW : 0;
    let ssum = 0;
    for (const id in spineW) ssum += spineW[id];
    for (const id in spineW) A.spine[id].setEffectiveWeight(spineW[id] / (ssum || 1) * Math.min(1, stW) * (1 - hitOnly) * (1 - d));
    A.melee.setEffectiveWeight(meleeW * (1 - d) * (meleeW >= hitW ? 1 : 0));
    A.hit.setEffectiveWeight(hitW * (1 - d) * (hitW > meleeW ? 1 : 0));
    A.death.setEffectiveWeight(d);

    // --- clip speeds follow the real ground speed (data: nominal); backwards when moving backwards; the feet step round when turning
    const dir = this.legs.dir, cad = this.gaitCadence;
    A.lower.idle.setEffectiveTimeScale(1); A.upper.idle.setEffectiveTimeScale(1); A.spine.idle.setEffectiveTimeScale(1);
    for (const id of ['walk', 'jog', 'sprint']) {
      const stepping = !moving && lo0.turning;
      const ts = (stepping ? 1 : clamp(sp / M.nominal[id], M.time[id][0], M.time[id][1]) * cad) * dir;
      A.lower[id].setEffectiveTimeScale(ts); A.upper[id].setEffectiveTimeScale(ts); A.spine[id].setEffectiveTimeScale(ts);
    }
    // the swing clip is played over the swing's own time; the hit clip over its own
    if (sw) { const s0 = Q_ACTION.span[0], s1 = Q_ACTION.span[1]; A.melee.time = lerp(s0, s1, clamp(swingU, 0, 1)) * Q.meleeLen; }
    if (hit) { this.hitT += dt; A.hit.time = Math.min(Q.hitLen * 0.999, this.hitT / Q_ACTION.hitClipTime * Q.hitLen * 0.6); if (this.hitT > Q_ACTION.hitClipTime) this.hitT = -1; }
    if (this.dead) {
      const P = act.P || deathParams(this.race.id);
      A.death.time = clamp((act.dt - P.delay) / (Q_DEATH.fit * (P.buckle + P.fall)), 0, 1) * Q.deathLen;
    }

    // undo last frame's bone twists first: the mixer does not rewrite a bone on every frame (zero-weight layers, paused actions),
    // so a rotation applied on top of the bone would pile up frame after frame (the spin seen in play)
    releaseTwist(Q.twist, Q.driven);
    Q.mixer.update(dt);

    // --- legs turn toward the travel direction, the chest takes it back so the weapon keeps aiming where the player looks;
    // the M.3d layer (recoil, flinch, swing lean) adds its bone rotations on the same bones
    this.yaw.rotation.y = this.dead ? this.deathYaw : this.offset;
    this.yaw.updateMatrixWorld(true);
    applyRots(Q.twist, Q.driven, this.dead ? null : this.actionRots());

    this.placeWeapon();
  }

  /** World-space rotations for the driven bones: the chest counter-twist plus the action layer (null when nothing is going on). */
  actionRots() {
    const Q = this.q, M = Q_MOTION, act = this.act, off = this.offset;
    const twisting = Math.abs(off) > 0.01;
    const z = this.zero;
    z.lean = z.sway = z.chestYaw = z.headPitch = 0;
    for (const a of z.arms) a.shoulder = a.elbow = 0;
    const acting = act.active;
    if (acting) act.apply(z);
    if (!twisting && !acting) return null;
    const swinging = !!act.sw;
    const sc = swinging ? Q_ACTION.swing : 1;
    // the character's own axes (x its left, z forward), from the group's aim
    this.group.getWorldQuaternion(_gq);
    _X.set(1, 0, 0).applyQuaternion(_gq); _Z.set(0, 0, 1).applyQuaternion(_gq);
    const tw = twisting ? torsoTwist(off, M.chestShare) : [0, 0, 0];
    const out = this.rots || (this.rots = DRIVEN.map(() => new THREE.Quaternion()));
    const on = DRIVEN.map(() => false);
    const add = (i, axis, ang) => { if (Math.abs(ang) < 1e-5) return; out[i].premultiply(_tq.setFromAxisAngle(axis, ang)); on[i] = true; };
    out.forEach((q) => q.identity());
    for (let i = 0; i < 3; i++) {
      add(i, _Y, tw[i] + z.chestYaw * sc * Q_ACTION.yaw[i]);
      add(i, _X, z.lean * sc * Q_ACTION.lean[i]);
      add(i, _Z, z.sway * sc / 3);
    }
    add(3, _X, z.headPitch * sc * Q_ACTION.neck);
    add(4, _X, z.headPitch * sc * (1 - Q_ACTION.neck));
    const R = swinging ? 0 : z.arms[1].shoulder, Lf = swinging ? 0 : z.arms[0].shoulder;   // the sword clip owns the arms while it plays
    add(5, _X, (Lf * Q_ACTION.flinchArm + R * (1 - Q_ACTION.flinchArm)) * Q_ACTION.arm);   // the support hand follows the rifle
    add(6, _X, R * Q_ACTION.arm);
    return out.map((q, i) => (on[i] ? q : null));
  }

  /** The weapon in the right hand: the rifle points where the player aims; a blade or hammer is locked to the hand bone. */
  placeWeapon() {
    const rig = this.weaponRig;
    if (!this.q) { super.placeWeapon(); return; }
    if (!rig) return;
    const Q = this.q;
    this.group.updateMatrixWorld(true);
    Q.hand.getWorldPosition(_v);
    this.group.worldToLocal(_v);
    if (this.meleeHeld && Q.grip && !this.dead) {
      // locked to the hand: its rotation in the group frame, then the grip measured in the aim pose
      this.group.getWorldQuaternion(_gq);
      Q.hand.getWorldQuaternion(_hq);
      _hq.premultiply(_gq.invert());
      _p.copy(Q.grip.off).applyQuaternion(_hq);
      rig.position.set(_v.x + _p.x, _v.y + _p.y, _v.z + _p.z);
      rig.quaternion.copy(_hq).multiply(Q.grip.q).multiply(_tq.setFromEuler(_eu.set(...Q_WEAPON.meleeTurn)));
      return;
    }
    const o = Q_WEAPON.offset, p = this.aimP;
    rig.position.set(_v.x + o[0], _v.y + o[1] * Math.cos(p) + o[2] * Math.sin(p), _v.z + o[2] * Math.cos(p) - o[1] * Math.sin(p));
    rig.rotation.set(this.dead ? 0 : p + this.act.weaponPitch(), Math.PI, 0);
  }

  dispose() {
    this.q?.mixer.stopAllAction();
    if (this.q) this.q.mixer.uncacheRoot(this.q.scene);
    super.dispose();
  }
}
