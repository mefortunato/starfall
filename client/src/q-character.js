// Track Q: the soldier on the Quaternius humanoid rig with Universal Animation Library clips and procedural sci-fi armour. Since Q.2
// it is the DEFAULT body of every soldier (all four races, own body, remote players, bots, race picker); `?oldchar` or
// `starfall.qchar` = 0 in localStorage brings back the old MakeHuman model, and the game falls back to it by itself when the
// Quaternius files do not load.
//
// QCharacter extends Character, so game.js, the race picker and the capture tools keep the same API (animate, setWeapon, swing,
// flinch, die, revive, relocate, group, height, ...). Until its body and armour have loaded it is not drawn (never the old model); preloadSoldiers()
// fetches everything on the menu, and a match starts when that is done.
// The locomotion state comes from the same inputs Character gets: the position and aim of `group` (the game passes
// motion.real) or the treadmill `speed` (the race picker), plus `airborne` and the action calls.
//
// Layers (the clips are retargeted onto each body once at load, retarget.js): one gait phase drives the idle / walk / jog / sprint clips of legs, hips,
// chest and arms together, so arms always swing against the legs; it advances with the ground covered. The legs turn toward the travel direction
// (strafe) or run the phase backwards (back-pedal), and step round when the aim turns on the spot. On top: the melee swing clip, the action layer
// (action-anim.js: recoil, flinch, swing lean) as bone turns about the character's own axes, and the hit clip for hard hits. Then the weapon is placed
// (stock in the shoulder when aimed, across the chest on the run) and both arms reach for its holds (hands.js); a blade stands in the fist instead.
// Last, on slopes, the feet go down to the ground. Death plays the whole-body clip, turned so the body falls away from the attacker.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Character } from './character.js';
import { loadRaceModel } from './humanmodel.js';
import { isMelee } from '../../shared/game/melee-data.js';
import { FLINCH } from './action-anim-data.js';
import { deathParams } from './action-anim.js';
import { loadGait } from './gait-look.js';
import { getRace } from '../../shared/races.js';
import { Q_MODEL, Q_CLIPS, Q_MOTION, Q_BONES, Q_LOOK_BY_RACE, Q_GAIT, Q_ACTION, Q_DEATH, Q_LOD } from './q-character-data.js';
import { Q_ACCENT, Q_RACE_LOOK, pickLook, lookPrefs } from './q-race-data.js';
import { makeLocoState, locoStep, torsoTwist, gaitStep, weaponUp, curve } from './q-locomotion.js';
import { FootPlant, swingStride, strideAngle } from './foot-plant.js';
import { BladeLayer } from './blade-moves.js';
import { OFF_HOLDS, OFF_CURL, SHRUG, FREE_HAND } from './blade-moves-data.js';
import { ARM_RIG } from './blade-arms-data.js';
import { wrapHand } from './hand-wrap.js';
import { easyPole, bendArm, handTurn, offHand, shrug } from './arm-pose.js';
import { makeTwister, release, keep, rotateBoneWorld } from './q-twist.js';
import { handRest, limbRest, closeHand, reach, rigAxes, rigPoint, rigTurn, gripTarget, heldAt, settleArm } from './hands.js';
import { CARRY, CARRY_MOVE, HANDLE, curlFor, WEAPON_SIZE, PLAIN_HOLDS, BLADE_ARMS, RAM_BLOW } from './arsenal-data.js';
import { retargetClips } from './retarget.js';
import { SOLDIER, SOLDIER_LOOKS, FAMILY_PAINT, OPEN_HELMS } from './soldier-data.js';
import { RACE_DEFAULT_FAMILY, fullSetWorn } from './gear-data.js';
import { buildBody, makeSkeleton, loadBodyFile, loadFamily, loadTex, dress, outfit, suitMaterial, skinMaterial, hairMaterial, eyeMaterial } from './soldier-kit.js';

// ------------------------------------------------------------------ the switch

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
const once = (cache, key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
const caches = { clips: new Map(), look: new Map() };

function splitClips(retargeted) {
  const lower = Q_BONES.lower;
  const split = (clip, keep) => new THREE.AnimationClip(clip.name, clip.duration, clip.tracks.filter((t) => keep(t.name.slice(0, t.name.lastIndexOf('.')))));
  const arms = Q_BONES.arms, node = (n) => n.slice(0, n.lastIndexOf('.'));
  const clips = { lower: {}, upper: {}, full: {}, arms: {}, spine: {} }, sided = (clip, s) => new THREE.AnimationClip(`${clip.name}-${s}`, clip.duration, clip.tracks.filter((t) => node(t.name).endsWith(s)));
  for (const [name, clip] of Object.entries(retargeted)) {
    clips.full[name] = clip;
    clips.lower[name] = split(clip, (n) => lower.test(n));
    clips.upper[name] = split(clip, (n) => !lower.test(n));
    clips.arms[name] = new THREE.AnimationClip(name, clip.duration, clip.tracks.filter((t) => arms.test(node(t.name))));
    clips.spine[name] = new THREE.AnimationClip(name, clip.duration, clip.tracks.filter((t) => !lower.test(node(t.name)) && !arms.test(node(t.name))));
  }
  const st = clips.arms[Q_CLIPS.meleeIdle];
  clips.stance = { l: sided(st, '_l'), r: sided(st, '_r') };
  return clips;
}

/** File id of a body: 'terran-m'. */
export const bodyId = (race, sex) => `${race}-${sex === 'female' ? 'f' : 'm'}`;

/** One body (race and sex) with the clips retargeted onto its rig. Cached; what differs between soldiers (skin, hair, armour) is added in installQ. */
export function loadQ(race = 'terran', sex = 'male') {
  const id = bodyId(race, sex);
  return once(caches.look, id, async () => {
    try {
      const [src, file, suitN, suitM] = await Promise.all([once(caches.clips, 'src', () => gltfLoader.loadAsync(Q_MODEL.clips)), loadBodyFile(), loadTex('suit-n'), loadTex('suit-m')]);
      const body = buildBody(file, id), rest = makeSkeleton(body).root;
      const clips = splitClips(retargetClips(src.scene, src.animations, rest, Object.values(Q_CLIPS)));
      return { id, body, clips, suit: [suitN, suitM], names: src.animations.map((a) => a.name) };
    } catch (err) { qFailed = true; console.warn('Soldier models unavailable, using the old ones.', err); return null; }
  });
}

/** The textures of one soldier's head: { skin, hair, brow, lash, eye }. */
async function loadHead(L) {
  const S = SOLDIER_LOOKS[L.race] || SOLDIER_LOOKS.terran, sex = L.body === 'female' ? 'female' : 'male', skin = S[sex].skins[L.skin] || S[sex].skins.light, hair = L.hair && L.hair !== 'none' ? L.hair : null;
  const brow = sex === 'female' ? 'f' : 'm';
  const [skinT, hairT, browT, lashT, eyeT] = await Promise.all([loadTex(`skin-${skin}`, true), hair ? loadTex(`hair-${hair}`, true) : null, loadTex(`brow-${brow}`, true), loadTex('lash', true), loadTex(`eye-${S.eyes}`, true)]);
  return { skin, skinT, hair, hairT, brow, browT, lashT, eye: S.eyes, eyeT };
}

/** Every texture a head can need: [name, is colour]. */
export function headTextures() {
  const out = new Set(['brow-m', 'brow-f', 'lash']);
  for (const [race, S] of Object.entries(SOLDIER_LOOKS)) {
    out.add(`eye-${S.eyes}`);
    for (const sex of ['male', 'female']) {
      for (const skin of Object.values(S[sex].skins)) out.add(`skin-${skin}`);
      for (const [h] of Q_RACE_LOOK[race].hair[sex]) if (h && h !== 'none') out.add(`hair-${h}`);
    }
  }
  return [...out];
}

let preloading = null;
/** Loads every body, head and armour family once, so a soldier is complete the moment it appears. Never rejects; does nothing with the old model. */
export function preloadSoldiers() {
  if (!qcharEnabled()) return Promise.resolve();
  return (preloading ||= (async () => {
    const files = Promise.allSettled([...headTextures().map((t) => loadTex(t, true)), ...Object.keys(FAMILY_PAINT).map((f) => loadFamily(f))]);
    for (const race of Object.keys(SOLDIER_LOOKS)) for (const sex of ['male', 'female']) {
      await loadQ(race, sex);
      await new Promise((r) => setTimeout(r));   // building a body takes a moment: let the menu draw in between
    }
    await files;
  })());
}

// ------------------------------------------------------------------ helpers

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const follow = (dt, rate) => 1 - Math.exp(-rate * dt);
const lerp = (a, b, t) => a + (b - a) * t;
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _w = new THREE.Vector3(), _v = new THREE.Vector3(), _p = new THREE.Vector3(), _m = new THREE.Matrix4();
const _gq = new THREE.Quaternion(), _tq = new THREE.Quaternion();
const _X = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0), _Z = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
const vec = (a) => new THREE.Vector3(...a);
/** Turn of a weapon (barrel along -Z, up +Y) that points along `dir`. */
const pointing = (dir, up) => { const z = dir.clone().normalize().negate(), x = up.clone().cross(z).normalize(); return new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(x, z.clone().cross(x), z)); };

