// The tools soldiers work with (systems/work.js): a mining pick and an arc welder, built from simple parts in the faction's paint. They are held where the hands
// already fit: the pick like the Breaker (its haft is as thick, hands.js holds), the welder like the Nano Mender it is built on.
// Tools point along -Z, up +Y; the pick's point is on the -Y side. `userData.muzzle` is where the work happens: the point, or the tip of the nozzle.

import * as THREE from 'three';
import { TEAMS } from '../../shared/game/data.js';
import { gunModel, disposeGun } from './viewmodel.js';
import { TOOL_PAINT } from './work-look-data.js';

const mats = new Map();
function paint(faction) {
  if (mats.has(faction)) return mats.get(faction);
  const P = TOOL_PAINT[faction], std = (color, roughness, metalness, x) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...x });
  const m = {
    body: std(P.body, 0.45, 0.15), dark: std(P.dark, 0.5, 0.4), steel: std(P.steel, 0.28, 0.9), trim: std(P.trim, 0.35, 0.7), grip: std(P.grip, 0.9, 0),
    glow: std(P.glow, 0.4, 0, { emissive: P.glow, emissiveIntensity: 1.8 }),
  };
  mats.set(faction, m);
  return m;
}
function add(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const o = new THREE.Mesh(geo, mat);
  o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true;
  g.add(o);
  return o;
}
const rod = (r1, r2, len, n = 12) => new THREE.CylinderGeometry(r1, r2, len, n).rotateX(-Math.PI / 2);   // along -Z: r1 at the far end

/** One arm of the pick's head, from the socket out along `dir` (+1 up, -1 down) and bent back toward the hands: a tapering blade of flat-sided steel. */
function tine(dir, len, bend, tipW) {
  const n = 7, pos = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, y = dir * (0.03 + len * u), z = bend * u * u, w = (0.024 * (1 - u) + tipW * u), d = 0.036 * (1 - u) + 0.004;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pos.push(sx * w, y, z + sz * d);
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + (k + 1) % 4, c = a + 4, d = b + 4; idx.push(...(dir > 0 ? [a, c, b, b, c, d] : [a, b, c, b, d, c])); }
  const e = n * 4; idx.push(...(dir > 0 ? [e, e + 2, e + 1, e, e + 3, e + 2] : [e, e + 1, e + 2, e, e + 2, e + 3]));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const flat = g.toNonIndexed(); flat.computeVertexNormals(); g.dispose();
  return flat;
}

const PICK = { head: -0.60, down: 0.27, back: 0.075 };
function pick(m) {
  const g = new THREE.Group(), z = PICK.head;
  add(g, rod(0.0175, 0.0175, 0.90), m.dark, 0, 0, -0.17);
  add(g, rod(0.0185, 0.0185, 0.13), m.grip, 0, 0, 0); add(g, rod(0.0185, 0.0185, 0.13), m.grip, 0, 0, 0.27);
  add(g, rod(0.024, 0.024, 0.02), m.trim, 0, 0, 0.345); add(g, rod(0.024, 0.026, 0.10), m.trim, 0, 0, z + 0.11);
  add(g, new THREE.BoxGeometry(0.062, 0.095, 0.095), m.body, 0, 0, z);                       // the socket, with the charge that drives the blow
  for (const s of [-1, 1]) add(g, new THREE.CylinderGeometry(0.020, 0.020, 0.012, 16).rotateZ(Math.PI / 2), m.glow, s * 0.034, 0, z);
  add(g, tine(-1, PICK.down, PICK.back, 0.004), m.steel, 0, -0.015, z);
  add(g, tine(1, 0.17, 0.045, 0.030), m.steel, 0, 0.015, z);
  add(g, new THREE.BoxGeometry(0.052, 0.012, 0.050), m.glow, 0, -0.052, z);
  g.userData.muzzle = new THREE.Vector3(0, -0.045 - PICK.down, z + PICK.back);
  const maul = gunModel('breaker', 0);                                                        // its haft is this thick, and every body's hands are fitted to it
  g.userData.holds = maul.userData.holds; disposeGun(maul);
  return g;
}

function welder(m, team) {
  const g = gunModel('mender', team), M = g.userData.muzzle, y = M.y, z = M.z;
  add(g, rod(0.017, 0.024, 0.10), m.dark, 0, y, z - 0.04); add(g, rod(0.026, 0.026, 0.018), m.trim, 0, y, z - 0.085);
  add(g, rod(0.007, 0.014, 0.11), m.steel, 0, y, z - 0.145); add(g, rod(0.004, 0.006, 0.02), m.glow, 0, y, z - 0.208);
  add(g, new THREE.SphereGeometry(0.115, 20, 8, 0, Math.PI * 2, 0, 0.72).rotateX(-Math.PI / 2).scale(1, 1, 0.7), m.body, 0, y, z + 0.045).material.side = THREE.DoubleSide;   // the spark guard
  add(g, new THREE.CapsuleGeometry(0.024, 0.10, 4, 12).rotateX(Math.PI / 2), m.trim, 0, y + 0.058, z + 0.10);                                                                // the gas bottle
  add(g, rod(0.0255, 0.0255, 0.012), m.glow, 0, y + 0.058, z + 0.10);
  g.userData.muzzle = new THREE.Vector3(0, y, z - 0.22);
  return g;
}

/** A new tool for a soldier of `team`: 'pick' or 'welder'. Free it with disposeGun. */
export function workTool(id, team) {
  const m = paint(TEAMS[team]?.faction === 'unbound' ? 'unbound' : 'aurex');
  const g = id === 'pick' ? pick(m) : welder(m, team);
  g.name = `tool:${id}`;
  return g;
}
