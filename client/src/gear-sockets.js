// Track G.4 (was Q.3 + Q.5): per-piece socketed armor meshes and tier materials on QCharacter.
//
// Each of the 6 armor slots (`head`, `shoulders`, `chest`, `hands`, `legs`, `feet`) builds its own
// rigid-skinned geometry per (bodyKey, faction, piece, family), cached once, and applies tier-scaled
// materials (`TIER_VISUALS`). Empty slots leave the bodysuit visible.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Q_ARMOUR, Q_PATCHES, Q_FACTIONS } from './q-character-data.js';
import { Q_ARMOUR_STYLES, Q_HELMS } from './q-race-data.js';
import {
  ARMOR_PIECES, PIECE_PARTS, GEAR_FAMILIES, TIER_VISUALS,
} from './gear-data.js';
import {
  BUILD, Pieces, contextFor, bakeParts, skinItems, armourMaterial, wearArmour, san,
} from './q-armour.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const eul = (x = 0, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
const M4 = (pos, quat, scale) => new THREE.Matrix4().compose(pos, quat || new THREE.Quaternion(), scale || v3(1, 1, 1));
const rbox = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 2, r ?? Math.min(w, h, d) * 0.25);

const TORSO_PATCH_BONES = new Set(['spine_03', 'spine_02']);
const LEG_PATCH_BONES = new Set(['thigh_r', 'calf_l']);

/** Resolve the helm key in Q_HELMS for a family and player look. */
export function resolveHelmKey(family, look) {
  const F = GEAR_FAMILIES[family] || GEAR_FAMILIES.weave;
  return look?.open && F.helmOpen ? F.helmOpen : F.helm;
}

/** True if the family's helm leaves the face/hair open. */
export function helmIsOpen(family, look) {
  const key = resolveHelmKey(family, look);
  return !!Q_HELMS[key]?.open;
}

/**
 * Pure list of part specs for one `(piece, family, look)`.
 * Returns `{ specs, patches }` where `specs` are builders in `q-armour.js` BUILD.
 */
export function specsForPiece(piece, family, look = null) {
  const F = GEAR_FAMILIES[family] || GEAR_FAMILIES.weave;
  const S = Q_ARMOUR_STYLES[F.style] || Q_ARMOUR_STYLES.standard;
  const ids = PIECE_PARTS[piece] || [];
  const skip = new Set(F.skip || []);
  const specs = [];
  for (const id of ids) {
    if (skip.has(id)) continue;
    const base = Q_ARMOUR.find((p) => p.id === id);
    if (!base) continue;
    const spec = { ...base, ...(S.over?.[id] || {}), ...(F.over?.[id] || {}) };
    if (spec.kind === 'helmet') spec.helm = resolveHelmKey(family, look);
    specs.push(spec);
  }
  for (const extra of F.add || []) {
    if (extra.piece === piece) specs.push({ ...extra });
  }
  return { specs, patches: !!F.patches && (piece === 'chest' || piece === 'legs') };
}

const tierMatCache = new Map();

/**
 * Material for `(faction, key, tier)`: tiers 1..5 adjust `trim` metalness/roughness/emissive
 * and scale `glow` / `visor` emissive intensity. `plate`, `dark`, `patch` share base materials.
 */
export function tierMaterial(faction, key, tier = 1) {
  const t = clamp(Math.round(tier || 1), 1, 5);
  if (key !== 'trim' && key !== 'glow' && key !== 'visor') return armourMaterial(faction, key);
  const id = `${faction}|${key}|${t}`;
  if (tierMatCache.has(id)) return tierMatCache.get(id);
  const base = armourMaterial(faction, key);
  const tv = TIER_VISUALS[t] || TIER_VISUALS[1];
  const F = Q_FACTIONS[faction] || Q_FACTIONS.aurex;
  const m = base.clone();
  if (key === 'trim') {
    m.metalness = clamp((m.metalness ?? 0.5) + tv.trimMetal, 0, 1);
    m.roughness = clamp((m.roughness ?? 0.5) + tv.trimRough, 0.05, 1);
    if (tv.trimEmissive > 0 && F.glow?.emissive) {
      m.emissive = new THREE.Color(F.glow.emissive);
      m.emissiveIntensity = tv.trimEmissive;
    }
  } else if (key === 'glow') {
    m.emissiveIntensity = (base.emissiveIntensity ?? 2.0) * tv.glowScale;
  } else if (key === 'visor') {
    m.emissiveIntensity = (base.emissiveIntensity ?? 0.4) * tv.visorScale;
  }
  tierMatCache.set(id, m);
  return m;
}

