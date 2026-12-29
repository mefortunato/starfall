// How a Warband unit looks (DESIGN §17.21, V.21): our own model where there is one (UNIT_LOOKS in creature-models-data.js, built from
// art/<unit>/), or the procedural machine while the file loads, when it fails, for units that have no model yet and with ?proccreatures.
// unitModel(kind, team) gives { root, kit (its rig, or null), top (bar height, m), animate(o), shoot(), die(seconds), dispose() }.
// Presentation only; everything faces -Z with its origin on the ground.

import * as THREE from 'three';
import { TEAMS } from '../../shared/game/data.js';
import { getCreatureKit } from './creatures.js';
import { UNIT_LOOKS, UNIT_VIEW as U } from './creature-models-data.js';

// ---------------------------------------------------------------- the procedural machines (shared geometry)

const G = { box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10), cone: new THREE.ConeGeometry(0.5, 1, 6) };
const LOOK = [ // Aurex: clean light plate; the Unbound: rust and scrap
  { hull: '#cfd8df', dark: '#38424e', glow: '#7fefff', rough: 0.45, metal: 0.35 },
  { hull: '#8a5236', dark: '#2f2a26', glow: '#ffb060', rough: 0.9, metal: 0.15 },
];

function buildUnit(kind, team) {
  const L = LOOK[team], root = new THREE.Group(), body = new THREE.Group(), owned = [];
  const std = (color, o = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness: L.rough, metalness: L.metal, flatShading: true, ...o }); owned.push(m); return m; };
  const hull = std(L.hull), dark = std(L.dark), accent = std(TEAMS[team].color, { emissive: TEAMS[team].color, emissiveIntensity: 0.35 });
  const glow = new THREE.MeshBasicMaterial({ color: L.glow });
  owned.push(glow);
  root.add(body);
  const part = (geo, mat, sx, sy, sz, x, y, z, rx = 0, rz = 0, parent = body) => { const m = new THREE.Mesh(geo, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = true; parent.add(m); return m; };
  const legs = [], scrap = team === 1;
  let top = 2;
  if (kind === 'skimmer') { // a hover dart: long nose, two fins, a thruster
    part(G.box, hull, 0.7, 0.4, 1.7, 0, 0.95, 0.1);
    part(G.cone, hull, 0.62, 0.9, 0.42, 0, 0.95, -1.15, -Math.PI / 2);
    part(G.box, accent, 0.74, 0.1, 0.9, 0, 1.17, 0.2);
    for (const s of [-1, 1]) part(G.box, dark, scrap && s > 0 ? 0.7 : 0.95, 0.08, 0.6, s * 0.7, 0.95, 0.45, 0, s * 0.35);
    part(G.box, dark, 0.09, 0.6, 0.4, 0, 1.4, 0.75);
    part(G.cyl, glow, 0.34, 0.12, 0.34, 0, 0.95, 1.0, Math.PI / 2);
    part(G.cyl, dark, 0.12, 0.8, 0.12, 0, 0.7, -0.8, Math.PI / 2);
    top = 1.8;
  } else if (kind === 'warden') { // a broad walker behind a shield plate
    part(G.box, hull, 1.35, 1.0, 1.0, 0, 1.65, 0);
    part(G.box, accent, 1.4, 0.16, 1.05, 0, 1.95, 0);
    part(G.box, dark, 0.6, 0.45, 0.6, 0, 2.35, -0.1);
    part(G.box, glow, 0.42, 0.1, 0.06, 0, 2.38, -0.42);
    part(G.box, hull, 1.25, 1.35, 0.14, scrap ? -0.35 : 0, 1.35, -0.72, 0.08);
    for (const s of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(s * 0.45, 1.2, 0.05);
      part(G.box, dark, 0.34, 1.2, 0.42, 0, -0.6, 0, 0, 0, leg);
      part(G.box, hull, 0.46, 0.2, 0.75, 0, -1.1, -0.08, 0, 0, leg);
      body.add(leg); legs.push(leg);
    }
    part(G.cyl, dark, 0.2, 1.3, 0.2, 0.85, 1.7, -0.5, Math.PI / 2);
    if (!scrap) part(G.cyl, dark, 0.2, 1.3, 0.2, -0.85, 1.7, -0.5, Math.PI / 2);
    top = 2.8;
  } else { // the crawler: two tracks and a long raised tube
    for (const s of [-1, 1]) { part(G.box, dark, 0.7, 0.85, 3.6, s * 1.15, 0.45, 0); part(G.box, hull, 0.78, 0.14, 3.7, s * 1.15, 0.92, 0); }
    part(G.box, hull, 1.7, 0.8, 2.9, 0, 0.95, 0.1);
    part(G.box, accent, 1.75, 0.12, 1.2, 0, 1.4, 0.7);
    part(G.box, dark, 1.1, 0.6, 1.0, scrap ? 0.25 : 0, 1.65, 0.8);
    part(G.cyl, dark, 0.46, 3.0, 0.46, 0, 2.2, -0.35, -Math.PI / 4);
    part(G.cyl, glow, 0.5, 0.12, 0.5, 0, 3.23, -1.38, -Math.PI / 4);
    top = 3.4;
  }
  return { root, body, legs, owned, hit: [hull, dark], top };
}

