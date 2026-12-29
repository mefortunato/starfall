// The first-person arms: the soldier's own arms (the same body, skin, suit and gauntlets others see), with the fingers closed round the weapon.
// The hands stay on the weapon's holds through its bob, recoil and melee swing, and the arms reach for them from shoulders below the picture (hands.js).
//
// Units are metres from the eye. Each arm is a skinned mesh on its own skeleton, cut down to the triangles of that arm.

import * as THREE from 'three';
import { Q_ACCENT } from './q-race-data.js';
import { SOLDIER_LOOKS, BASE_PIECES } from './soldier-data.js';
import { RACE_DEFAULT_FAMILY } from './gear-data.js';
import { OFF_HOLDS, OFF_CURL, SWORD_GRIP, MELEE_GRIP } from './blade-moves-data.js';
import { VIEW_ARMS, VIEW_BLADE_ARMS, HANDLE, curlFor } from './arsenal-data.js';
import { handRest, closeHand, reach, rigAxes, rigPoint, rigTurn, gripLean, gripTarget, swordGrip, settleArm, wristBend } from './hands.js';
import { wrapHand } from './hand-wrap.js';
import { easyPole, bendArm, handTurn, offHand, secondHand } from './arm-pose.js';
import { loadBodyFile, loadFamily, loadTex, buildBody, makeSkeleton, pieceGeometry, skinMaterial, suitMaterial, armourMaterial } from './soldier-kit.js';