/** Length of the arm the fight poses were made for. */
const disposeTool = (rig) => rig.traverse((o) => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); });
const ARM_SPAN = ARM_RIG.hands.r.a + ARM_RIG.hands.r.b;

const LOCO = ['idle', 'walk', 'jog', 'sprint'];
const AIR = ['jumpStart', 'jumpLoop', 'jumpLand'];
const GAITS = ['walk', 'jog', 'sprint'];
// Bones the action layer and the chest counter-twist drive each frame (parents first): see applyRots in q-twist.js.
const DRIVEN = ['spine0', 'spine1', 'spine2', 'neck', 'head', 'armL', 'armR'];
const zeroPose = () => ({ lean: 0, sway: 0, chestYaw: 0, headPitch: 0, arms: [{ shoulder: 0, elbow: 0 }, { shoulder: 0, elbow: 0 }] });

// ------------------------------------------------------------------ the character

export class QCharacter extends Character {
  constructor(race, color, name, opts = {}) {
    super(race, color, name, { ...opts, skipModel: true });
    this.q = null;
    this.shown = false; this.root.visible = false;   // nothing is drawn until the body and its armour are there
    this.dead = false;
    this.armed = false; this.meleeHeld = false;
    this.pos = { x: 0, z: 0, ok: false };
    this.vel = { f: 0, l: 0, s: 0 };
    this.offset = 0; this.reverse = false; this.legs = makeLocoState();
    this.aimYaw = 0; this.aimOk = false;
    this.aimP = 0;
    this.phase = 0; this.up = 1; this.sinceShot = Infinity;
    this.lean = { vx: 0, vz: 0, f: 0, l: 0 }; this.sink = { x: 0, v: 0 }; this.feet = [0, 0, 0];
    this.air = 'none'; this.airT = 0; this.plant = new FootPlant(Q_MOTION.plant); this.strideTurn = 0;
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
    this.prof = opts.prof ?? null;                       // the profession: its item is worn on the back
    this.cosmetics = opts.cosmetics ?? null;             // earned paint on the armour (cosmetic-paint.js)
    Promise.all([loadQ(this.race.id, this.qlook.body), loadHead(this.qlook).catch(() => null)]).then(([asset, head]) => {
      if (this.disposed) return;
      if (asset && head) this.installQ(asset, head);
      else loadRaceModel(this.race.id).then((gltf) => { if (this.disposed) return; if (gltf) this.useModel(gltf); this.show(); });   // the files failed: the old body
    });
  }

  /** Everything is loaded: draw the soldier and the weapon. */
  show() {
    this.shown = true;
    this.root.visible = true;
    if (this.hbody) this.hbody.visible = true;
    if (this.weaponRig) this.weaponRig.visible = true;
  }

  /** Level of detail: far soldiers use simpler meshes and drop the eyes, brows and hair (Q_LOD). */
  setLod(tier) {
    super.setLod(tier);
    if (!this.q || this.qLod === tier) return;
    this.qLod = tier;
    const hide = Q_LOD[Math.min(tier, Q_LOD.length - 1)] || [], covered = this.headCovered();
    for (const o of this.q.scene.children) {
      const role = o.userData.qrole, lods = o.userData.lods;
      if (lods) o.geometry = lods[Math.min(tier, lods.length - 1)];
      if (['eyes', 'brow', 'lash', 'hair'].includes(role)) o.visible = !hide.includes(role) && !covered;
    }
  }

  /** Does a closed helm hide the head? */
  headCovered() { const h = this.gear().head; return !!h?.f && !this.openHelm(h.f); }
  openHelm(family) { return !!this.qlook.open || OPEN_HELMS.includes(family); }
  /** What is worn: the pieces the match says, or a full set in the race's own family for previews. */
  gear() { return this.worn ?? fullSetWorn(RACE_DEFAULT_FAMILY[this.race.id] || 'weave', 1); }

