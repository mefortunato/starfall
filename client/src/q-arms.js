// Track Q.4: the first-person arms. The soldier's own forearms in the view model, in the armour of the race and faction: sleeve (bodysuit),
// bracer or gauntlet (Q_ARMS styles in q-race-data.js), and a hand in the soldier's skin tone. They hang on the weapon (they follow its
// bob, recoil and melee swing) and leave the picture at the bottom of the screen.
//
// Units are the view-model root's (the root is scaled 0.55 in viewmodel.js); an arm is built along +Z from the wrist, so `lookAt` the
// elbow point turns it.

import * as THREE from 'three';
import { Q_ARMS, Q_SKIN_RGB, Q_ACCENT, Q_RACE_LOOK } from './q-race-data.js';
import { Q_FACTIONS } from './q-character-data.js';
import { armourMaterial } from './q-armour.js';

// Where the hands are, relative to the weapon's model origin (its grip), and where the elbows are (off the bottom of the screen).
export const Q_ARMS_PLACE = {
  right: { hand: [0.0, -0.06, 0.04], elbow: [0.34, -0.62, 0.95] },
  left: { hand: [0.0, -0.05, -0.3], elbow: [-0.45, -0.62, 0.9] },
};

const mats = new Map();
function mat(id, make) { if (!mats.has(id)) mats.set(id, make()); return mats.get(id); }
const shared = (m) => { m.userData.shared = true; return m; };   // (disposeGun in viewmodel.js frees geometry that is not shared)

function buildArm(style, faction, look, side) {
  const A = Q_ARMS[style] || Q_ARMS.standard, F = Q_FACTIONS[faction] || Q_FACTIONS.aurex, acc = Q_ACCENT[faction] || Q_ACCENT.aurex;
  const g = new THREE.Group();
  const add = (geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
    shared(mesh);
    g.add(mesh);
    return mesh;
  };
  const skin = mat(`skin|${look.skin}|${look.tint}|${look.glow ? faction : '-'}`, () => {
    const c = new THREE.Color(Q_SKIN_RGB[look.skin] || Q_SKIN_RGB.light);
    if (look.tint) c.multiply(new THREE.Color(look.tint));
    const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0 });
    if (look.glow) { m.emissive = new THREE.Color(acc.light); m.emissiveIntensity = look.glow.intensity * 0.9; }
    return m;
  });
  const suit = mat(`suit|${faction}`, () => new THREE.MeshStandardMaterial({ color: F.suit, roughness: 0.72, metalness: 0.15 }));
  const plate = armourMaterial(faction, 'plate'), trim = armourMaterial(faction, 'trim'), dark = armourMaterial(faction, 'dark'), glow = armourMaterial(faction, 'glow');
  const h = A.hand, sx = side;
  // hand: a palm, curled fingers and a thumb (the weapon sits in them)
  add(new THREE.BoxGeometry(0.075 * h, 0.05 * h, 0.1 * h), skin, 0, 0, -0.05 * h);
  add(new THREE.BoxGeometry(0.078 * h, 0.032 * h, 0.05 * h), skin, 0, -0.035 * h, -0.095 * h, 0.5);
  add(new THREE.BoxGeometry(0.026 * h, 0.03 * h, 0.07 * h), skin, -sx * 0.05 * h, 0.012 * h, -0.07 * h, 0, sx * 0.35);
  // a glove cuff where the hand meets the bracer
  add(new THREE.CylinderGeometry(A.sleeve * 0.95, A.sleeve * 0.88, 0.05, 12).rotateX(Math.PI / 2), dark, 0, 0, 0.03);
  // bracer / gauntlet
  const bl = A.bracerLen, br = A.bracer;
  add(new THREE.CylinderGeometry(br * 1.12, br, bl, 14, 1, true).rotateX(Math.PI / 2), plate, 0, 0, 0.055 + bl / 2);
  add(new THREE.TorusGeometry(br * 1.08, 0.008, 4, 14), trim, 0, 0, 0.055 + bl);
  add(new THREE.TorusGeometry(br * 1.0, 0.008, 4, 14), trim, 0, 0, 0.06);
  add(new THREE.BoxGeometry(0.014, 0.008, bl * 0.6), glow, 0, br * 1.12 + 0.002, 0.055 + bl * 0.5);
  if (A.knuckle) {   // heavy fist plate
    add(new THREE.BoxGeometry(0.095 * h, 0.03, 0.075), plate, 0, 0.032 * h, -0.05 * h);
    add(new THREE.BoxGeometry(0.1 * h, 0.034, 0.022), trim, 0, 0.03 * h, -0.1 * h);
    add(new THREE.CylinderGeometry(br * 1.35, br * 1.2, 0.04, 14).rotateX(Math.PI / 2), dark, 0, 0, 0.055 + bl + 0.02);
  }
  if (A.fin) {   // swept blade off the back of the forearm
    const geo = new THREE.BufferGeometry().setFromPoints([[0, 0, 0.1], [0, 0, 0.1 + bl], [0, 0.0, 0.1 + bl * 0.15]].map(([x, y, z], i) => new THREE.Vector3(x, br * 1.1 + (i === 2 ? 0.12 : 0), z)));
    geo.computeVertexNormals();
    add(geo, mat(`fin|${faction}`, () => { const q = trim.clone(); q.side = THREE.DoubleSide; return q; }));
  }
  // sleeve of the bodysuit up to the elbow
  add(new THREE.CylinderGeometry(A.sleeve * 1.05, A.sleeve, 1.4, 12, 1, true).rotateX(Math.PI / 2), suit, 0, 0, 0.055 + bl + 0.7);
  if (A.lines) for (const sy of [-1, 1]) add(new THREE.BoxGeometry(0.008, 0.006, 1.1), glow, sy * A.sleeve * 0.62, A.sleeve * 0.8, 0.055 + bl + 0.55);
  if (Q_RACE_LOOK[look.race]?.skinGlow) add(new THREE.SphereGeometry(0.012, 6, 4), glow, 0, 0.03, -0.1);   // a lit node on the back of the hand
  return g;
}

/**
 * The first-person arms of a soldier: { group, setWeapon(weaponId, hasLeft), follow(weaponObject), dispose }. `look` is the pickLook
 * result of the player (skin, tint, glow); `faction` 'aurex' | 'unbound'.
 */
export function makeArms(faction, look) {
  const group = new THREE.Group();
  group.name = 'q-arms';
  const arms = { right: null, left: null };
  for (const side of ['right', 'left']) {
    const a = buildArm(look.style, faction, look, side === 'right' ? 1 : -1);
    const P = Q_ARMS_PLACE[side];
    const holder = new THREE.Group();
    holder.position.set(...P.hand);
    a.position.set(0, 0, 0);
    holder.add(a);
    holder.lookAt(new THREE.Vector3(...P.elbow));   // (the group is still at the origin, so the target is in its frame)
    group.add(holder);
    arms[side] = holder;
  }
  return {
    group, arms,
    /** Which arms to show for a weapon: both on a long gun, the right alone on a pistol, a blade or the mender. */
    setWeapon(weapon, { oneHanded = false } = {}) {
      arms.right.visible = !!weapon;
      arms.left.visible = !!weapon && !oneHanded;
    },
    /** Follow the weapon model's bob, kick and swing (position and rotation in the view-model root). */
    follow(obj) {
      if (!obj) return;
      group.position.copy(obj.position); group.quaternion.copy(obj.quaternion);
    },
    dispose() { group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); },
  };
}
