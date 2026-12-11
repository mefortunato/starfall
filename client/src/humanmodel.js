// Loads the race character models (GLB files built by tools/characters/build_races.py) and
// drives their Mixamo-standard skeletons procedurally, using the same gait parameters as the
// rest of the character system.
//
// Bone rotations are expressed in model space: "swing" turns a limb about the horizontal axis
// perpendicular to it in the character's frontal plane (positive = bottom of the limb swings
// backwards, the same convention as the procedural rig), so the code doesn't depend on how each
// bone's local axes happen to be oriented.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { clusterDecimate, BUDGET_TUNING } from './render-budget.js';
import { dimsFromRest } from './locomotion.js';
import { ActorLook } from './actor-look.js';
import { fitRaceModel } from './race-fit.js';
import { RACE_FIT } from './race-fit-data.js';
import { COAT } from './coat-data.js';
import { Coat, addTrousers } from './coat.js';

const BOUNDS_MARGIN = 0.8; // m: how far a limb can swing outside the rest-pose bounding sphere
const MODEL_SCALE = 1.08; // models are built at real-world size; nudge up for readability
const cache = new Map();  // race id -> Promise<gltf | null>
const loader = new GLTFLoader();

/** Start loading a race model (once). Resolves to null if the file is missing or broken. */
export function loadRaceModel(race) {
  if (!cache.has(race)) {
    cache.set(race, loader.loadAsync(`/models/${race}.glb`).then((gltf) => {
      gltf.scene.userData.race = race;
      fitRaceModel(gltf.scene, race);          // M.3f: per-race proportions (race-fit-data.js), once per cached model
      return gltf;
    }).catch((err) => {
      console.warn(`Character model for "${race}" unavailable, using the built-in model.`, err);
      return null;
    }));
  }
  return cache.get(race);
}

// Clustered copies of a source geometry per grid resolution (shared by every clone of a race).
const lodCache = new WeakMap();
function lodGeometry(geo, res) {
  let byRes = lodCache.get(geo);
  if (!byRes) lodCache.set(geo, byRes = new Map());
  let g = byRes.get(res);
  if (!g) {
    g = geo.groups?.length > 1 ? geo : clusterDecimate(geo, res);
    byRes.set(res, g);
  }
  return g;
}

const Z = new THREE.Vector3(0, 0, 1);
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _qy = new THREE.Quaternion();
const _qz = new THREE.Quaternion();
const _qpost = new THREE.Quaternion();

/** One driven bone: remembers its rest pose and its model-space rest orientation. */
class Joint {
  constructor(bone, child) {
    this.bone = bone;
    this.restLocal = bone.quaternion.clone();
    this.restWorld = bone.getWorldQuaternion(new THREE.Quaternion());
    this.restWorldInv = this.restWorld.clone().invert();
    this.base = new THREE.Quaternion(); // fixed model-space offset (e.g. lowering A-pose arms)
    // Swing axis: perpendicular to the bone, horizontal-ish, in the frontal plane.
    if (child) {
      const dir = child.getWorldPosition(_v).sub(bone.getWorldPosition(_v2)).normalize();
      this.dir = dir.clone();
      this.axis = new THREE.Vector3().crossVectors(Z, dir);
      if (this.axis.lengthSq() < 1e-4) this.axis.copy(X);
      this.axis.normalize();
    } else {
      this.axis = X.clone();
    }
  }

  /**
   * Apply base offset, then a swing about the joint's axis, then an optional extra rotation (`extra` is applied
   * after the swing, `post` before it; both are model-space rotations in the parent's frame).
   */
  pose(swing, extra = null, post = null) {
    _q.setFromAxisAngle(this.axis, swing).multiply(this.base);
    if (post) _q.multiply(post);
    if (extra) _q.premultiply(extra);
    // local = restLocal * (restWorld^-1 * qModel * restWorld)
    _q2.copy(this.restWorldInv).multiply(_q).multiply(this.restWorld);
    this.bone.quaternion.copy(this.restLocal).multiply(_q2);
  }
}

