// The first-person arms: the soldier's own arms (the same body, skin, suit and gauntlets others see), with the fingers closed round the weapon.
// The hands stay on the weapon's holds through its bob, recoil and melee swing, and the arms reach for them from shoulders below the picture (hands.js).
//
// Units are metres from the eye. Each arm is a skinned mesh on its own skeleton, cut down to the triangles of that arm.

import * as THREE from 'three';
import { Q_ACCENT } from './q-race-data.js';
import { SOLDIER_LOOKS, BASE_PIECES } from './soldier-data.js';
import { RACE_DEFAULT_FAMILY } from './gear-data.js';
import { VIEW_ARMS, curlFor } from './arsenal-data.js';
import { handRest, closeHand, reach, rigAxes, rigPoint, gripTarget } from './hands.js';
import { loadBodyFile, loadFamily, loadTex, buildBody, makeSkeleton, pieceGeometry, skinMaterial, suitMaterial, armourMaterial } from './soldier-kit.js';

const V = () => new THREE.Vector3();

/** The triangles of `index` whose corners all hang mostly on `bones` (a set of bone indices). */
export function trianglesOn(index, skinIndex, skinWeight, bones) {
  const on = (v) => { let s = 0; for (let k = 0; k < 4; k++) if (bones.has(skinIndex[v * 4 + k])) s += skinWeight[v * 4 + k]; return s > 0.6; };
  const out = [];
  for (let i = 0; i < index.length; i += 3) if (on(index[i]) && on(index[i + 1]) && on(index[i + 2])) out.push(index[i], index[i + 1], index[i + 2]);
  return out;
}

/** A geometry sharing `geo`'s vertices with only one arm's triangles, or null when it has none there. */
export function armOf(geo, bones) {
  const t = trianglesOn(geo.index.array, geo.attributes.skinIndex.array, geo.attributes.skinWeight.array, bones);
  if (!t.length) return null;
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
  g.setIndex(t);
  return g;
}
/** Free what only an arm has. Disposing a geometry also frees the GPU buffers of its attributes, and these belong to the body: let go of them first. */
export function freeArm(g) {
  for (const k of Object.keys(g.attributes)) g.deleteAttribute(k);
  g.dispose();
}

/**
 * The first-person arms of a soldier: { group, setWeapon(weaponObject), setHands(worn piece), follow(weaponObject), dispose }. `look` is pickLook's
 * result; `hands` the worn gauntlets ({ f, t }), null for none, undefined for the race's own. The arms appear once their files are loaded.
 */