  /** G.4: update the worn armour pieces (`{ head?: { f, t }, ... }`; `{}` is the bare suit). The pieces change once their files are loaded. */
  setGear(worn) { this.worn = worn ? { ...worn } : {}; if (this.q) this.dressUp(); }
  /** Change the cosmetics worn (the menu preview). */
  setCosmetics(cosmetics) { this.cosmetics = cosmetics; if (this.q) this.dressUp(); }
  /** Change the profession (the menu preview): only the item on the back differs. */
  setProfession(prof) { if (prof === this.prof) return; this.prof = prof; if (this.q) this.dressUp(); }
  dressUp() {
    const Q = this.q, h = this.gear().head;
    this.dressed = dress(Q.scene, Q.asset.body, Q.skeleton, Q.faction, outfit(this.gear(), { openHelm: h?.f ? this.openHelm(h.f) : false, openFamilies: OPEN_HELMS, pack: this.prof }), this.cosmetics).then((m) => {
      if (m && !this.disposed) { const t = this.qLod ?? 0; this.qLod = -1; this.setLod(t); this.show(); }
      return m;
    });
    return this.dressed;
  }

  /** The old model finished loading: ignore it once the Quaternius body is in. */
  useModel(gltf) { if (!this.q) super.useModel(gltf); }

  installQ(asset, head) {
    // remove the placeholder
    this.group.remove(this.root);
    if (this.hbody) { this.group.remove(this.hbody); this.model?.dispose?.(); this.model = null; this.look = null; }
    const faction = this.faction || 'aurex', L = this.qlook, B = asset.body;
    const { root, skeleton } = makeSkeleton(B), scene = new THREE.Group();
    scene.name = `soldier-${asset.id}`; scene.add(root);
    const put = (geo, material, qrole, lods) => {
      const m = new THREE.SkinnedMesh(geo, material);
      m.name = `soldier-${qrole}`; m.userData = { qrole, lods }; m.castShadow = ['skin', 'suit', 'hair'].includes(qrole); m.receiveShadow = true; m.frustumCulled = false;
      m.bind(skeleton, new THREE.Matrix4()); scene.add(m);
      return m;
    };
    put(B.geo.skin[0], skinMaterial(head.skin, head.skinT, L.tint, L.glow && { color: Q_ACCENT[faction]?.light, intensity: L.glow.intensity }), 'skin', B.geo.skin);
    put(B.geo.suit[0], suitMaterial(faction, ...asset.suit), 'suit', B.geo.suit);
    put(B.attach.eyes, eyeMaterial(head.eye, head.eyeT), 'eyes');
    put(B.attach[`brow-${head.brow}`], hairMaterial(`brow-${head.brow}`, head.browT, L.hairTint), 'brow');
    put(B.attach.lashes, hairMaterial('lash', head.lashT, '#120d0a'), 'lash');
    if (head.hair) put(B.attach[`hair-${head.hair}`], hairMaterial(`hair-${head.hair}`, head.hairT, L.hairTint), 'hair');
    const bones = new Map(skeleton.bones.map((b) => [b.name, b])), get = (n) => bones.get(n);

    this.yaw = new THREE.Group();            // legs turn here, toward the direction of travel
    this.yaw.add(scene);
    this.hbody = new THREE.Group();
    this.hbody.add(this.yaw);
    const k = (getRace(this.race.id).height / SOLDIER.height) * 0.98;
    this.hbody.scale.setScalar(k);
    this.hbody.visible = this.shown;
    this.group.add(this.hbody);
    this.height = SOLDIER.height * k;
    if (this.label) this.label.position.y = this.height + 0.35;

    const mixer = new THREE.AnimationMixer(scene);
    const acts = { lower: {}, spine: {}, arms: {} };
    const act = (clip, loop = THREE.LoopRepeat) => {
      const a = mixer.clipAction(clip);
      a.setLoop(loop, Infinity); a.clampWhenFinished = loop === THREE.LoopOnce; a.setEffectiveWeight(0); a.play();
      return a;
    };
    for (const id of [...LOCO, ...AIR]) { acts.lower[id] = act(asset.clips.lower[Q_CLIPS[id]], AIR.includes(id) && id !== 'jumpLoop' ? THREE.LoopOnce : THREE.LoopRepeat); }
    for (const id of [...LOCO, 'jumpLoop']) { acts.spine[id] = act(asset.clips.spine[Q_CLIPS[id]]); acts.arms[id] = act(asset.clips.arms[Q_CLIPS[id]]); }
    for (const part of ['lower', 'spine', 'arms']) for (const id of GAITS) acts[part][id].setEffectiveTimeScale(0);   // timed by the gait phase
    acts.stanceL = act(asset.clips.stance.l); acts.stanceR = act(asset.clips.stance.r);
    acts.melee = act(asset.clips.arms[Q_CLIPS[Q_ACTION.swingClip]], THREE.LoopOnce);
    acts.hit = act(asset.clips.upper[Q_CLIPS.hit], THREE.LoopOnce);
    acts.death = act(asset.clips.full[Q_CLIPS.death], THREE.LoopOnce);
    for (const a of [acts.lower.jumpStart, acts.lower.jumpLand, acts.melee, acts.hit, acts.death]) a.paused = true;   // started on demand; melee, hit and death are timed by hand

    this.q = {
      scene, skeleton, mixer, acts, faction, hips: get(Q_BONES.hips), bones, asset, chest: get('spine_03'), clavicle: get('clavicle_r'), shoulder: get('upperarm_r'),
      driven: [...Q_BONES.spine.map(get), get(Q_BONES.neck), get(Q_BONES.head), get('upperarm_l'), get('upperarm_r')],
      hands: { l: handRest(bones, 'l', B.id), r: handRest(bones, 'r', B.id) },   // the skeleton stands in its rest pose here
      legs: ['l', 'r'].map((x) => limbRest(bones, [`thigh_${x}`, `calf_${x}`, `foot_${x}`])).map((L, i) => Object.assign(L, { hinge: new THREE.Vector3(1, 0, 0), ball: get(`ball_${i ? 'r' : 'l'}`), home: L.at(`ball_${i ? 'r' : 'l'}`) })),   // home: where the ball of the foot rests
      twist: makeTwister(), k,
      meleeLen: asset.clips.arms[Q_CLIPS[Q_ACTION.swingClip]].duration,
      hitLen: asset.clips.upper[Q_CLIPS.hit].duration,
      deathLen: asset.clips.full[Q_CLIPS.death].duration,
    };
    this.bodyH = SOLDIER.height;
    this.dressUp();
    this.relocate();
    if (this.weapon) this.setWeapon(this.weapon);
  }

  // ---------------------------------------------------------------- actions

  setWeapon(obj, scale = 1.5) {
    const id = obj?.userData?.weapon;
    this.armed = !!obj;
    this.meleeHeld = !!obj && (id ? isMelee(id) : /^melee:/.test(obj.name || ''));
    this.holds = obj ? obj.userData.holds || PLAIN_HOLDS.rifle : null;
    this.up = 1;
    this.newWeapon = true;
    super.setWeapon(obj, this.q ? WEAPON_SIZE * this.q.k : scale);
    if (this.weaponRig) this.weaponRig.visible = this.shown;
  }

  recoil(w) { super.recoil(w); this.sinceShot = 0; }