export class HumanModel {
  /** faction: 'aurex' | 'unbound' | null picks the armour tint and accent trim (actor-look.js). */
  constructor(gltf, faction = null) {
    this.scene = SkeletonUtils.clone(gltf.scene);
    const race = gltf.scene.userData.race;
    this.scale = MODEL_SCALE * (RACE_FIT[race]?.scale ?? 1);
    this.scene.scale.setScalar(this.scale);
    this.scene.updateMatrixWorld(true);

    const bones = new Map();
    this.parts = []; // skinned meshes, for level of detail
    this.lod = 0;
    this.scene.traverse((o) => {
      if (o.isBone) bones.set(o.name.replace(/^mixamorig:?/, ''), o);
      if (o.isMesh) {
        o.castShadow = true;
        if (o.isSkinnedMesh) {
          // Skinned meshes move outside their bind-pose bounds: cull against a fixed, generous sphere
          // (computed once from the rest pose) instead of never culling.
          o.skeleton.update();
          o.computeBoundingSphere();
          const sc = _v.setFromMatrixScale(o.matrixWorld).x || 1;
          o.boundingSphere.radius += BOUNDS_MARGIN / sc;
          this.parts.push({ mesh: o, geo0: o.geometry, small: o.geometry.index.count / 3 < BUDGET_TUNING.smallPartTris });
        } else o.frustumCulled = false;
      }
    });
    const b = (n) => bones.get(n);
    const J = (n, child) => (b(n) ? new Joint(b(n), child && b(child)) : null);

    this.legs = ['Left', 'Right'].map((s) => [J(`${s}UpLeg`, `${s}Leg`), J(`${s}Leg`, `${s}Foot`), J(`${s}Foot`)]);
    this.arms = ['Left', 'Right'].map((s) => [J(`${s}Arm`, `${s}ForeArm`), J(`${s}ForeArm`, `${s}Hand`)]);
    this.spine = [J('Spine'), J('Spine1'), J('Spine2')];
    this.head = J('Head');
    this.hands = ['Left', 'Right'].map((s) => b(`${s}Hand`));   // for the weapon grip (character.js)
    this.hips = J('Hips');

    // Lower the arms from the modelling A-pose to hang relaxed at the sides, elbows soft.
    for (const [upper, fore] of this.arms) {
      const side = Math.sign(upper.dir.x) || 1;
      const target = new THREE.Vector3(side * 0.16, -1, 0.04).normalize();
      upper.base.setFromUnitVectors(upper.dir, target);
      upper.axis.crossVectors(Z, target).normalize();
      // The forearm inherits the shoulder's rotation; its flexion axis rotates with it.
      fore.axis.crossVectors(Z, fore.dir).normalize();
    }

    // Lumen: the procedural coat skirt and trousers replace the sculpted robe's lower half (race-fit.js cuts it).
    this.coat = null;
    if (COAT[race] && this.legs[0][0] && this.legs[0][1] && this.hips) {
      const k = 1 / this.scale, wpos = (n) => b(n).getWorldPosition(new THREE.Vector3());
      const hipsW = wpos('Hips'), upL = wpos('LeftUpLeg'), kneeL = wpos('LeftLeg'), upR = wpos('RightUpLeg'), kneeR = wpos('RightLeg');
      const q = (n) => b(n).getWorldQuaternion(new THREE.Quaternion());
      const rest = { hipsY: hipsW.y * k, kneeY: kneeL.y * k, thigh: upL.distanceTo(kneeL) * k };
      this.coat = new Coat(race, b('Hips'), q('Hips'), rest);
      const trouser = new THREE.MeshStandardMaterial({ color: COAT[race].trouserColor, roughness: 0.8, metalness: 0.05 });
      trouser.name = 'Human.coat-trousers';
      this.coat.trouser = trouser;
      const e = (side, up, knee, foot, kind, closeEnd) => ({ bone: b(`${side}${kind === 'thigh' ? 'UpLeg' : 'Leg'}`), restQ: q(`${side}${kind === 'thigh' ? 'UpLeg' : 'Leg'}`), vec: (kind === 'thigh' ? knee.clone().sub(up) : foot.clone().sub(knee)).multiplyScalar(k), kind, closeEnd });
      this.coat.legMeshes = addTrousers(race, [
        e('Left', upL, kneeL, wpos('LeftFoot'), 'thigh', true), e('Left', upL, kneeL, wpos('LeftFoot'), 'shin', false),
        e('Right', upR, kneeR, wpos('RightFoot'), 'thigh', true), e('Right', upR, kneeR, wpos('RightFoot'), 'shin', false),
      ], trouser);
    }

    this.height = new THREE.Box3().setFromObject(this.scene).max.y;
    // Own, patched copies of the materials: faction tint, accent trim, rim light, hit flash and dissolve (V.4).
    this.look = new ActorLook(this, faction);
    // Leg measurements in the rest pose, for the locomotion solver (metres, y up from the soles).
    const wp = (n) => b(n)?.getWorldPosition(new THREE.Vector3());
    const pos = { upLegL: wp('LeftUpLeg'), upLegR: wp('RightUpLeg'), kneeL: wp('LeftLeg'), footL: wp('LeftFoot'), hips: wp('Hips') };
    this.dims = pos.upLegL && pos.upLegR && pos.kneeL && pos.footL ? dimsFromRest((n) => pos[n]) : null;
  }