function builtIn(kind, team) {
  const m = buildUnit(kind, team);
  let phase = 0;
  return {
    root: m.root, kit: null, top: m.top,
    animate({ dt, t, num, speed, kick, hurt }) {
      phase += dt * speed * 1.1;
      for (const h of m.hit) h.emissive.setRGB(hurt * 0.7, 0, 0);
      if (kind === 'skimmer') { m.body.position.y = Math.sin(t * 2.4 + num) * 0.12; m.body.rotation.x = -Math.min(0.25, speed * 0.02); }
      m.legs.forEach((l, j) => { l.rotation.x = Math.sin(phase + num + j * Math.PI) * 0.45 * Math.min(1, speed / 3); });
      m.body.position.z = kick * (kind === 'crawler' ? 0.5 : 0.08);
    },
    shoot() {},
    die: () => false,
    dispose() { for (const o of m.owned) o.dispose(); },
  };
}

// ---------------------------------------------------------------- our own models

/** The flame of an engine, pointing back from `at`: longer the faster it flies. */
function jet(rig, { at, size, color, bone }) {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending });
  const hold = new THREE.Group(), flame = new THREE.Mesh(G.cone, mat);
  hold.position.set(...at);
  flame.rotation.x = Math.PI / 2;   // the tip backwards (+z)
  hold.add(flame);
  rig.mount(hold, bone);
  return { mat, set(k) { hold.visible = k > 0; flame.scale.set(size, size * k, size); flame.position.z = size * k / 2; } };
}

/** Round lights on the back of the hull. */
function lampsOf(rig, { at, size, color, bone }) {
  const mat = new THREE.MeshBasicMaterial({ color });
  for (const p of at) {
    const m = new THREE.Mesh(G.cyl, mat), hold = new THREE.Group();
    m.scale.set(size, 0.03, size); m.rotation.x = Math.PI / 2;
    hold.position.set(...p); hold.add(m); rig.mount(hold, bone);
  }
  return mat;
}

function fromKit(rig, kind) {
  const { spec } = rig, baseY = rig.body.position.y, flame = spec.jet && jet(rig, spec.jet), lamps = spec.lamps && lampsOf(rig, spec.lamps);
  return {
    root: rig.root, kit: rig, top: spec.barY,
    animate({ dt, t, num, speed, hurt, rate }) {
      rig.setFlash(hurt);
      rig.setLocomotion(speed);
      if (spec.hover) rig.body.position.y = baseY + spec.hoverAt + Math.sin(t * 2.4 + num) * U.bob;
      flame?.set(U.jet.idle + U.jet.perSpeed * speed + U.jet.flicker * Math.sin(t * 43 + num));
      rig.update(dt, rate);
    },
    shoot() { rig.attack('shoot', U.shootTime[kind]); },
    die(dur) { flame?.set(0); return rig.die(dur); },
    dispose() { flame?.mat.dispose(); lamps?.dispose(); rig.dispose(); },
  };
}

/** A unit of the band in the look of its team. */
export function unitModel(kind, team) {
  const look = UNIT_LOOKS[kind]?.[team], rig = look && getCreatureKit()?.create(look);
  return rig ? fromKit(rig, kind) : builtIn(kind, team);
}