export function makeArms(faction, look, hands) {
  const group = new THREE.Group(), arms = {}, made = [];
  group.name = 'q-arms';
  let gone = false, want = hands === undefined ? { f: RACE_DEFAULT_FAMILY[look.race] || 'weave', t: 1 } : hands, turn = 0;
  for (const side of ['right', 'left']) { arms[side] = new THREE.Group(); arms[side].rotation.y = Math.PI; arms[side].visible = false; group.add(arms[side]); }
  let parts = null, held = null;
  /** Hands onto the weapon where it stands now. A shoulder comes along when the arm is too short: it is never in the picture. */
  const pose = () => {
    if (!parts || !held) return;
    const H = held.userData.holds, size = held.scale.x;
    for (const [side, s, hold] of [['right', 1, H.right], ['left', -1, H.left]]) {
      const arm = arms[side], { hand } = parts[side];
      arm.visible = !!hold;
      if (!hold) continue;
      const shoulder = V().set(VIEW_ARMS.shoulder[0] * s, VIEW_ARMS.shoulder[1], VIEW_ARMS.shoulder[2]), q = new THREE.Quaternion(), turn = new THREE.Quaternion().setFromAxisAngle(V().set(0, 1, 0), Math.PI);
      arm.scale.setScalar(size); arm.position.set(0, 0, 0); arm.updateMatrix();
      // the weapon in the arm's own axes: turned half round, in body metres
      const pos = held.position.clone().applyQuaternion(turn).divideScalar(size); q.copy(turn).multiply(held.quaternion);
      const g = gripTarget(hand, hold, pos, q, 1), from = shoulder.clone().applyQuaternion(turn).divideScalar(size), gap = g.wrist.clone().sub(from), len = (hand.a + hand.b) * 0.97;
      if (gap.length() > len) from.addScaledVector(gap.normalize(), g.wrist.distanceTo(from) - len);
      arm.updateMatrixWorld(true);
      const R = rigAxes(arm), move = from.sub(rigPoint(R, hand.bones[0]));
      arm.children[0].position.add(move); arm.updateMatrixWorld(true);
      closeHand(hand, curlFor(H.kind, side, hold.palm[1] > 0.5), 1, hold);
      reach(hand, g.wrist, V().set(VIEW_ARMS.elbow[0] * s, VIEW_ARMS.elbow[1], VIEW_ARMS.elbow[2]).applyQuaternion(turn), g.q, R);
    }
  };
  const mesh = (side, geo, mat, skeleton, parent) => {
    if (!geo) return null;
    const m = new THREE.SkinnedMesh(geo, mat);
    m.frustumCulled = false; m.userData.shared = true; m.bind(skeleton, new THREE.Matrix4()); parent.add(m); made.push(geo);
    return m;
  };
  const sexFile = look.body === 'female' ? 'f' : 'm', S = (SOLDIER_LOOKS[look.race] || SOLDIER_LOOKS.terran)[look.body === 'female' ? 'female' : 'male'], skin = S.skins[look.skin] || S.skins.light;
  const ready = Promise.all([loadBodyFile(), loadTex(`skin-${skin}`, true), loadTex('suit-n'), loadTex('suit-m')]).then(([file, map, n, k]) => {
    if (gone) return null;
    const body = buildBody(file, `${SOLDIER_LOOKS[look.race] ? look.race : 'terran'}-${sexFile}`), mats = { skin: skinMaterial(skin, map, look.tint, look.glow && { color: Q_ACCENT[faction]?.light, intensity: look.glow.intensity }), suit: suitMaterial(faction, n, k)};
    const built = {};
    for (const [side, s] of [['right', 'r'], ['left', 'l']]) {
      const { root, skeleton } = makeSkeleton(body), bones = new Set(body.names.flatMap((b, i) => (new RegExp(`^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky).*_${s}$`).test(b) ? [i] : [])));
      const hand = handRest(new Map(skeleton.bones.map((b) => [b.name, b])), s, body.id);
      arms[side].add(root);
      for (const part of ['skin', 'suit']) mesh(side, armOf(body.geo[part][0], bones), mats[part], skeleton, arms[side]);
      built[side] = { bones, skeleton, hand };
    }
    parts = built; pose();
    return { body, built };
  });
  const dressHands = async () => {
    const mine = ++turn, R = await ready, w = want?.f ? want : BASE_PIECES.includes('hands') ? { f: 'base', t: 1 } : null;
    if (!R || gone) return;
    const fam = w && await loadFamily(w.f);
    if (gone || mine !== turn) return;
    for (const side of ['right', 'left']) {
      const b = R.built[side];
      for (const m of arms[side].children.filter((o) => o.userData.gauntlet)) arms[side].remove(m);
      const geo = fam && pieceGeometry(R.body, w.f, 'hands', fam.file);
      const m = geo && mesh(side, armOf(geo[0], b.bones), armourMaterial(faction, w.f, w.t || 1, fam), b.skeleton, arms[side]);
      if (m) m.userData.gauntlet = true;
    }
  };
  const done = dressHands().catch((e) => console.warn('first-person arms not loaded', e.message));
  return {
    group, arms, ready: done,
    /** The weapon in hand (viewmodel.js gunModel) or null: its holds say where the hands go. */
    setWeapon(obj) { held = obj || null; group.visible = !!held; pose(); },
    /** The gauntlets changed: { f, t } or null. */
    setHands(piece) { if (piece?.f === want?.f && piece?.t === want?.t) return; want = piece || null; dressHands().catch(() => {}); },
    /** Follow the weapon through its bob, kick and swing. */
    follow(obj) { if (obj) { held = obj; pose(); } },
    dispose() { gone = true; made.forEach(freeArm); },
  };
}
