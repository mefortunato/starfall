// Client half of the pets system (shared/game/systems/pets.js): draws the Ridgeback beasts and Wisp drones from
// welcome.sys.pets, snap.sys.pets and the petadd / petdel / petmode / petatk messages. Sends nothing by itself: the
// match decides everything (commands go out as `petcmd`, see command() below, for the HUD work package to bind).
//
// Each pet is a small procedural low-poly model (no assets) with an accent in its owner's colour, a walk / idle /
// attack animation and a health bar once hurt. Positions are buffered per pet and drawn PET_VIEW.interpDelay ms in
// the past, like the soldiers. A small badge shows the mode of my own pet. `targets()` lists the living pets in the
// shape the targeting code uses for aliens, so a one-line addition there makes them clickable (docs/ROADMAP N.1b).

import * as THREE from 'three';
import './pets.css';
import { PETS, PET_RANKS, PET_KINDS, PET_MODES } from '../../../shared/game/pets-data.js';
import { TEAMS } from '../../../shared/game/data.js';
import { sfx } from '../sfx.js';
import { getCreatureKit, onCreatureKit } from '../creatures.js';
import { creatureSpec, mixerRate } from '../creature-models-logic.js';
import { CREATURE_VIEW } from '../creature-models-data.js';

const PET_VIEW = {
  interpDelay: 110,       // ms drawn in the past
  staleAfter: 500,        // ms without a row: the pet is out of range, hide it
  farRange: 200,          // m: not drawn beyond this from the camera (commander: farRangeCommander)
  farRangeCommander: 420,
  blinkJump: 25,          // m: a jump bigger than this between two rows is a teleport, not interpolated
  hurtFlash: 0.18, attackTime: 0.3, deathTime: 0.7,
  barWidth: 1.2,
};
const ANIM = { IDLE: 0, MOVE: 1, ATTACK: 2, HURT: 3 };
const lerpAngle = (a, b, k) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * k; };
const idNum = (id) => (typeof id === 'number' ? id : parseInt(String(id).replace(/\D/g, ''), 10));

// ---------------------------------------------------------------- shared geometry and materials

const G = {};
function geos() {
  if (G.box) return G;
  G.box = new THREE.BoxGeometry(1, 1, 1);
  G.cone = new THREE.ConeGeometry(0.5, 1, 5);
  G.sphere = new THREE.IcosahedronGeometry(0.5, 0);
  G.torus = new THREE.TorusGeometry(0.5, 0.06, 5, 12);
  G.disc = new THREE.CylinderGeometry(0.5, 0.5, 0.03, 10);
  G.plane = new THREE.PlaneGeometry(1, 1);
  return G;
}
const mats = {};
function baseMats() {
  if (mats.hide) return mats;
  mats.hide = new THREE.MeshStandardMaterial({ color: '#86705a', roughness: 0.85, flatShading: true });
  mats.belly = new THREE.MeshStandardMaterial({ color: '#a89478', roughness: 0.9, flatShading: true });
  mats.dark = new THREE.MeshStandardMaterial({ color: '#2b2622', roughness: 0.9, flatShading: true });
  mats.hull = new THREE.MeshStandardMaterial({ color: '#9aa4ae', roughness: 0.45, metalness: 0.5, flatShading: true });
  mats.hullDark = new THREE.MeshStandardMaterial({ color: '#39424c', roughness: 0.5, metalness: 0.4, flatShading: true });
  mats.rotor = new THREE.MeshBasicMaterial({ color: '#cfd8e0', transparent: true, opacity: 0.35, depthWrite: false });
  mats.barBack = new THREE.MeshBasicMaterial({ color: '#10141a', transparent: true, opacity: 0.7, depthTest: false, depthWrite: false });
  mats.barFill = new THREE.MeshBasicMaterial({ color: '#5fe08a', depthTest: false, depthWrite: false });
  return mats;
}

function mesh(geo, mat, sx, sy, sz, x = 0, y = 0, z = 0, parent = null) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  parent?.add(m);
  return m;
}

/** The owner's accent: their roster colour, else their team's. */
function accentOf(game, owner) {
  const r = game.roster?.get(owner);
  return r?.color ?? TEAMS[r?.team ?? game.team]?.color ?? '#ffcf5a';
}