  /**
   * Pose the skeleton from the locomotion state (locomotion.js): legYaw (the pelvis's turn away from where the torso
   * aims), pelvisRoll, legs[side] = { hip, knee, ankle, abd }, arms[side] = { shoulder, elbow }, lean, sway, chestYaw
   * (the chest's own yaw, which the spine reaches by counter-twisting the pelvis), headPitch.
   */
  apply(p, ctx = null) {
    const yaw = p.legYaw || 0;
    if (this.hips) {
      _qy.setFromAxisAngle(Y, yaw);
      _qz.setFromAxisAngle(Z, p.pelvisRoll || 0);
      this.hips.pose(0, _qy.multiply(_qz));
    }
    for (let s = 0; s < 2; s++) {
      const [hip, knee, foot] = this.legs[s];
      const L = p.legs[s], abd = L.abd || 0;
      _qz.setFromAxisAngle(Z, abd);
      hip?.pose(L.hip, _qz);
      knee?.pose(L.knee);
      _qpost.setFromAxisAngle(Z, -abd);
      _qy.setFromAxisAngle(Y, L.yaw || 0);                 // the foot's own yaw: pinned while the body pivots over it
      foot?.pose(L.ankle, _qy, _qpost);
      const [upper, fore] = this.arms[s];
      const A = p.arms[s];
      upper?.pose(A.shoulder);
      fore?.pose(-A.elbow);                                // elbow bends forwards (negative swing)
    }
    // The spine carries the pelvis's turn back round to where the chest should face.
    const parts = [0.4, 0.35, 0.25], twist = (p.chestYaw || 0) - yaw;
    this.spine.forEach((j, i) => {
      _qy.setFromAxisAngle(Y, twist * (p.twistShare?.[i] ?? parts[i]));
      if (i === 0) { _q.setFromAxisAngle(Z, p.sway); _qy.multiply(_q); }
      j?.pose(p.lean * parts[i], _qy);
    });
    this.head?.pose(-p.lean * 0.6 + p.headPitch);
    if (this.coat && this.dims) {
      const d = this.dims, legs = p.legs.map((L) => ({ a: -(L.hip + d.thighRest), kf: L.knee + d.kneeRest }));
      this.coat.update(ctx?.dt ?? 0, { x: ctx?.vx ?? 0, z: ctx?.vz ?? 0 }, legs);
    }
  }

  /** World position of a hand (0 left, 1 right) once the pose has been applied and the matrices updated. */
  handWorld(side, out) {
    const h = this.hands[side];
    return h ? h.getWorldPosition(out) : null;
  }

  /**
   * Level of detail: 0 the original meshes, 1 and 2 vertex-clustered copies (res[level] = grid
   * cells along the longest axis). Small parts (eyebrows, lashes) are dropped from tiers 1 and 2,
   * and tier 2 casts no shadow.
   */
  setLod(level, res) {
    if (level === this.lod && res === this.lodRes) return;
    this.lod = level;
    this.lodRes = res;
    for (const p of this.parts) {
      const m = p.mesh;
      if (level === 0 || !res?.[level]) { m.geometry = p.geo0; m.visible = true; }
      else if (p.small) m.visible = false;
      else { m.geometry = lodGeometry(p.geo0, res[level]); m.visible = true; }
      m.castShadow = level < 2;
    }
  }

  dispose() {
    // Geometry and textures are shared with the cached original; only the clone and its materials go.
    this.look.dispose();
    this.coat?.dispose();
    this.coat?.trouser?.dispose();
    this.scene.removeFromParent();
  }
}