const pieceSkinCache = new Map();

/**
 * Cached rigid-skinned geometries `[{ mat, geo }]` for one `(bodyKey, faction, piece, family, open)`.
 */
export function skinnedPiece(template, bodyKey, faction, piece, family, look = null) {
  const open = piece === 'head' && helmIsOpen(family, look) ? 1 : 0;
  const key = `${bodyKey}|${faction}|${piece}|${family}|${open}`;
  if (pieceSkinCache.has(key)) return pieceSkinCache.get(key);
  const ctx = contextFor(template, bodyKey, faction);
  const P = new Pieces();
  const { specs, patches } = specsForPiece(piece, family, look);
  for (const spec of specs) BUILD[spec.kind]?.(P, spec, ctx);
  if (patches) {
    const allow = piece === 'chest' ? TORSO_PATCH_BONES : LEG_PATCH_BONES;
    for (const p of Q_PATCHES) {
      if (!allow.has(p.bone)) continue;
      const pts = ctx.groups.get(san(p.bone)) || [];
      if (!pts.length) continue;
      const b = new THREE.Box3();
      for (const pt of pts) b.expandByPoint(pt);
      const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
      const at = c.clone().add(v3(p.at[0] * s.x, p.at[1] * s.y, p.at[2] * s.z + s.z * 0.1));
      P.add(p.bone, 'patch', rbox(p.size[0], p.size[1], 0.03, 0.006), M4(at, eul(0, 0, p.rot)));
    }
  }
  const baked = bakeParts(P, ctx);
  const skinned = skinItems(template, baked);
  pieceSkinCache.set(key, skinned);
  return skinned;
}

/**
 * Remove existing armor meshes from `scene` and attach socketed pieces for `worn`.
 * When `worn == null`, falls back to the race-default full suit (`wearArmour`).
 * When `worn` is an object (`{ head?: { f, t }, ... }`), empty slots show the bodysuit.
 */
export function wearGear(scene, look, template, worn = null) {
  if (worn == null) return wearArmour(scene, look, template);
  let body = null;
  const old = [];
  scene.traverse((o) => {
    if (!body && o.isSkinnedMesh && o.userData.qrole === 'body') body = o;
    if (o.isMesh && o.userData.qrole === 'armour') old.push(o);
  });
  for (const m of old) m.parent?.remove(m);
  if (!body) return [];

  const meshes = [];
  for (const piece of ARMOR_PIECES) {
    const entry = worn[piece];
    if (!entry || !entry.f) continue;
    const items = skinnedPiece(template, look.bodyKey, look.faction, piece, entry.f, look);
    for (const it of items) {
      const m = new THREE.SkinnedMesh(it.geo, tierMaterial(look.faction, it.mat, entry.t ?? 1));
      m.castShadow = true;
      m.frustumCulled = false;
      m.name = `armour-${it.mat}`;
      m.userData.qrole = 'armour';
      m.userData.qpiece = piece;
      m.position.copy(body.position);
      m.quaternion.copy(body.quaternion);
      m.scale.copy(body.scale);
      body.parent.add(m);
      m.bind(body.skeleton, body.bindMatrix);
      meshes.push(m);
    }
  }

  // Show hair when no helmet is worn or when the worn helmet is open-faced.
  const headWorn = worn.head;
  const showHair = !headWorn || !headWorn.f || helmIsOpen(headWorn.f, look);
  scene.traverse((o) => {
    if (o.isMesh && o.userData.qrole === 'hair') o.visible = showHair;
  });

  return meshes;
}