/** A walking, biting companion. Faces -Z. Returns { root, parts, mats }. */
function buildBeast(accent) {
  const g = geos(), M = baseMats();
  const acc = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.5, emissive: accent, emissiveIntensity: 0.35, flatShading: true });
  const hide = M.hide.clone();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  mesh(g.box, hide, 0.9, 0.7, 1.4, 0, 0.78, 0.05, body);                 // torso
  mesh(g.box, hide, 1.0, 0.8, 0.7, 0, 0.82, -0.45, body);                // heavy shoulders
  mesh(g.box, M.belly, 0.7, 0.2, 1.2, 0, 0.48, 0.05, body);
  const head = new THREE.Group();
  head.position.set(0, 0.95, -0.95);
  body.add(head);
  mesh(g.box, hide, 0.6, 0.5, 0.55, 0, 0, 0, head);
  mesh(g.box, M.belly, 0.36, 0.26, 0.4, 0, -0.1, -0.4, head);            // snout
  mesh(g.cone, M.dark, 0.16, 0.3, 0.16, 0.22, 0.38, 0.05, head);         // ears
  mesh(g.cone, M.dark, 0.16, 0.3, 0.16, -0.22, 0.38, 0.05, head);
  const eyeMat = new THREE.MeshBasicMaterial({ color: accent });
  mesh(g.box, eyeMat, 0.09, 0.07, 0.04, 0.17, 0.08, -0.28, head);
  mesh(g.box, eyeMat, 0.09, 0.07, 0.04, -0.17, 0.08, -0.28, head);
  for (let i = 0; i < 5; i++) mesh(g.cone, acc, 0.2, 0.42 - i * 0.04, 0.2, 0, 1.24 - i * 0.02, -0.55 + i * 0.3, body); // ridge
  const tail = new THREE.Group();
  tail.position.set(0, 0.9, 0.75);
  body.add(tail);
  mesh(g.box, hide, 0.16, 0.16, 0.7, 0, 0, 0.3, tail);
  const legs = [];
  for (const [x, z] of [[0.32, -0.5], [-0.32, -0.5], [0.3, 0.55], [-0.3, 0.55]]) {
    const leg = new THREE.Group();
    leg.position.set(x, 0.55, z);
    mesh(g.box, hide, 0.24, 0.6, 0.26, 0, -0.28, 0, leg);
    mesh(g.box, M.dark, 0.28, 0.1, 0.34, 0, -0.58, -0.04, leg);
    root.add(leg);
    legs.push(leg);
  }
  return { root, body, head, tail, legs, hit: [hide], owned: [acc, hide, eyeMat], top: 1.5 };
}

/** A hovering, shooting companion. Faces -Z; the origin is its hover point (the body floats around +0.4). */
function buildDrone(accent) {
  const g = geos(), M = baseMats();
  const acc = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.4, emissive: accent, emissiveIntensity: 0.6, flatShading: true });
  const hull = M.hull.clone();
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.4;
  root.add(body);
  mesh(g.sphere, hull, 0.8, 0.55, 1.0, 0, 0, 0, body);
  mesh(g.box, M.hullDark, 0.5, 0.12, 0.5, 0, -0.2, 0.05, body);
  const ring = mesh(g.torus, acc, 1.25, 1.25, 1.25, 0, -0.05, 0, body);
  ring.rotation.x = Math.PI / 2;
  const eye = new THREE.MeshBasicMaterial({ color: accent });
  mesh(g.sphere, eye, 0.2, 0.2, 0.2, 0, 0.02, -0.36, body);
  mesh(g.cone, M.hullDark, 0.06, 0.4, 0.06, 0.18, 0.4, 0.25, body);      // antenna
  const rotors = [];
  for (const a of [0, 2.09, 4.19]) {
    const arm = new THREE.Group();
    arm.rotation.y = a;
    arm.position.y = 0.05;
    mesh(g.box, M.hullDark, 0.07, 0.07, 0.62, 0, 0, 0.45, arm);
    const rotor = mesh(g.disc, M.rotor, 0.55, 1, 0.55, 0, 0.08, 0.78, arm);
    arm.add(rotor);
    body.add(arm);
    rotors.push(rotor);
  }
  return { root, body, rotors, ring, hit: [hull], owned: [acc, hull, eye], top: 1.2 };
}