  /** Fight with the authored blade moves of set `name` (blade-moves.js) from now on; systems/guard.js drives the layer that is returned. null: no more. */
  setFight(name) { this.fight = name ? new BladeLayer(name, 'body') : null; return this.fight; }

  /** Work with the hands (systems/work.js): `layer` (work-moves.js WorkLayer, side 'body') says where `tool` is held; without a tool the weapon itself is worked with. null: the weapon again. */
  setWork(layer, tool = null) {
    if (this.workRig) { this.group.remove(this.workRig); disposeTool(this.workRig); this.workRig = null; }
    if (this.weaponRig) this.weaponRig.visible = this.shown;
    this.work = layer; this.newWeapon = true;
    if (!tool) return;
    tool.scale.setScalar(WEAPON_SIZE * (this.q?.k ?? 1));
    this.workRig = new THREE.Group(); this.workRig.visible = false; this.workRig.add(tool); this.group.add(this.workRig);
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
    this.fight?.clear();
  }

  relocate() {
    super.relocate();
    if (!this.pos) return;
    this.pos.ok = false; this.aimOk = false; this.air = 'none'; this.plant.reset();
    this.lean = { vx: 0, vz: 0, f: 0, l: 0 }; this.sink = { x: 0, v: 0 }; this.feet = [0, 0, 0]; this.vel.f = this.vel.l = 0;
    this.legs = makeLocoState(); this.offset = 0;
    if (this.yaw && !this.dead) this.yaw.rotation.y = 0;
    this.fight?.clear();
  }

  // ---------------------------------------------------------------- per frame

