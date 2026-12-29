// How a hired worker looks (N.6b, V.21): our own Hauler model (client/public/models/hauler.glb, built from art/hauler/) with the pick, the
// welder and the load of ore it carries, or the procedural figure while the file loads, when it fails and with ?proccreatures.
// buildWorker(accent) gives { root, kit (its rig, or null), top (bar height, m), animate(o), die(seconds), dispose() }. Presentation only.

import * as THREE from 'three';
import { WS } from '../../shared/game/workers-data.js';
import { getCreatureKit } from './creatures.js';
import { WORKER_GEAR as W } from './creature-models-data.js';

/** What the hands do in each state (a clip state of the model), and when there is ore on its back. */
const WORK = { [WS.GATHER]: 'dig', [WS.BUILD]: 'weld', [WS.REPAIR]: 'weld' };
const loaded = (state) => state === WS.DELIVER || state === WS.FLEE;

// ---------------------------------------------------------------- the procedural figure (shared geometry)

const G = {};
function geos() {
  if (G.box) return G;
  G.box = new THREE.BoxGeometry(1, 1, 1);
  G.gem = new THREE.OctahedronGeometry(0.5, 0);
  G.rod = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
  G.spike = new THREE.ConeGeometry(0.5, 1, 4);
  return G;
}
const M = {};
function mats() {
  if (M.suit) return M;
  M.suit = new THREE.MeshStandardMaterial({ color: '#6c7683', roughness: 0.7, metalness: 0.2, flatShading: true });
  M.dark = new THREE.MeshStandardMaterial({ color: '#2a2f38', roughness: 0.8, flatShading: true });
  M.visor = new THREE.MeshBasicMaterial({ color: '#9fefff' });
  M.ore = new THREE.MeshBasicMaterial({ color: '#7fe9ff' });
  M.steel = new THREE.MeshStandardMaterial({ color: '#9aa1a8', roughness: 0.5, metalness: 0.1, flatShading: true });
  M.wood = new THREE.MeshStandardMaterial({ color: '#6b4a2e', roughness: 0.9, flatShading: true });
  M.arc = new THREE.MeshBasicMaterial({ color: '#e8fbff' });
  return M;
}
function part(geo, mat, sx, sy, sz, x, y, z, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/** A stocky hauler in a team-coloured harness with a cargo pack. Faces -Z; the origin is at the feet. */
function buildHauler(accent) {
  const g = geos(), m = mats();
  const acc = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.5, emissive: accent, emissiveIntensity: 0.3, flatShading: true });
  const suit = m.suit.clone();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  part(g.box, suit, 0.62, 0.72, 0.38, 0, 1.0, 0, body);                  // torso
  part(g.box, acc, 0.66, 0.16, 0.42, 0, 1.2, 0, body);                   // harness band
  part(g.box, m.dark, 0.5, 0.2, 0.34, 0, 0.62, 0, body);                 // hips
  const head = new THREE.Group();
  head.position.set(0, 1.55, -0.02);
  body.add(head);
  part(g.box, suit, 0.4, 0.36, 0.38, 0, 0, 0, head);
  part(g.box, m.visor, 0.3, 0.1, 0.05, 0, 0.03, -0.2, head);
  part(g.box, acc, 0.44, 0.1, 0.42, 0, 0.2, 0, head);                    // cap
  const pack = new THREE.Group();
  pack.position.set(0, 1.08, 0.36);
  body.add(pack);
  part(g.box, acc, 0.58, 0.62, 0.34, 0, 0, 0, pack);
  const ore = part(g.gem, m.ore, 0.34, 0.5, 0.34, 0, 0.42, 0, pack);     // shown while it carries a load
  ore.visible = false;
  const arms = [], legs = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(sx * 0.42, 1.28, 0);
    part(g.box, suit, 0.16, 0.6, 0.18, 0, -0.28, 0, arm);
    body.add(arm);
    arms.push(arm);
    const leg = new THREE.Group();
    leg.position.set(sx * 0.17, 0.6, 0);
    part(g.box, m.dark, 0.2, 0.62, 0.22, 0, -0.3, 0, leg);
    root.add(leg);
    legs.push(leg);
  }
  return { root, body, arms, legs, ore, suit, owned: [acc, suit] };
}