/**
 * The ready-made model of a pet (Q.7) in the same shape as the procedural ones, or null (kit not loaded, ?proccreatures, no
 * model for the kind). The owner's colour shows on the model's blue parts (`paint`), as a faint self-light and, for the walking beast, a ring on the ground.
 */
export function buildKitPet(kind, accent) {
  const kit = getCreatureKit();
  const rig = kit && creatureSpec(kind) ? kit.create(kind, { accent }) : null;
  if (!rig) return null;
  const owned = [];
  const spec = rig.spec;
  if (!spec.hover) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(spec.shadow * 0.95, spec.shadow * 1.15, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.7, depthWrite: false }));
    ring.position.y = 0.05;
    rig.root.add(ring);
    owned.push(ring.geometry, ring.material);
  }
  return { root: rig.root, body: rig.body, kit: rig, hit: [], owned, top: spec.barY, baseY: rig.body.position.y };
}

/** What the third rank of a pet profession carries (DESIGN §17.20): a small Shrieker on the beast's back, a launcher on the drone. */
export function dress(model, kind, rank, accent) {
  const size = PET_RANKS[kind]?.[rank - 1]?.size ?? 1;
  model.root.scale.setScalar(size);
  if (rank < 3) return;
  const g = geos(), M = baseMats(), acc = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.6, emissive: accent, emissiveIntensity: 0.25, flatShading: true }), extra = new THREE.Group();
  model.owned.push(acc);
  if (kind === 'beast') {
    extra.position.set(...(model.kit?.spec.seat ?? [0, 1.22, 0.1]));
    mesh(g.sphere, M.dark, 0.3, 0.42, 0.34, 0, 0.24, 0, extra);
    mesh(g.sphere, M.dark, 0.24, 0.24, 0.26, 0, 0.52, -0.08, extra);
    const beak = mesh(g.cone, acc, 0.12, 0.26, 0.12, 0, 0.5, -0.26, extra); beak.rotation.x = -Math.PI / 2;
    const crest = mesh(g.cone, acc, 0.1, 0.3, 0.16, 0, 0.72, 0.02, extra); crest.rotation.x = 0.5;
    model.wings = [-1, 1].map((s) => { const w = new THREE.Group(); w.position.set(0.12 * s, 0.34, 0.02); mesh(g.box, acc, 0.5, 0.04, 0.3, 0.27 * s, 0, 0.04, w); extra.add(w); return w; });
  } else {
    extra.position.set(...(model.kit?.spec.seat ?? [0, -0.3, 0]));
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 1.05, 10).rotateX(Math.PI / 2), M.hullDark); extra.add(tube); model.owned.push(tube.geometry);
    mesh(g.torus, acc, 0.34, 0.34, 0.34, 0, 0, -0.5, extra);
    mesh(g.box, M.hull, 0.1, 0.2, 0.3, 0, model.kit ? -0.14 : 0.18, model.kit ? 0.2 : 0, extra);
  }
  if (model.kit) model.kit.mount(extra, model.kit.spec.seatBone); else model.body.add(extra);
}

// ---------------------------------------------------------------- the system

/** Three-letter badge text per mode (assist, guard, follow). */
const MODE_BADGE = ['AST', 'GRD', 'FOL'];