  animate(dt, speed, airborne, motion = null) {
    if (!this.q) { super.animate(dt, speed, airborne, motion); return; }
    this.frameTime = dt;
    this.time += dt;
    const Q = this.q, M = Q_MOTION, g = this.group, A = Q.acts, act = this.act;
    const work = this.work?.active && !this.dead ? this.work : null;
    if (work) { work.update(dt); if (work.face !== null) g.rotation.y += wrapPi(work.face - g.rotation.y) * work.weight; }   // at work the body turns to what it works on (the game sets the aim anew every frame)
    const fight = this.fight && !work && !this.dead && /^(blade|maul)$/.test(this.holds?.kind) ? this.fight : null, still = fight?.stop > 0;
    fight?.update(dt);
    act.update(still ? 0 : dt);                      // M.3d: swing, recoil spring, flinch envelope, death clock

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
    const lo = { idle: 0, walk: 0, jog: 0, sprint: 0, jumpStart: 0, jumpLoop: 0, jumpLand: 0 }, planted = (this.qLod ?? 0) === 0 && !!motion?.groundAt;
    if (!moving) {
      const tw = lo0.turning && !planted ? M.turnStepWeight : 0;   // the feet step round to the aim: the walk clip comes in (close up they really step, foot-plant.js)
      lo.idle = 1 - tw; lo.walk = tw;
    } else {
      const c = [0, at.walk, at.jog * rs, at.sprint * rs];
      if (sp <= c[1]) { const t = clamp(sp / c[1], 0, 1); lo.idle = 1 - t; lo.walk = t; }
      else if (sp <= c[2]) { const t = (sp - c[1]) / (c[2] - c[1]); lo.walk = 1 - t; lo.jog = t; }
      else { const t = clamp((sp - c[2]) / (c[3] - c[2]), 0, 1); lo.jog = 1 - t; lo.sprint = t; }
    }
    // in the air the jump clips take over, but a running jump keeps some of the stride; landing on the run goes straight back into it
    const ramp = (v, [a, b]) => { const u = clamp((v / rs - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
    const airW = this.air === 'none' ? 0 : this.air === 'land' ? 1 - ramp(sp, M.landRun) : 1 - M.airRun.share * ramp(sp, M.airRun.from);
    if (airW > 0) { for (const id of LOCO) lo[id] *= 1 - airW; lo[this.air === 'start' ? 'jumpStart' : this.air === 'loop' ? 'jumpLoop' : 'jumpLand'] = airW; }
    const sw = act.sw, hit = this.hitT >= 0, kind = fight ? 'blade' : this.holds?.kind;
    const up = { idle: lo.idle, walk: lo.walk, jog: lo.jog, sprint: lo.sprint, jumpLoop: lo.jumpStart + lo.jumpLoop + lo.jumpLand };
    this.aimP += (clamp(motion?.pitch || 0, -1.4, 1.4) - this.aimP) * follow(dt, 12);
    const swingU = sw ? sw.t / sw.dur : 0, fadeU = Q_ACTION.swingFade / (sw ? sw.dur : 1);
    const meleeW = sw && !this.dead && kind !== 'ram' ? clamp(Math.min(swingU / fadeU, (1 - swingU) / fadeU), 0, 1) : 0;   // the ram strikes along its own axis (placeWeapon)
    const hitU = hit ? this.hitT / Q_ACTION.hitClipTime : 0;
    const hitW = hit ? clamp(Math.min(this.hitT / 0.05, (1 - hitU) / 0.4), 0, 1) * this.hitAmp : 0;
    const deathGo = this.dead && act.dt >= (act.P?.delay ?? 0) ? 1 : 0;

    const W = this.w, t = follow(dt, 1 / M.fade);
    const set = (key, v, rate = t) => { W[key] = (W[key] ?? v) + (v - (W[key] ?? v)) * rate; return W[key]; };
    const share = (key, from, ids, rate) => { const o = {}; let sum = 0; for (const id of ids) { o[id] = set(`${key}.${id}`, from[id], rate); sum += o[id]; } for (const id of ids) o[id] /= sum || 1; return o; };
    const pace = this.air === 'none' ? follow(dt, 1 / M.gaitFade) : t, lower = share('l', lo, [...LOCO, ...AIR], pace), upper = share('u', up, [...LOCO, 'jumpLoop'], pace);
    const d = set('death', deathGo, follow(dt, 1 / Q_DEATH.fadeIn)), run = set('run', moving ? 1 : 0), blade = set('blade', kind === 'blade' ? 1 : 0);
    // the fight owns arms and stance; in a run without a move the arms go back to running
    this.fw = set('fight', !fight ? 0 : fight.busy ? 1 : 1 - (0.55 * lo.jog + 0.95 * lo.sprint) * (1 - fight.set.carry), follow(dt, fight?.busy ? 26 : 9)); this.fo = fight && this.fw > 0.01 ? fight : null;
    this.stand = set('stand', fight && !moving && this.air === 'none' ? 1 : 0, follow(dt, 11));
    const over = Math.max(meleeW, hitW), stR = blade * lerp(BLADE_ARMS.right.idle, BLADE_ARMS.right.run, run), stL = blade * lerp(BLADE_ARMS.left.idle, BLADE_ARMS.left.run, run);
    for (const id of [...LOCO, ...AIR]) A.lower[id].setEffectiveWeight(lower[id] * (1 - d));
    for (const id of [...LOCO, 'jumpLoop']) {
      A.spine[id].setEffectiveWeight(upper[id] * (1 - (hitW > meleeW ? hitW : 0)) * (1 - d));
      A.arms[id].setEffectiveWeight(upper[id] * (1 - Math.max(stR, stL)) * (1 - over) * (1 - d));
    }
    // a blade: the stance on both arms when standing; on the run the left arm swings free and the right keeps the blade up
    A.stanceR.setEffectiveWeight(stR * (1 - over) * (1 - d)); A.stanceL.setEffectiveWeight(stL * (1 - over) * (1 - d));
    A.melee.setEffectiveWeight(meleeW * (1 - d) * (meleeW >= hitW ? 1 : 0));
    A.hit.setEffectiveWeight(hitW * (1 - d) * (hitW > meleeW ? 1 : 0));
    A.death.setEffectiveWeight(d);

    // --- one phase for every gait clip of every body part, moved by the ground covered (backwards when moving backwards)
    if (moving && !this.wasMoving && W['l.idle'] > 0.7) this.phase = M.startPhase;   // set off from standing with the stride that fits the feet
    this.wasMoving = moving;
    const stepping = !moving && lo0.turning && !planted;
    this.phase += (stepping ? M.stepRate * dt : moving ? gaitStep(sp / Q.k, lower, M.stride, dt) : 0) * this.gaitCadence * this.legs.dir * (this.air === 'start' || this.air === 'loop' ? M.airRun.rate : 1);
    this.phase -= Math.floor(this.phase);
    for (const part of [A.lower, A.spine, A.arms]) for (const id of GAITS) part[id].time = this.phase * part[id].getClip().duration;
    // the swing clip is played over the swing's own time; the hit clip over its own
    if (sw) { const s0 = Q_ACTION.span[0], s1 = Q_ACTION.span[1]; A.melee.time = lerp(s0, s1, clamp(swingU, 0, 1)) * Q.meleeLen; }
    if (hit) { this.hitT += dt; A.hit.time = Math.min(Q.hitLen * 0.999, this.hitT / Q_ACTION.hitClipTime * Q.hitLen * 0.6); if (this.hitT > Q_ACTION.hitClipTime) this.hitT = -1; }
    if (this.dead) {
      const P = act.P || deathParams(this.race.id);
      A.death.time = clamp((act.dt - P.delay) / (Q_DEATH.fit * (P.buckle + P.fall)), 0, 1) * Q.deathLen;
    }

    // whatever was laid on top of the clips last frame is taken off first (q-twist.js says why)
    release(Q.twist, Q.skeleton.bones, Q.hips);
    Q.mixer.update(dt);
    keep(Q.twist, Q.skeleton.bones, Q.hips);

    this.sinceShot += dt;
    const wantUp = weaponUp({ jog: up.jog, sprint: up.sprint, forward: !reverse && Math.abs(lo0.offset) < 0.9, air: this.air !== 'none', since: this.sinceShot }, CARRY_MOVE);
    this.up += (wantUp - this.up) * follow(dt, CARRY_MOVE.rate * (this.sinceShot < 0.1 ? 3 : 1));
    this.sway(dt, motion, airborne);

    // --- legs turn toward the travel direction, the chest takes it back so the weapon keeps aiming where the player looks;
    // the action layer (recoil, flinch, swing lean) adds its bone rotations on the same bones
    this.yaw.rotation.y = this.dead ? this.deathYaw : this.offset;
    this.group.updateWorldMatrix(true, false); this.group.updateMatrixWorld(true);
    if (this.fo && this.stand > 0.01) this.footwork(this.fo.out, this.stand * this.fw);
    this.atWork = set('work', work && !moving && !airborne ? 1 : 0, follow(dt, 11));
    if (work && this.atWork > 0.01) { const o = work.out; this.footwork({ foot: _w.set(o.sink, 0, o.stride * work.weight), hips: o.hips * work.weight }, this.atWork); }
    if (!this.dead) this.actionRots().forEach((q, i) => q && rotateBoneWorld(Q.driven[i], q));
    if (!this.dead && motion?.groundAt) this.plantFeet(dt, motion.groundAt, moving, airborne); else this.plant.reset();
    this.placeWeapon();
    if (work) this.placeWork();
  }

  /** The body's answer to being moved: leaning into changes of speed, banking into turns, sinking on landing. Turns `hbody` about the feet. */
  sway(dt, motion, airborne) {
    const M = Q_MOTION, L = this.lean, S = this.sink, a = this.group.rotation.y;
    if (dt > 1e-5) {
      const vx = this.vel.f * Math.sin(a) + this.vel.l * Math.cos(a), vz = this.vel.f * Math.cos(a) - this.vel.l * Math.sin(a), ax = (vx - L.vx) / dt, az = (vz - L.vz) / dt, t = follow(dt, M.leanFollow), lim = (v) => clamp(v, -M.leanMax, M.leanMax);
      L.vx = vx; L.vz = vz;
      const go = this.dead || airborne ? 0 : 1;
      L.f += (go * lim((ax * Math.sin(a) + az * Math.cos(a)) * M.lean) - L.f) * t; L.l += (go * lim((ax * Math.cos(a) - az * Math.sin(a)) * M.bank) - L.l) * t;
      if (airborne) this.fall = Math.max(0, -(motion?.vy ?? -5)); else if (this.fall) { S.v += M.land.depth * M.land.freq * clamp(0.4 + this.fall * M.land.perSpeed, 0, 1.6); this.fall = 0; }
      const h = Math.min(dt, 0.03); S.v += (-M.land.freq * M.land.freq * S.x - 2 * M.land.damp * M.land.freq * S.v) * h; S.x += S.v * h;
    }
    this.hbody.rotation.set(L.f, 0, -L.l);
  }

  /** The fighting stance: the pelvis sinks, shifts and turns over feet planted apart (blade-moves-data.js `foot`, `hips`). */
  footwork(o, w) {
    const Q = this.q, R = rigAxes(Q.scene), [sink, push, stride] = [o.foot.x * w, o.foot.y * w, o.foot.z * w], pts = Q.legs.map((L) => L.bones.map((b) => rigPoint(R, b))), turns = Q.legs.map((L) => rigTurn(R, L.bones[2]));
    Q.hips.position.y -= sink; Q.hips.position.z += push; Q.hips.updateMatrixWorld(true);
    rotateBoneWorld(Q.hips, _tq.setFromAxisAngle(_Y, o.hips * w).clone());
    Q.legs.forEach((L, i) => {
      const f = pts[i][2], s = i === 0 ? 1 : -1;      // left foot ahead, the right behind and turned out
      f.z += s * stride * 0.5; f.x += s * 0.035 * w;
      if (s < 0) f.y += Math.max(0, stride - 0.42) * 0.12;      // a long stride lifts the back heel
      const q = _tq.setFromAxisAngle(_Y, (s < 0 ? -0.55 : 0.12) * w).clone().multiply(turns[i]);
      reach(L, f, _v.set(s * 0.12 - (s < 0 ? 0.25 * w : 0), 0, 1).clone(), q, R);
    });
  }

  /**
   * The feet, after the clips: strides swing round to the real direction of travel, a foot on the ground stays on its spot (foot-plant.js), and on uneven ground the
   * hips come down by the lower foot, each leg reaches for the ground under it and the sole follows the slope. Also bends the knees on landing.
   */
  plantFeet(dt, groundAt, moving, airborne) {
    const Q = this.q, M = Q_MOTION, P = M.slope, g = this.group.position, F = this.feet, t = follow(dt, P.follow), near = (this.qLod ?? 0) === 0;
    const R = rigAxes(Q.scene), pts = Q.legs.map((L) => L.bones.map((b) => rigPoint(R, b))), balls = Q.legs.map((L) => rigPoint(R, L.ball)), home = Q.legs.map((L) => L.home);
    const yaw = this.group.rotation.y + this.offset, sin = Math.sin(yaw), cos = Math.cos(yaw), k = Q.k, move = pts.map(() => new THREE.Vector3());   // `move`: what is added to each foot, in the rig
    let feet = null;
    if (near) {
      const angle = moving && !airborne ? strideAngle(this.vel.f, this.vel.l, this.offset, this.legs.mode, M.strideSwing) : 0;
      this.strideTurn += (angle - this.strideTurn) * follow(dt, M.turnFollow);
      const want = balls.map((b, i) => {
        const z = b.z - home[i].z, o = swingStride(0, z, this.strideTurn); move[i].set(o.x, 0, o.z - z);
        const x = (b.x + o.x) * k, fz = (b.z + o.z - z) * k;
        return { x: g.x + x * cos + fz * sin, z: g.z - x * sin + fz * cos, h: (b.y - home[i].y) * k, yaw };
      });
      feet = this.plant.update(dt, want, this.vel.s, airborne || this.fight?.busy || this.atWork > 0.01 ? 'free' : moving ? 'move' : 'stand');
      feet.forEach((f, i) => { move[i].x += (f.dx * cos - f.dz * sin) / k; move[i].z += (f.dx * sin + f.dz * cos) / k; move[i].y += f.lift / k; });
    } else this.plant.reset();
    const base = near && !airborne ? groundAt(g.x, g.z) : g.y + 9, on = Math.abs(base - g.y) < P.off ? 1 : 0;
    const w = Q.legs.map((L, i) => { const p = pts[i][2], x = (p.x + move[i].x) * k, z = (p.z + move[i].z) * k; return { x: g.x + x * cos + z * sin, z: g.z - x * sin + z * cos }; });
    w.forEach((v, i) => { F[i] += ((on ? clamp(groundAt(v.x, v.z) - g.y, -P.max, P.max) : 0) / k - F[i]) * t; });
    const drop = Math.min(F[0], F[1], 0) - Math.max(0, this.sink.x);
    if (Math.abs(F[0]) + Math.abs(F[1]) + Math.abs(drop) + move[0].length() + move[1].length() < 0.006) return;
    Q.hips.position.y += drop; Q.hips.updateMatrixWorld(true);
    Q.legs.forEach((L, i) => {
      const [hip, knee, foot] = pts[i], pole = knee.clone().sub(hip.clone().add(foot).multiplyScalar(0.5)); pole.z += 0.05;
      let turn = rigTurn(R, L.bones[2]);
      if (on) {   // the sole follows the ground while the foot is low
        const run = Math.hypot(balls[i].x - foot.x, balls[i].z - foot.z) * k, low = clamp(1 - (foot.y - 0.10) / 0.12, 0, 1), dx = (balls[i].x - foot.x) * k, dz = (balls[i].z - foot.z) * k;
        if (run > 0.03 && low > 0) turn = _tq.setFromAxisAngle(_X.set(1, 0, 0), -Math.atan(clamp((groundAt(w[i].x + dx * cos + dz * sin, w[i].z - dx * sin + dz * cos) - groundAt(w[i].x, w[i].z)) / run, -0.8, 0.8)) * low).clone().multiply(turn);
      }
      if (feet && Math.abs(feet[i].dyaw) > 1e-4) {   // turned about the ball of the foot, which is what stands still
        const q = _tq.setFromAxisAngle(_Y, feet[i].dyaw), arm = foot.clone().sub(balls[i]); foot.add(arm.clone().applyQuaternion(q).sub(arm)); turn.premultiply(q); pole.applyQuaternion(q);
      }
      foot.add(move[i]); foot.y += F[i];
      reach(L, foot, pole, turn, R);
    });
  }

  /** World-space rotations for the driven bones: the chest counter-twist, the side-on stance behind a weapon, the aim pitch and the action layer. */
  actionRots() {
    const Q = this.q, M = Q_MOTION, act = this.act, off = this.offset, z = this.zero, C = this.fight && this.holds?.kind === 'maul' ? null : CARRY[this.holds?.kind];
    z.lean = z.sway = z.chestYaw = z.headPitch = 0;
    for (const a of z.arms) a.shoulder = a.elbow = 0;
    if (act.active) act.apply(z);
    const F = this.fo?.out, fw = F ? this.fw : 0, turnF = F ? (F.yaw - F.hips * this.stand) * fw : 0;
    const K = this.work?.active ? this.work : null, free = K ? 1 - K.weight : 1;   // at work the back and the chest follow the work, not the weapon
    const swinging = !!act.sw, sc = swinging ? Q_ACTION.swing : 1, aimed = C ? this.up * free : 0;
    // the character's own axes (x its left, z forward), from the group's aim
    this.group.getWorldQuaternion(_gq);
    _X.set(1, 0, 0).applyQuaternion(_gq); _Z.set(0, 0, 1).applyQuaternion(_gq);
    const tw = torsoTwist(off, M.chestShare), side = C ? -C.blade * lerp(0.35, 1, aimed) * free : 0, look = -this.aimP;
    const out = this.rots || (this.rots = DRIVEN.map(() => new THREE.Quaternion()));
    const on = DRIVEN.map(() => false);
    const add = (i, axis, ang) => { if (Math.abs(ang) < 1e-5) return; out[i].premultiply(_tq.setFromAxisAngle(axis, ang)); on[i] = true; };
    out.forEach((q) => q.identity());
    for (let i = 0; i < 3; i++) {
      add(i, _Y, tw[i] + z.chestYaw * sc * Q_ACTION.yaw[i] + side * M.chestShare[i] + turnF * Q_ACTION.yaw[i]);
      add(i, _X, z.lean * sc * Q_ACTION.lean[i] + look * M.pitchLean / 3 + (F ? F.lean * fw * Q_ACTION.lean[i] : 0));
      if (K) { add(i, _Y, K.out.twist * Q_ACTION.yaw[i]); add(i, _X, K.out.lean * Q_ACTION.lean[i]); }
      add(i, _Z, z.sway * sc / 3 - (F ? F.tilt * fw / 3 : 0));
    }
    for (const [i, s] of [[3, 0.5], [4, 0.5]]) {   // the head keeps looking where the soldier aims, leaning to the sights
      add(i, _Y, (F ? -F.yaw * fw * 0.85 : -side) * s);
      if (F) add(i, _X, -F.lean * fw * 0.6 * s);
      if (K) { add(i, _Y, -K.out.twist * 0.8 * s); add(i, _X, -K.out.lean * 0.45 * s); }
      add(i, _Z, (C ? C.cheek[0] * aimed : 0) * s);
      add(i, _X, z.headPitch * sc * (i === 3 ? Q_ACTION.neck : 1 - Q_ACTION.neck) + look * M.pitchHead * s + (C ? C.cheek[1] * aimed : 0) * s);
    }
    if (!C) {   // free arms: hands on a weapon follow the weapon instead
      const R = swinging ? 0 : z.arms[1].shoulder, Lf = swinging ? 0 : z.arms[0].shoulder;   // the sword clip owns the arms while it plays
      add(5, _X, (Lf * Q_ACTION.flinchArm + R * (1 - Q_ACTION.flinchArm)) * Q_ACTION.arm);
      add(6, _X, R * Q_ACTION.arm);
    }
    return out.map((q, i) => (on[i] ? q : null));
  }

  /**
   * The weapon and the hands. A weapon with a carry (CARRY) stands on the body: between the aimed place, stock in the shoulder and muzzle on the aim, and
   * the carried place in front of the chest, by `up`; the arms then reach for its holds. A blade, a maul in a fight and a dead soldier's weapon stand in the right fist.
   */
  placeWeapon() {
    const rig = this.weaponRig;
    if (!this.q) { super.placeWeapon(); return; }
    const Q = this.q, H = this.holds;
    if (!rig || !H) { settleArm(Q.hands.r); settleArm(Q.hands.l); return; }
    const R = rigAxes(Q.scene), C = this.dead || (this.fight && H.kind === 'maul') ? null : CARRY[H.kind], S = WEAPON_SIZE, hands = Q.hands, act = this.act, pos = new THREE.Vector3(), quat = new THREE.Quaternion(), sw = act.sw, u = sw ? sw.t / sw.dur : 0;
    const slant = this.fo && !this.dead ? this.fightArms(R, pos, quat) : 0;
    if (HANDLE[H.kind]) wrapHand(hands.r, H.right, S, HANDLE[H.kind], slant); else closeHand(hands.r, curlFor(H.kind, 'right'), 1, H.right);
    const locked = C ? (sw && H.kind === 'maul' ? clamp(Math.min(u / 0.12, (1 - u) / 0.2), 0, 1) : 0) : 1;
    if (locked > 0) heldAt(hands.r, H.right, rigPoint(R, hands.r.bones[2]), rigTurn(R, hands.r.bones[2]), S, pos, quat, slant);
    if (C) {
      // the soldier's axes in the rig: x left, y up, z the aim's heading
      const axes = this.group.getWorldQuaternion(new THREE.Quaternion()).premultiply(R.q), chest = rigPoint(R, Q.chest), cq = rigTurn(R, Q.chest).slerp(axes, 1 - CARRY_MOVE.withChest), up = H.kind === 'maul' ? 0.5 * this.up : this.up, M = CARRY_MOVE;
      const pitch = this.aimP + act.weaponPitch() * 0.45, kick = act.spring.x, aim = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch)).applyQuaternion(axes);
      const qAim = C.dir ? pointing(vec(C.dir).applyQuaternion(cq), vec(C.up).applyQuaternion(cq)) : pointing(aim, _Y), a = new THREE.Vector3();
      const tilt = _tq.setFromAxisAngle(_X.set(1, 0, 0), -this.aimP).clone();
      if (C.butt) { a.copy(rigPoint(R, Q.clavicle)).lerp(rigPoint(R, Q.shoulder), C.along).add(vec(C.butt).applyQuaternion(tilt).applyQuaternion(axes)); a.sub(vec(H.stock || [0, 0, 0.2]).multiplyScalar(S).applyQuaternion(qAim)); }
      else a.copy(chest).add(vec(C.at).applyQuaternion(C.dir ? cq : _tq.copy(axes).multiply(tilt)));
      a.addScaledVector(aim, -kick * 0.25);
      if (C.thrust && sw) a.addScaledVector(aim, curve(RAM_BLOW, u) * C.thrust);
      // carried: hung from the chest, so it moves with the torso; a little sway of its own, twice per stride up and down
      const ph = this.phase * Math.PI * 2, run = (this.w.run ?? 0) * (1 - up), b = _p.set(Math.sin(ph) * M.bob[0], Math.cos(ph * 2) * M.bob[1], Math.sin(ph) * M.bob[2]).multiplyScalar(run);
      const r = chest.clone().add(vec(C.ready.pos).add(b).applyQuaternion(cq)), qR = pointing(vec(C.ready.dir).applyQuaternion(cq), vec(C.ready.up).applyQuaternion(cq)).multiply(_tq.setFromAxisAngle(_Z.set(0, 0, 1), Math.sin(ph) * M.roll * run));
      r.lerp(a, up); qR.slerp(qAim, up);
      if (locked) { pos.lerpVectors(r, pos, locked); quat.slerpQuaternions(qR, quat.clone(), locked); } else { pos.copy(r); quat.copy(qR); }
      const pole = (h, v, g) => easyPole(h, rigPoint(R, h.bones[0]), g.wrist, vec(v).applyQuaternion(axes), g.q, this.frameTime || 0, this.newWeapon);
      if (locked < 1) { const g = gripTarget(hands.r, H.right, pos, quat, S); reach(hands.r, g.wrist, pole(hands.r, M.elbowR, g), g.q, R, 1 - locked); }
      if (H.left) {
        const g = gripTarget(hands.l, H.left, pos, quat, S), side = pole(hands.l, M.elbowL, g), far = reach(hands.l, g.wrist, side, g.q, R);
        if (far > 0.01) reach(hands.l, g.wrist.add(_v.set(0, 0, far * 1.3).applyQuaternion(quat)), side, g.q, R);   // too far out: the hand slides back along the weapon
        closeHand(hands.l, curlFor(H.kind, 'left', H.left.palm[1] > 0.5), 1, H.left);
      }
      this.newWeapon = false;
    }
    // from the rig to the group
    _m.compose(pos, quat, _one).premultiply(Q.scene.matrixWorld).premultiply(this.group.matrixWorld.clone().invert());
    _m.decompose(rig.position, rig.quaternion, _v);
    settleArm(hands.r); settleArm(hands.l); Q.scene.updateMatrixWorld(true);
  }

  /** At work: the tool stands where the work layer says, in the soldier's own axes from between the feet, and both arms reach for its holds. While tools are changed the weapon goes down to the hip and the tool comes up from there. */
  placeWork() {
    const Q = this.q, L = this.work, o = L.out, up = L.tooled && !!this.workRig, rig = up ? this.workRig : this.weaponRig;
    if (this.workRig) { this.workRig.visible = up && this.shown; if (this.weaponRig) this.weaponRig.visible = !up && this.shown; }
    const H = rig?.children[0]?.userData.holds;
    if (!H) return;
    const R = rigAxes(Q.scene), axes = this.group.getWorldQuaternion(new THREE.Quaternion()).premultiply(R.q), S = WEAPON_SIZE, pos = new THREE.Vector3(), quat = new THREE.Quaternion(), HALF = _gq.setFromAxisAngle(_Y, Math.PI);
    const stand = (p, q) => { pos.copy(p).applyQuaternion(axes).add(rigPoint(R, this.group)); quat.copy(axes).multiply(HALF).multiply(q); };
    if (up) stand(o.pos, o.q);
    else {   // from where the weapon was held (placeWeapon has just put it there)
      const w = L.move.same ? L.weight : L.away, at = new THREE.Matrix4().compose(rig.position, rig.quaternion, _one).premultiply(this.group.matrixWorld).premultiply(R.inv), p0 = new THREE.Vector3(), q0 = new THREE.Quaternion();
      at.decompose(p0, q0, _v);
      if (L.move.same) stand(o.pos, o.q); else stand(L.stow.pos, L.stow.q);
      pos.lerpVectors(p0, pos, w); quat.slerpQuaternions(q0, quat.clone(), w);
    }
    for (const [h, hold, elbow, side] of [[Q.hands.r, H.right, CARRY_MOVE.elbowR, 'right'], [Q.hands.l, H.left, CARRY_MOVE.elbowL, 'left']]) {
      if (!hold) continue;
      const g = gripTarget(h, hold, pos, quat, S);
      reach(h, g.wrist, easyPole(h, rigPoint(R, h.bones[0]), g.wrist, vec(elbow).applyQuaternion(axes), g.q, this.frameTime || 0, this.newWeapon), g.q, R);
      closeHand(h, curlFor(H.kind, side, hold.palm[1] > 0.5), 1, hold); settleArm(h);
    }
    this.newWeapon = false;
    _m.compose(pos, quat, _one).premultiply(Q.scene.matrixWorld).premultiply(this.group.matrixWorld.clone().invert());
    _m.decompose(rig.position, rig.quaternion, _v);
    Q.scene.updateMatrixWorld(true);
  }

  /**
   * Both arms as the blade move holds them (weight `fw` over the running arms): the right one joint by joint from its own shoulder, so any body swings the same way and
   * the weapon goes where the fist takes it; the left one on the weapon or free. The collarbones help. Returns how the handle lies in the fist.
   */
  fightArms(R, pos, quat) {
    const Q = this.q, H = this.holds, o = this.fo.out, w = this.fw, S = WEAPON_SIZE, { l, r } = Q.hands, K = this.fo.knock.x, span = (r.a + r.b) / ARM_SPAN;
    const axes = this.group.getWorldQuaternion(new THREE.Quaternion()).premultiply(R.q), turn = axes.clone().multiply(_tq.setFromAxisAngle(_X.set(1, 0, 0), -this.aimP * 0.6)), dir = (v) => v.clone().applyQuaternion(turn);
    const shoulder = (h, to) => {   // the collarbone lifts the shoulder toward the hand; returns where the shoulder then is
      const [U] = h.bones, C = U.parent, at = rigPoint(R, U), q = shrug(rigPoint(R, C), at, at.clone().add(to), _v.set(0, -1, 0), SHRUG, _gq);
      if (q.w < 0.99999) { C.quaternion.premultiply(rigTurn(R, C.parent).invert().multiply(_tq.identity().slerp(q, w)).multiply(rigTurn(R, C.parent))); C.updateMatrixWorld(true); }
      return rigPoint(R, U);
    };
    const go = dir(o.arm).multiplyScalar(span).add(dir(_p.set(-K * 0.20, K * 0.25, -K * 0.6))), pole = dir(o.pole), at = shoulder(r, go), wrist = go.add(at), A = bendArm(r, at, wrist, pole);
    reach(r, wrist, pole, A.q.multiply(handTurn(r, o.roll, o.flex, o.radial)), R, w, -o.roll);
    const slant = o.slant * w;
    heldAt(r, H.right, rigPoint(R, r.bones[2]), rigTurn(R, r.bones[2]), S, pos, quat, slant);
    // the left hand: on the weapon, or free, a loose wrist trailing behind its own movement
    const chest = rigPoint(R, Q.chest), free = dir(o.off).multiplyScalar(span).add(chest), poleL = dir(o.poleL), loose = { roll: o.rollL, ...FREE_HAND };
    const from = rigPoint(R, l.bones[0]), first = offHand(l, OFF_HOLDS, o, pos, quat, S, free, loose, (W) => bendArm(l, from, W, poleL)), atL = shoulder(l, first.wrist.sub(from));
    const J = offHand(l, OFF_HOLDS, o, pos, quat, S, free, loose, (W) => bendArm(l, atL, W, poleL)), L = bendArm(l, atL, J.wrist, poleL), on = J.on, hand = L.q.clone().multiply(handTurn(l, J.roll, J.flex, J.radial));
    const D = _p.copy(o.drag).applyQuaternion(turn).multiplyScalar(1 - on), s = D.addScaledVector(L.lo, -D.dot(L.lo)).length(); if (s > 1e-3) hand.premultiply(_tq.setFromAxisAngle(_Z.crossVectors(L.lo, D).normalize(), s));
    reach(l, J.wrist, poleL, hand, R, w, J.roll);
    const grip = OFF_HOLDS[o.hold[o.grip > o.brace ? 'grip' : 'brace']], fist = grip.flat ? 0 : clamp(on * 2.5 - 1.5, 0, 1);   // it closes as it arrives
    closeHand(l, on > 0.5 && grip.flat ? OFF_CURL.brace : OFF_CURL.free, w);
    if (fist > 0) wrapHand(l, grip, S, HANDLE[H.kind], o.slantL, w * fist);
    Q.scene.updateMatrixWorld(true);
    return slant;
  }

  dispose() {
    this.setWork(null);
    this.q?.mixer.stopAllAction();
    if (this.q) this.q.mixer.uncacheRoot(this.q.scene);
    super.dispose();
  }
}