/** The procedural figure as a worker model. */
function builtIn(accent) {
  const m = buildHauler(accent);
  let mv = 0, phase = 0;
  return {
    root: m.root, kit: null, top: 1.9,
    animate({ dt, t, num, state, speed, top, hurt }) {
      mv += (Math.min(1, speed / (top * 0.7)) - mv) * Math.min(1, dt * 10);
      phase += dt * (3 + speed * 0.9);
      m.suit.emissive.setRGB(hurt * 0.9, hurt * 0.15, hurt * 0.1);
      const sw = Math.sin(phase) * 0.7 * mv, works = !!WORK[state];
      m.legs[0].rotation.x = sw; m.legs[1].rotation.x = -sw;
      const dig = works ? Math.sin(t * (state === WS.GATHER ? 5 : 8) + num) * 0.5 : 0;
      m.arms[0].rotation.x = -sw * 0.8 + (works ? -1.1 + dig : 0);
      m.arms[1].rotation.x = sw * 0.8 + (works ? -1.1 - dig : 0);
      m.body.rotation.x = (works ? 0.35 : 0) + (state === WS.FLEE ? 0.15 : 0);
      m.body.position.y = Math.abs(Math.sin(phase)) * 0.05 * mv;
      m.ore.visible = loaded(state);
      m.ore.rotation.y = t * 1.5;
    },
    die: () => false,
    dispose() { for (const o of m.owned) o.dispose(); },
  };
}

// ---------------------------------------------------------------- our own model

/** The pick, the welder and the ore, placed on the rig (metres from the feet, facing -Z). */
function gear(rig) {
  const g = geos(), m = mats(), pick = new THREE.Group(), welder = new THREE.Group(), ore = new THREE.Group();
  for (const o of [pick, welder]) o.position.set(...W.grip);
  part(g.rod, m.wood, 0.065, W.pick.handle, 0.065, 0, 0, -W.pick.handle * 0.32, pick).rotation.x = Math.PI / 2;
  const tip = -W.pick.handle * 0.8;
  part(g.box, m.dark, 0.13, 0.16, 0.13, 0, 0, tip, pick);
  part(g.spike, m.steel, 0.13, W.pick.head, 0.13, 0, -W.pick.head * 0.55, tip, pick).rotation.x = Math.PI;
  part(g.box, m.steel, 0.16, W.pick.head * 0.7, 0.07, 0, W.pick.head * 0.4, tip, pick);
  part(g.box, m.dark, 0.13, 0.2, 0.3, 0, 0.02, -0.06, welder);
  part(g.rod, m.steel, 0.07, 0.34, 0.07, 0, 0.03, -0.36, welder).rotation.x = Math.PI / 2;
  const arc = part(g.gem, m.arc, 0.16, 0.16, 0.16, 0, 0.03, -0.57, welder);
  for (const [x, y, z, s] of W.ore) part(g.gem, m.ore, s, s * 1.3, s, W.seat[0] + x, W.seat[1] + y, W.seat[2] + z, ore).rotation.set(x * 9, z * 9, y * 5);
  rig.mount(pick, 'handR'); rig.mount(welder, 'handR'); rig.mount(ore, 'pack');
  return { pick, welder, ore, arc };
}

function fromKit(rig) {
  const { pick, welder, ore, arc } = gear(rig);
  return {
    root: rig.root, kit: rig, top: rig.spec.barY,
    animate({ dt, t, num, state, speed, hurt, rate }) {
      const work = speed < W.workBelow ? WORK[state] : null;
      rig.setFlash(hurt);
      if (work) rig.setLoop(work); else rig.setLocomotion(speed);
      pick.visible = work === 'dig'; welder.visible = work === 'weld'; ore.visible = loaded(state);
      if (work === 'weld') arc.scale.setScalar(0.1 + 0.14 * Math.abs(Math.sin(t * 31 + num) * Math.sin(t * 47)));
      rig.update(dt, rate);
    },
    die(dur) { pick.visible = welder.visible = false; return rig.die(dur); },
    dispose() { rig.dispose(); },
  };
}

/** A worker in its team's colour. */
export function buildWorker(accent) {
  const rig = getCreatureKit()?.create('hauler', { accent });
  return rig ? fromKit(rig) : builtIn(accent);
}