export default function pets(game) {
  const scene = game.scene;
  const root = new THREE.Group();
  root.name = 'pets';
  scene.add(root);
  const g = geos(), M = baseMats();
  const ents = new Map();       // num → { num, owner, kind, def, model, group, buf, ... }
  const tracers = [];           // { line, t }
  const dying = [];             // { group, model, t, kind }
  let myMode = null, myPet = null;

  // The mode badge of my own pet (own DOM under #hud; the action bar is left alone).
  const hudRoot = document.getElementById('hud') || document.body;
  const badge = document.createElement('div');
  badge.id = 'pet-badge';
  badge.hidden = true;
  hudRoot.append(badge);
  let badgeText = '';

  const groundY = (x, z) => game.terrain?.heightAt(x, z) ?? 0;

  function make(num, owner, kindIdx, x, y, z, yaw = 0, hp = 1, rank = 3) {
    let e = ents.get(num);
    const kind = PET_KINDS[kindIdx] ?? 'beast';
    if (e && e.kind !== kind) { drop(e); e = null; }
    if (e) return e;
    const accent = accentOf(game, owner);
    const model = buildKitPet(kind, accent) || (kind === 'drone' ? buildDrone(accent) : buildBeast(accent)), ranked = !!game.extrasOn;
    if (ranked) dress(model, kind, rank, accent);
    root.add(model.root);
    const now = performance.now();
    e = {
      num, owner, kind, rank, ranked, cry: 0, def: ranked ? { ...PETS[kind], ...PET_RANKS[kind][rank - 1] } : PETS[kind], model, group: model.root, hp, anim: 0, phase: num * 1.7, speed: 0, mv: 0, atk: 0, hurt: 0, hurtSeen: false,
      lastSeen: now, buf: [{ t: now, x, y, z, yaw, anim: 0 }], x, y, z, yaw, show: true, bar: null, accent,
    };
    ents.set(num, e);
    model.root.position.set(x, y, z);
    model.root.rotation.y = yaw;
    return e;
  }

  function dispose(model) {
    model.kit?.dispose();
    for (const m of model.owned) m.dispose();
  }

  // The creature kit can arrive after the first pets exist: swap their models in place.
  const offKit = onCreatureKit(() => {
    for (const e of ents.values()) {
      if (e.model.kit) continue;
      const model = buildKitPet(e.kind, e.accent);
      if (!model) continue;
      if (e.ranked) dress(model, e.kind, e.rank, e.accent);
      model.root.position.copy(e.group.position);
      model.root.rotation.copy(e.group.rotation);
      root.remove(e.group);
      dispose(e.model);
      root.add(model.root);
      e.model = model; e.group = model.root;
    }
  });

  function drop(e) {
    root.remove(e.group);
    if (e.bar) { root.remove(e.bar.group); e.bar.fill.material.dispose(); }
    dispose(e.model);
    ents.delete(e.num);
  }

  function bar(e) {
    if (e.bar) return e.bar;
    const grp = new THREE.Group();
    const back = new THREE.Mesh(g.plane, M.barBack), fill = new THREE.Mesh(g.plane, M.barFill.clone());
    back.scale.set(PET_VIEW.barWidth, 0.16, 1);
    fill.position.z = 0.01;
    back.renderOrder = 20; fill.renderOrder = 21;
    grp.add(back, fill);
    root.add(grp);
    return (e.bar = { group: grp, fill });
  }

  // ---------------------------------------------------------------- effects

  function tracer(from, to, color) {
    let o = tracers.find((q) => q.t >= q.dur);
    if (!o) {
      if (tracers.length >= 12) return;
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
      line.frustumCulled = false;
      root.add(line);
      o = { line, t: 0, dur: 0 };
      tracers.push(o);
    }
    o.t = 0; o.dur = 0.09;
    o.line.material.color.set(color);
    o.line.geometry.setFromPoints([new THREE.Vector3(...from), new THREE.Vector3(...to)]);
    o.line.visible = true;
  }

  function attack(msg) {
    const e = ents.get(idNum(msg.id));
    if (!e) return;
    if (e.atk <= 0) e.model.kit?.attack(e.kind === 'drone' ? 'shoot' : 'melee', PET_VIEW.attackTime);
    e.atk = PET_VIEW.attackTime;
    if (msg.w === 'rig') { game.effects.vfx.tracer([msg.x, msg.y, msg.z], [msg.tx, msg.ty, msg.tz], 'launcher', 0); game.effects.explosion([msg.tx, msg.ty, msg.tz], 3); sfx.boom([msg.tx, msg.ty, msg.tz]); return; }
    if (e.kind === 'drone') tracer([msg.x, msg.y, msg.z], [msg.tx, msg.ty, msg.tz], e.accent);
  }

  function die(e, killed) {
    const grp = e.group;
    root.remove(e.group);
    if (e.bar) root.remove(e.bar.group);
    ents.delete(e.num);
    if (!killed) { dispose(e.model); return; }
    root.add(grp); // the corpse owns the group now
    const clip = !!e.model.kit?.die(PET_VIEW.deathTime * CREATURE_VIEW.deathClipShare);   // the model's death clip, if it has one
    dying.push({ group: grp, model: e.model, t: 0, kind: e.kind, tip: e.num % 2 ? 1 : -1, y: grp.position.y, clip });
  }

  // ---------------------------------------------------------------- animation

  /** The ready-made model: flash, locomotion clip from the real speed, a hovering drone bobs (its clips lean and tilt the engines). */
  function animateKit(e, dt, t, d2) {
    const k = e.model.kit, m = e.model;
    if (e.atk > 0) e.atk = Math.max(0, e.atk - dt);
    if (e.hurt > 0) e.hurt = Math.max(0, e.hurt - dt);
    k.setFlash(e.hurt > 0 ? e.hurt / PET_VIEW.hurtFlash : 0);
    k.setLocomotion(e.speed);
    if (k.spec.hover) {
      const moving = Math.min(1, e.speed / (e.def.speed * 0.6));
      e.mv += (moving - e.mv) * Math.min(1, dt * 10);
      m.body.position.y = m.baseY + 0.4 + Math.sin(t * 2.4 + e.num) * 0.08;
    }
    k.update(dt, mixerRate(d2));
  }

  function animate(e, dt, t) {
    const m = e.model;
    if (m.wings) { e.cry = Math.max(0, e.cry - dt); m.wings.forEach((w, i) => { w.rotation.z = (i ? 1 : -1) * (e.cry > 0 ? 0.9 + Math.sin(t * 38) * 0.5 : -0.9 + Math.sin(t * 2.5) * 0.08); }); }
    if (m.kit) { animateKit(e, dt, t, e.d2); return; }
    const moving = Math.min(1, e.speed / (e.def.speed * 0.6));
    e.mv += (moving - e.mv) * Math.min(1, dt * 10);
    e.phase += dt * (3 + e.speed * 0.9);
    if (e.atk > 0) e.atk = Math.max(0, e.atk - dt);
    if (e.hurt > 0) e.hurt = Math.max(0, e.hurt - dt);
    const flash = e.hurt > 0 ? e.hurt / PET_VIEW.hurtFlash : 0;
    for (const hm of m.hit) { hm.emissive?.setRGB(flash * 0.9, flash * 0.15, flash * 0.1); }
    if (e.kind === 'beast') {
      const sw = Math.sin(e.phase) * 0.8 * e.mv;
      m.legs[0].rotation.x = sw; m.legs[3].rotation.x = sw;
      m.legs[1].rotation.x = -sw; m.legs[2].rotation.x = -sw;
      const lunge = e.atk > 0 ? Math.sin((1 - e.atk / PET_VIEW.attackTime) * Math.PI) : 0;
      m.body.position.set(0, Math.abs(Math.sin(e.phase)) * 0.06 * e.mv + Math.sin(t * 2 + e.num) * 0.012, -lunge * 0.45);
      m.body.rotation.x = lunge * 0.18;
      m.head.rotation.x = -lunge * 0.5;
      m.tail.rotation.y = Math.sin(t * (2 + e.mv * 4) + e.num) * (0.25 + e.mv * 0.3);
    } else {
      m.body.position.y = 0.4 + Math.sin(t * 2.4 + e.num) * 0.08;
      const lean = e.mv * 0.25;
      m.body.rotation.x = e.atk > 0 ? -0.18 : lean;
      m.ring.rotation.z = t * 1.5;
      for (const r of m.rotors) r.rotation.y = t * 38;
    }
  }

  function sample(e, renderT) {
    const b = e.buf;
    let i = b.length - 1;
    while (i > 0 && b[i - 1].t > renderT) i--;
    const a = b[Math.max(0, i - 1)], c = b[i];
    const span = c.t - a.t;
    const jump = Math.hypot(c.x - a.x, c.z - a.z) > PET_VIEW.blinkJump;
    const k = jump ? (renderT >= c.t ? 1 : 0) : span > 0 ? Math.min(1, Math.max(0, (renderT - a.t) / span)) : 1;
    return { a, c, k, span: jump ? 0 : span };
  }

  function frame(dt) {
    const nowMs = performance.now(), renderT = nowMs - PET_VIEW.interpDelay, t = nowMs / 1000;
    const cp = game.camera.position;
    const far = game.mode === 'commander' ? PET_VIEW.farRangeCommander : PET_VIEW.farRange;
    for (const e of ents.values()) {
      const dx = e.x - cp.x, dz = e.z - cp.z, dy = e.y - cp.y, d2 = dx * dx + dy * dy + dz * dz;
      e.d2 = d2;
      e.show = nowMs - e.lastSeen <= PET_VIEW.staleAfter && d2 < far * far;
      e.group.visible = e.show;
      if (!e.show) { if (e.bar) e.bar.group.visible = false; continue; }
      const s = sample(e, renderT);
      const x = s.a.x + (s.c.x - s.a.x) * s.k, y = s.a.y + (s.c.y - s.a.y) * s.k, z = s.a.z + (s.c.z - s.a.z) * s.k;
      e.yaw = lerpAngle(s.a.yaw, s.c.yaw, s.k);
      e.speed = s.span > 0 ? Math.hypot(s.c.x - s.a.x, s.c.z - s.a.z) / (s.span / 1000) : 0;
      if (s.a.anim === ANIM.HURT && !e.hurtSeen) { e.hurt = PET_VIEW.hurtFlash; e.hurtSeen = true; e.model.kit?.hit(); } else if (s.a.anim !== ANIM.HURT) e.hurtSeen = false;
      if (s.a.anim === ANIM.ATTACK && e.atk <= 0 && e.kind === 'beast' && !e.atkSeen) { e.atk = PET_VIEW.attackTime; e.atkSeen = true; e.model.kit?.attack('melee', PET_VIEW.attackTime); } else if (s.a.anim !== ANIM.ATTACK) e.atkSeen = false;
      e.x = x; e.y = y; e.z = z;
      e.group.position.set(x, y, z);
      e.group.rotation.y = e.yaw;
      animate(e, dt, t);
      if (e.hp < 0.999 && e.hp > 0 && !game.targeting?.bars?.replaces3d()) {
        const b = bar(e);
        b.group.visible = true;
        const sc = Math.min(4, Math.max(1, Math.sqrt(d2) / 30));
        b.group.position.set(x, y + e.model.top + 0.3 * sc, z);
        b.group.quaternion.copy(game.camera.quaternion);
        b.group.scale.setScalar(sc);
        const w = PET_VIEW.barWidth - 0.04, hp = Math.max(0.03, e.hp);
        b.fill.scale.set(w * hp, 0.1, 1);
        b.fill.position.x = -w * (1 - hp) / 2;
        b.fill.material.color.setHex(hp > 0.5 ? 0x5fe08a : hp > 0.25 ? 0xe8c84a : 0xe85a4a);
      } else if (e.bar) e.bar.group.visible = false;
    }
    for (let i = dying.length - 1; i >= 0; i--) {
      const c = dying[i];
      c.t += dt;
      const k = Math.min(1, c.t / PET_VIEW.deathTime);
      if (c.clip) {
        c.model.kit.update(dt, 'full');
        const f = Math.max(0, (k - CREATURE_VIEW.deathClipShare) / (1 - CREATURE_VIEW.deathClipShare));
        c.group.scale.setScalar(Math.max(0.02, 1 - f * f));
        c.group.position.y = c.y - f * c.model.kit.height * CREATURE_VIEW.sink - (c.kind === 'drone' ? k * k * 2.5 : 0);
      } else {
        c.group.rotation.z = c.tip * k * 1.3;
        c.group.position.y = c.y - (c.kind === 'drone' ? k * 2.5 : 0);
        c.group.scale.setScalar(1 - Math.max(0, k - 0.6) * 2.4);
      }
      if (k >= 1) { root.remove(c.group); dispose(c.model); dying.splice(i, 1); }
    }
    for (const o of tracers) {
      if (o.t >= o.dur) { o.line.visible = false; continue; }
      o.t += dt;
      o.line.material.opacity = 0.9 * (1 - o.t / o.dur);
    }
    // The badge: my pet's mode.
    const mine = myPet !== null ? ents.get(myPet) : null;
    const onBar = game.actionBar?.hasBadge?.('pets');
    const text = mine && myMode !== null && game.mode === 'soldier' && !onBar ? `${mine.def.name}: ${PET_MODES[myMode] ?? ''}` : '';
    if (text !== badgeText) {
      badgeText = text;
      badge.textContent = text;
      badge.hidden = !text;
    }
  }

  // ---------------------------------------------------------------- system interface

  /** Rows [num, owner, kind, x, y, z, yaw, hp %, anim] from the welcome and every snapshot. */
  function rows(list) {
    const now = performance.now();
    for (const [num, owner, kind, x, y, z, yaw, hp, anim, rank] of list) {
      const e = ents.get(num) ?? make(num, owner, kind, x, y, z, yaw, hp / 100, rank ?? 3);
      e.lastSeen = now;
      e.hp = hp / 100;
      e.buf.push({ t: now, x, y, z, yaw, anim });
      if (e.buf.length > 12) e.buf.shift();
      if (owner === game.myId) myPet = num;
    }
  }

  return {
    id: 'pets',

    /** Living pets for targeting: [{ id ('k<n>'), name, x, y, z, radius, height, hp (0..1), team, owner }]. */
    targets() {
      const out = [];
      for (const e of ents.values()) {
        if (e.show !== false) out.push({ id: `k${e.num}`, name: e.def.name, kind: 'pet', max: e.def.hp, x: e.x, y: e.y, z: e.z, radius: e.def.radius, height: e.def.height, hp: e.hp, team: game.roster?.get(e.owner)?.team ?? null, owner: e.owner });
      }
      return out;
    },

    /**
     * Action-bar badge hook (client/src/actionbar.js): { text, tip, click } for the pet command actions while I have a pet.
     * Clicking the badge cycles the mode (assist, guard, follow).
     */
    actionBadge(id) {
      if (!/^prof\.(beastcaller|dronewright)\.command$/.test(id) || myPet === null || myMode === null) return null;
      const mode = PET_MODES[myMode] ?? '';
      return { text: MODE_BADGE[myMode] ?? mode.slice(0, 3), tip: `Pet mode: ${mode} (click to change)`, click: () => this.command({ cycle: true }) };
    },

    /** The Shrieker on this pet's back spreads its wings for `s` seconds (systems/extras.js). */
    cry(id, s) { const e = ents.get(idNum(id)); if (e) e.cry = s; },

    /** Sends an order for my pet: command({ mode: 'guard' }), command({ cycle: true }), command({ attack: true }). */
    command(order) { game.net?.send({ t: 'petcmd', ...order }); },

    onWelcome(data) { if (data?.pets) rows(data.pets); },

    onSnap(data) {
      if (!data) {
        if (ents.size && myPet !== null) { myMode = null; }
        return;
      }
      rows(data.p || []);
      if (data.m !== undefined) myMode = data.m;
    },

    messages: {
      petadd(msg) {
        const e = make(msg.id.slice(1) * 1, msg.o, msg.k, msg.x, msg.y, msg.z, 0, 1, msg.r ?? 3);
        if (msg.o === game.myId) { myPet = e.num; myMode = 0; }
      },
      petdel(msg) {
        const e = ents.get(idNum(msg.id));
        if (!e) return;
        if (e.num === myPet) { myPet = null; myMode = null; }
        die(e, msg.why === 'killed');
      },
      petmode(msg) { if (idNum(msg.id) === myPet || myPet === null) { myMode = msg.m; if (myPet === null) myPet = idNum(msg.id); } },
      petatk(msg) { attack(msg); },
    },

    frame,

    dispose() {
      offKit();
      for (const e of [...ents.values()]) drop(e);
      for (const c of dying) { root.remove(c.group); dispose(c.model); }
      for (const o of tracers) { o.line.geometry.dispose(); o.line.material.dispose(); }
      dying.length = 0; tracers.length = 0;
      scene.remove(root);
      badge.remove();
      void groundY;
    },

    debug: { ents },
  };
}