const V = () => new THREE.Vector3(), _away = V();
/** How much longer the upper arm may be in a wide swing, so that its cut end never comes into the picture. */
const ARM_STRETCH = 1.7;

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
export function makeArms(faction, look, hands, cosmetics = null) {
  const group = new THREE.Group(), arms = {}, made = [];
  group.name = 'q-arms';
  let gone = false, want = hands === undefined ? { f: RACE_DEFAULT_FAMILY[look.race] || 'weave', t: 1 } : hands, turn = 0;
  for (const side of ['right', 'left']) { arms[side] = new THREE.Group(); arms[side].rotation.y = Math.PI; arms[side].visible = false; group.add(arms[side]); }
  let parts = null, held = null, fight = null, fresh = true;
  /** Hands onto the weapon where it stands now. A shoulder comes along when the arm is too short: it is never in the picture. */
  const pose = () => {
    if (!parts || !held) return;
    const H = held.userData.holds, size = held.scale.x, A = fight ? VIEW_BLADE_ARMS : VIEW_ARMS, on = fight ? Math.max(fight.grip, fight.brace) : 0, take = fight && fight.hold[fight.grip > fight.brace ? 'grip' : 'brace'];
    for (const [side, s, hold] of [['right', 1, H.right], ['left', -1, on > 0.02 ? OFF_HOLDS[take] : H.left]]) {
      const arm = arms[side], { hand } = parts[side];
      arm.visible = !!hold;
      if (!hold) continue;
      const shoulder = V().set(A.shoulder[0] * s, A.shoulder[1], A.shoulder[2]), q = new THREE.Quaternion(), turn = new THREE.Quaternion().setFromAxisAngle(V().set(0, 1, 0), Math.PI);
      arm.scale.setScalar(size); arm.position.set(0, 0, 0); arm.updateMatrix();
      // the weapon in the arm's own axes: turned half round, in body metres
      const pos = held.position.clone().applyQuaternion(turn).divideScalar(size); q.copy(turn).multiply(held.quaternion);
      const from = shoulder.clone().applyQuaternion(turn).divideScalar(size), pole = V().set(A.elbow[0] * s, A.elbow[1], A.elbow[2]).applyQuaternion(turn), left = side === 'left';
      hand.span ??= hand.a; hand.elbow ??= hand.bones[1].position.clone();
      let g, easy = 0, frame = null, slant = fight ? (left ? fight.slantL : fight.slant) : 0;
      if (fight) {
        // while fighting the move says how the forearm lies and rolls; the rest of the arm follows from it, out of the picture
        const fore = left ? fight.poleL : fight.pole;
        if (left) {   // off the weapon it goes down out of the picture (the arm's axes are turned half round)
          hand.flare = fight.flareL;
          const near = secondHand(hand, hold, pos, q, 1, hold.flat ? fight.flatL : fight.spinL, fight.slantL).wrist.add(_away.set(0.25, -0.75, 0)), J = offHand(hand, OFF_HOLDS, { ...fight, free: 1 - on }, pos, q, 1, near, { roll: fight.rollL, flex: 0, radial: 0 }, (W) => bendArm(hand, from, W, null, fore));
          frame = bendArm(hand, from, J.wrist, null, fore).q; g = { wrist: J.wrist, q: frame.clone().multiply(handTurn(hand, J.roll, J.flex, J.radial)) }; easy = J.roll;
        } else { hand.flare = fight.flare; slant += gripLean(hand, hold) - fight.seat; g = gripTarget(hand, hold, pos, q, 1, slant); frame = bendArm(hand, from, g.wrist, null, fore).q; easy = -fight.roll; }
        const e = g.wrist.clone().addScaledVector(fore, -hand.b), k = Math.min(ARM_STRETCH, Math.max(1, from.distanceTo(e) / hand.span)); hand.a = hand.span * k; hand.bones[1].position.copy(hand.elbow).multiplyScalar(k); from.sub(e).setLength(hand.a).add(e); pole.copy(e).sub(from);
      } else {
        const melee = !left && MELEE_GRIP[H.kind];
        g = melee ? swordGrip(hand, hold, pos, q, 1, from, pole, { ...SWORD_GRIP, keep: melee }) : gripTarget(hand, hold, pos, q, 1);
        if (melee) held.quaternion.copy(turn).invert().multiply(g.quat);
        if (!melee) pole.copy(easyPole(hand, from, g.wrist, pole, g.q, 1 / 60, fresh));
        if (hand.a !== hand.span) { hand.a = hand.span; hand.bones[1].position.copy(hand.elbow); }
        const gap = g.wrist.clone().sub(from), len = (hand.a + hand.b) * 0.97;
        if (gap.length() > len) from.addScaledVector(gap.normalize(), g.wrist.distanceTo(from) - len);
      }
      arm.updateWorldMatrix(true, true);   // the camera has moved since the last picture: camera, arm and bones must all stand in the same moment
      const R = rigAxes(arm), move = from.sub(rigPoint(R, hand.bones[0]));
      arm.children[0].position.add(move); arm.updateMatrixWorld(true);
      closeHand(hand, left && on ? OFF_CURL[hold.flat ? 'brace' : 'free'] : curlFor(H.kind, side, hold.palm[1] > 0.5), 1, hold);
      if (HANDLE[H.kind] && !hold.flat) wrapHand(hand, hold, 1, HANDLE[H.kind], fight ? slant : g.tilt || 0, left ? Math.min(1, Math.max(0, on * 2.5 - 1.5)) : 1);
      reach(hand, g.wrist, pole, g.q, R, 1, easy, frame); settleArm(hand);
    }
    fresh = !!fight;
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
      const { root, skeleton } = makeSkeleton(body), bones = new Set(body.names.flatMap((b, i) => (new RegExp(`^(upperarm|lowerarm|foretwist|hand|thumb|index|middle|ring|pinky).*_${s}$`).test(b) ? [i] : [])));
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
      const m = geo && mesh(side, armOf(geo[0], b.bones), armourMaterial(faction, w.f, w.t || 1, fam, cosmetics && { cos: cosmetics, slot: 'hands', body: R.body, piece: geo[0] }), b.skeleton, arms[side]);
      if (m) m.userData.gauntlet = true;
    }
  };
  const done = dressHands().catch((e) => console.warn('first-person arms not loaded', e.message));
  return {
    group, arms, ready: done,
    /** The weapon in hand (viewmodel.js gunModel) or null: its holds say where the hands go. */
    setWeapon(obj) { held = obj || null; fresh = true; group.visible = !!held; pose(); },
    /** The gauntlets changed: { f, t } or null. */
    setHands(piece) { if (piece?.f === want?.f && piece?.t === want?.t) return; want = piece || null; dressHands().catch(() => {}); },
    /** Follow the weapon through its bob, kick and swing. */
    /** `moves`: the blade layer's present pose (blade-moves.js), which may want the left hand on the weapon. */
    follow(obj, moves = null) { if (obj) { held = obj; fight = moves; pose(); } },
    /** The bend of a wrist now (hands.js wristBend; the arm's axes are the camera's turned half round), for tools and tests. */
    wrist(side = 'right', turn = false) { return parts && (turn ? rigTurn(rigAxes(arms[side]), parts[side].hand.bones[1]) : wristBend(parts[side].hand, rigAxes(arms[side]))); },
    /** The two arms' measurements (hands.js handRest) as they stand, or null while loading: { r, l }; an arm out of the picture is left out. */
    hands() { return parts && Object.fromEntries([['r', 'right'], ['l', 'left']].filter(([, k]) => arms[k].visible).map(([s, k]) => [s, parts[k].hand])); },
    dispose() { gone = true; made.forEach(freeArm); },
  };
}
