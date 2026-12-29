// Client half of the aliens system (shared/game/systems/aliens.js): draws the Vey and their
// nests from welcome.sys.aliens, snap.sys.aliens and the alien* / nest messages. Sends nothing;
// the match decides everything. See aliens-view.js for the models and effects.
//
// Positions are buffered per alien and drawn VIEW.interpDelay ms in the past, like soldiers.
// The minimap has no hook for systems, so while this system lives it wraps hud.drawMinimap to
// draw nests and aliens on top of the map (hud.js itself is untouched).

import * as THREE from 'three';
import {
  TYPES, VIEW, SPEC, COL, buildAlien, buildNest, setNestLook, Particles, sharedMats, geos, impostorFor, disposeAlien, resetImpostors,
} from '../aliens-view.js';
import { onCreatureKit } from '../creatures.js';
import { getHiveKit, onHiveKit } from '../hive-kit.js';
import { HIVE } from '../hive-kit-data.js';
import { mixerRate } from '../creature-models-logic.js';
import { CREATURE_VIEW } from '../creature-models-data.js';
import { InstanceBatch } from '../actor-lod.js';
import { sfx } from '../sfx.js';
import { TEAMS } from '../../../shared/game/data.js';
import { getQuality } from '../quality.js';
import { ALIENS, TYRANT } from '../../../shared/game/aliens-data.js';
import { VEY } from '../vfx-data.js';

const HURT = new THREE.Color();
const idNum = (id) => (typeof id === 'number' ? id : parseInt(String(id).replace(/\D/g, ''), 10));
const lerpAngle = (a, b, k) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * k; };

export default function aliens(game) {
  const scene = game.scene;
  const S = sharedMats(), g = geos();
  const root = new THREE.Group();
  root.name = 'aliens';
  scene.add(root);
  const particles = new Particles(scene);

  // Far-away Vey share one InstancedMesh per type (a merged, vertex-coloured copy); the ground
  // markers of the commander's view share one more. Only the nearest few get the animated model.
  const impMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: COL.fill });
  const imps = new Map();
  const impBatch = (name) => {
    let b = imps.get(name);
    if (!b) { const im = impostorFor(name); imps.set(name, b = new InstanceBatch(root, im.geometry, im.material || impMat, 192)); }
    return b;
  };
  const pipBatch = new InstanceBatch(root, g.disc, S.pip, 192);
  pipBatch.mesh.renderOrder = 4;

  const tameBatches = [];
  const teamRing = (t) => {
    const b = new InstanceBatch(root, g.disc, new THREE.MeshBasicMaterial({ color: TEAMS[t].color, transparent: true, opacity: 0.55, depthWrite: false }), 24);
    b.mesh.renderOrder = 4;
    b.begin();
    return b;
  };

  let types = TYPES;
  const ents = new Map();      // idNum → alien view state
  const corpses = [];          // { group, t, model }
  const nests = new Map();     // id → { data, obj, regrow }
  const spits = [];            // { mesh, from, to, t, dur, h }
  const rings = [];            // { mesh, t, dur, r }
  let timeNow = 0;

  const typeName = (t) => (typeof t === 'string' ? t : types[t]) || 'skitter';
  const groundY = (x, z) => game.terrain?.heightAt(x, z) ?? 0;

  // ---------------------------------------------------------------- aliens

  function make(id, type, x, y, z, yaw = 0, hp01 = 1, dormant = 0, team = null) {
    const key = idNum(id);
    if (!Number.isFinite(key)) return null;
    let e = ents.get(key);
    const name = typeName(type);
    if (e && e.name !== name) { drop(e); e = null; }
    if (e) return e;
    const model = buildAlien(name);
    const sc = 0.92 + ((key * 37) % 17) / 100; // slight size variety
    model.root.scale.setScalar(sc);
    root.add(model.root);
    e = {
      key, name, model, group: model.root, sc, hp: hp01, anim: 0, phase: Math.random() * 6, speed: 0, mv: 0,
      atk: 0, atkDur: 0.3, hurt: 0, seed: key * 1.7, bar: null, lastSeen: performance.now(),
      buf: [{ t: performance.now(), x, y, z, yaw, anim: 0 }], x, y, z, yaw, shown: true, dormant: !!dormant, team,
    };
    ents.set(key, e);
    model.root.position.set(x, y, z);
    model.root.rotation.y = yaw;
    seat(e);
    return e;
  }

  /** The Broodmother stands in the mouth of her hive: lifted and sized to it once both models are there (e.rise, e.sc). */
  function seat(e) {
    if (e.name !== 'broodmother') return;
    let nest = null;
    for (const v of nests.values()) if (Math.hypot(v.data.x - e.x, v.data.z - e.z) < 1.5) nest = v;
    if (nest) e.nestKind = nest.data.kind;
    if (!nest || !e.model.kit || !getHiveKit()) return;
    const R = nest.obj.userData.R;
    e.rise = R * HIVE.brood.rise; e.sc = R * HIVE.brood.size;
    e.group.scale.setScalar(e.sc); e.group.position.y = e.y + e.rise;
  }

  function drop(e) {
    root.remove(e.group);
    if (e.pip) root.remove(e.pip);
    if (e.bar) root.remove(e.bar.group);
    disposeAlien(e.model);
    ents.delete(e.key);
  }

  function bar(e) {
    if (e.bar) return e.bar;
    const grp = new THREE.Group();
    const back = new THREE.Mesh(g.plane, S.barBack), fill = new THREE.Mesh(g.plane, S.barFill);
    back.scale.set(1.3, 0.16, 1);
    fill.position.z = 0.01;
    back.renderOrder = 20; fill.renderOrder = 21;
    grp.add(back, fill);
    root.add(grp);
    e.bar = { group: grp, fill };
    return e.bar;
  }

  function hit(e, hp01) {
    e.hp = hp01;
    e.hurt = VIEW.hurtFlash;
    e.model.kit?.hit();
  }

  function kill(e) {
    const p = e.group.position;
    if (e.shown) sfx.alien('die', [p.x, p.y, p.z]);
    const sp = SPEC[e.name];
    const q = getQuality().particles;
    if (e.shown && q > 0) {
      particles.burst(p.x, p.y + 0.5 * e.sc * (e.name === 'tyrant' ? 4 : 1), p.z, sp.ichor, COL.ichor, 4 + sp.ichor * 0.12, 0.13 + sp.ichor * 0.004);
      particles.burst(p.x, p.y + 0.4, p.z, sp.ichor * 0.5, COL.hide, 3 + sp.ichor * 0.08, 0.1 + sp.ichor * 0.003, 0.9);
      ring(p.x, p.y + 0.1, p.z, 1.2 + sp.ichor * 0.07, COL.ichor, 0.45);
    }
    const clip = !!e.model.kit?.die(VIEW.deathTime * CREATURE_VIEW.deathClipShare);   // the model's death clip, fitted to the corpse time
    corpses.push({ sc: e.sc, group: e.group, t: 0, model: e.model, yaw: e.group.rotation.y, tip: clip ? 0 : (e.key % 2 ? 1 : -1) * 0.5, clip, y0: e.group.position.y });
    if (e.bar) root.remove(e.bar.group);
    if (e.pip) root.remove(e.pip);
    ents.delete(e.key); // the corpse owns the group now
  }

  function ring(x, y, z, r, color, dur) {
    let o = rings.find((q) => q.t >= q.dur);
    if (!o) {
      if (rings.length >= 10) return;
      const mesh = new THREE.Mesh(g.ring, S.ringFx.clone());
      mesh.renderOrder = 5;
      root.add(mesh);
      o = { mesh, t: 0, dur: 0, r: 1 };
      rings.push(o);
    }
    o.t = 0; o.dur = dur; o.r = r;
    o.mesh.material.color.set(color);
    o.mesh.position.set(x, y + 0.08, z);
    o.mesh.visible = true;
  }

  // The creature kit can arrive after the first Vey exist (it loads in the background): swap their models in place, and the
  // far-away batches with them.
  const offKit = onCreatureKit(() => {
    for (const b of imps.values()) b.dispose();
    imps.clear();
    resetImpostors();
    for (const e of ents.values()) {
      const model = buildAlien(e.name);
      if (!model.kit) continue;
      const old = e.model;
      model.root.position.copy(old.root.position);
      model.root.rotation.copy(old.root.rotation);
      model.root.scale.copy(old.root.scale);
      root.remove(old.root);
      disposeAlien(old);
      root.add(model.root);
      e.model = model; e.group = model.root;
      seat(e);
    }
  });

  // ---------------------------------------------------------------- nests

  function nestObject(n) {
    const obj = buildNest(n.kind);
    obj.position.set(n.x, groundY(n.x, n.z), n.z);
    obj.rotation.y = (idNum(n.id) || 0) * 1.3;
    root.add(obj);
    setNestLook(obj, n.alive !== false);
    obj.userData.tilt.scale.y = n.alive === false ? 0.6 : 1;
    return obj;
  }

  // The hive model can arrive after the first nests are drawn: rebuild them.
  const offHive = onHiveKit(() => { for (const v of nests.values()) { root.remove(v.obj); v.obj = nestObject(v.data); } for (const e of ents.values()) seat(e); });

  function setNest(n) {
    let v = nests.get(n.id);
    if (!v) {
      v = { data: { ...n }, obj: nestObject(n), regrow: 0 };
      nests.set(n.id, v);
    }
    return v;
  }

  function nestEvent(msg) {
    const v = nests.get(msg.id);
    if (!v) return;
    const alive = !!msg.alive;
    if (alive === v.data.alive) return;
    v.data.alive = alive;
    setNestLook(v.obj, alive);
    const R = v.obj.userData.R, p = v.obj.position;
    if (alive) {
      v.regrow = VIEW.regrowTime;
      particles.burst(p.x, p.y + R * 0.4, p.z, 30, COL.core, 5 + R * 0.4, 0.2, 1);
      ring(p.x, p.y, p.z, R * 1.6, COL.core, 1.2);
    } else {
      v.regrow = 0;
      v.obj.userData.tilt.scale.y = 0.6;
      particles.burst(p.x, p.y + R * 0.5, p.z, 36, COL.ichor, 6 + R * 0.5, 0.25, 1);
      particles.burst(p.x, p.y + R * 0.3, p.z, 20, COL.hide, 4 + R * 0.4, 0.2, 1.1);
      ring(p.x, p.y, p.z, R * 1.8, COL.ichor, 0.9);
    }
  }

  // ---------------------------------------------------------------- attack effects

  function attack(msg) {
    const e = ents.get(idNum(msg.id));
    sfx.alien('growl', [msg.x, msg.y, msg.z]);
    if (e) {
      e.atk = e.atkDur = VIEW.attackTime[e.name] || 0.3;
      e.atkKind = msg.kind;
      e.model.kit?.attack(msg.kind, e.atkDur);   // the clip is fitted to our attack time (a held wind-up continues from its pose)
    }
    const tx = msg.tx, ty = msg.ty, tz = msg.tz;
    if (msg.kind === 'brood') {   // a birth, not a blow: no strike effects
      particles.burst(tx, ty, tz, 14, COL.ichor, 3.5, 0.12, 0.6);
      return;
    }
    if (msg.kind === 'spit') {
      game.effects.vfx.flare([msg.x, msg.y, msg.z], COL.acid, 1.1, 0.25, -0.7);
      const dist = Math.hypot(tx - msg.x, tz - msg.z);
      let m = spits.find((s) => s.t >= s.dur);
      if (!m) {
        if (spits.length >= 24) return;
        m = { mesh: new THREE.Mesh(g.sphere, S.spit), t: 0, dur: 1 };
        m.mesh.scale.setScalar(0.22);
        root.add(m.mesh);
        spits.push(m);
      }
      m.from = [msg.x, msg.y + 1.5, msg.z]; m.to = [tx, ty, tz];
      m.t = 0; m.dur = Math.max(0.2, Math.hypot(dist, ty - msg.y) / VIEW.spitSpeed);
      m.h = Math.min(7, 0.8 + dist * 0.18);
      m.mesh.visible = true;
    } else if (msg.kind === 'slam') {
      game.effects.vfx.slam(tx, ty, tz, TYRANT.slam.splash);
      ring(tx, ty, tz, VIEW.slamRadius, '#ffb35c', 0.6);
      ring(tx, ty, tz, VIEW.slamRadius * 0.55, '#ff6a3a', 0.45);
      particles.burst(tx, ty + 0.3, tz, 40, '#b59a86', 9, 0.3, 0.9, 0.3);
      particles.burst(tx, ty + 0.3, tz, 14, COL.ember, 6, 0.15, 0.6);
    } else {
      // A bite or claw: an amber eye flare at the attacker as it strikes, and a hit at the target.
      game.effects.vfx.flare([msg.x, msg.y, msg.z], VEY.flare, VEY.flareSize, VEY.flareLife, -0.5);
      game.effects.vfx.impact([tx, ty, tz], 'flesh', [msg.x, msg.y, msg.z]);
      particles.burst(tx, ty, tz, 8, '#ffb35c', 3.5, 0.08, 0.4);
      particles.burst(tx, ty, tz, 5, COL.ichor, 2.5, 0.1, 0.5);
    }
  }

  // The Tyrant's slam shows the 'attack' pose through its whole wind-up (shared/game/tyrant.js), but a summon shows it for
  // 0.4 s too: when the pose has lasted that long it is the slam, so the ground disc starts then and fills to the blast moment.
  const TELL_AFTER = 450;
  function tyrantTell(e, x, y, z) {
    if (e.anim !== 2) { e.teleSince = 0; e.tele = false; e.model.kit?.cancelTell(); return; }
    const now = performance.now();
    if (!e.teleSince) e.teleSince = now;
    if (!e.tele && now - e.teleSince > TELL_AFTER) {
      e.tele = true;
      const left = Math.max(0.3, TYRANT.slam.windup - (now - e.teleSince) / 1000);
      game.effects.vfx.telegraph(x, y, z, TYRANT.slam.splash, left);
      e.model.kit?.tell(left);   // the model winds up to its strike pose over the same time and holds it until the slam
    }
  }

  function updateFx(dt) {
    for (const s of spits) {
      if (s.t >= s.dur) { s.mesh.visible = false; continue; }
      s.t += dt;
      const k = Math.min(1, s.t / s.dur);
      const x = s.from[0] + (s.to[0] - s.from[0]) * k;
      const y = s.from[1] + (s.to[1] - s.from[1]) * k + 4 * s.h * k * (1 - k);
      const z = s.from[2] + (s.to[2] - s.from[2]) * k;
      s.mesh.position.set(x, y, z);
      particles.drip(x, y, z, COL.acid, 0.12);
      if (k >= 1) {
        s.mesh.visible = false;
        particles.burst(s.to[0], s.to[1] + 0.2, s.to[2], 16, COL.acid, 4, 0.12, 0.6);
        ring(s.to[0], s.to[1], s.to[2], 1.8, COL.acid, 0.5);
      }
    }
    for (const r of rings) {
      if (r.t >= r.dur) { r.mesh.visible = false; continue; }
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      r.mesh.scale.setScalar(Math.max(0.1, r.r * (0.15 + 0.85 * Math.sqrt(k))));
      r.mesh.material.opacity = 0.85 * (1 - k);
    }
    for (let i = corpses.length - 1; i >= 0; i--) {
      const c = corpses[i];
      c.t += dt;
      const k = Math.min(1, c.t / VIEW.deathTime);
      if (c.clip) {
        // The clip plays on its own; the last part of the corpse time sinks and shrinks the body away.
        c.model.kit.update(dt, 'full');
        const f = Math.max(0, (k - CREATURE_VIEW.deathClipShare) / (1 - CREATURE_VIEW.deathClipShare));
        c.group.scale.setScalar(Math.max(0.02, 1 - f * f) * (c.sc || 1));
        c.group.position.y = c.y0 - f * c.model.kit.height * CREATURE_VIEW.sink * (c.sc || 1);
      } else {
        c.group.scale.set(1 + k * 0.25, Math.max(0.02, 1 - k * k), 1 + k * 0.25).multiplyScalar(c.sc || 1);
        c.group.rotation.z = c.tip * k;
      }
      if (k >= 1) {
        root.remove(c.group);
        disposeAlien(c.model);
        corpses.splice(i, 1);
      }
    }
    particles.update(dt);
  }

  // ---------------------------------------------------------------- per-frame animation

  const cam = game.camera;

  function sample(e, renderT) {
    const b = e.buf;
    while (b.length > 2 && b[1].t < renderT - 400) b.shift();
    let a = b[0], c = b[0];
    for (let i = 0; i < b.length - 1; i++) {
      a = b[i]; c = b[i + 1];
      if (c.t >= renderT) break;
    }
    if (b.length === 1) { a = c = b[0]; }
    const span = c.t - a.t;
    const k = span > 0 ? Math.min(1, Math.max(0, (renderT - a.t) / span)) : 1;
    return { a, c, k, span };
  }

  /** The ready-made model (Q.7): flash, locomotion clip from the real ground speed, mixer by distance; attacks, hits and death come from the messages. */
  function animateKit(e, dt, d2) {
    const k = e.model.kit;
    if (e.hurt > 0) e.hurt -= dt;
    k.setFlash(e.hurt > 0 ? e.hurt / VIEW.hurtFlash : 0);
    if (e.name === 'tyrant') {           // the telegraph glow that rises with the wind-up, as the procedural Tyrant's core did
      const want = e.tele ? 1 : e.anim === 2 ? 0.35 : 0;
      e.glow = (e.glow || 0) + (want - (e.glow || 0)) * Math.min(1, dt * 6);
      k.setGlow(e.glow);
    }
    k.setLocomotion(e.speed);
    k.update(dt, mixerRate(d2));
  }

  function animate(e, dt, t, near) {
    if (e.model.kit) { animateKit(e, dt, e.d2); return; }
    const m = e.model, body = m.body;
    // hurt flash
    if (e.hurt > 0) e.hurt -= dt;
    const fl = e.hurt > 0 ? e.hurt / VIEW.hurtFlash : 0;
    for (const f of Object.values(m.flesh)) f.emissive.copy(f.userData.fill).add(HURT.setRGB(fl * 0.9, fl * 0.3, fl * 0.2));
    if (!near) return;
    const spec = SPEC[e.name];
    const want = e.speed > 0.25 ? 1 : 0;
    e.mv += (want - e.mv) * Math.min(1, dt * 10);
    e.phase += (e.speed / spec.step) * Math.PI * 2 * dt;
    for (const h of m.legs) {
      const ph = e.phase + h.userData.ph;
      const s = Math.sin(ph) * m.amp * e.mv;
      if (m.kind === 'swing') h.rotation.x = s; else h.rotation.y = s;
      h.userData.baseY ??= h.position.y;
      h.position.y = h.userData.baseY + Math.max(0, Math.cos(ph)) * m.lift * e.mv;
    }
    const breathe = Math.sin(t * 1.7 + e.seed) * spec.bob * 0.4;
    let by = breathe + Math.abs(Math.sin(e.phase)) * spec.bob * e.mv;
    let bz = 0, rx = 0;
    // attack lunge / rear
    if (e.atk > 0) {
      e.atk -= dt;
      const k = 1 - Math.max(0, e.atk) / e.atkDur;
      const w = Math.sin(Math.PI * k);
      const vey = ALIENS[e.name]?.stands ?? e.name;   // a camp creature moves like the Vey it stands in for (Q.7b)
      const reach = vey === 'spitter' ? -0.15 : vey === 'tyrant' ? 0.5 : vey === 'skitter' ? 0.9 : 0.5;
      if (e.atkKind === 'spit') { rx = 0.5 * w; by += 0.08 * w; } // rear back to spit
      else if (e.atkKind === 'slam') { rx = k < 0.5 ? 0.5 * w * 1.6 : -0.3 * w; by += (k < 0.5 ? 1.4 : -0.4) * w * spec.bob * 8; }
      else { bz = -reach * w * (vey === 'skitter' ? 1 : 1.4); rx = -0.35 * w; }
    } else if (e.anim === 2) rx = -0.1;
    body.position.set(0, by, bz);
    body.rotation.x = rx;
    // type specials
    if (m.sac) { const p = 1 + 0.14 * Math.sin(t * 4 + e.seed) + (e.atk > 0 ? 0.25 * Math.sin(Math.PI * (1 - e.atk / e.atkDur)) : 0); m.sac.scale.set(0.3 * p, 0.3 * p, 0.34 * p); }
    if (e.name === 'broodmother') {
      const p = 1 + 0.08 * Math.sin(t * 2.6 + e.seed);
      m.core.scale.set(0.8 * p, 0.7 * p, 1.0 * p);
      m.sacs.forEach((s, i) => s.scale.setScalar(0.28 * (1 + 0.15 * Math.sin(t * 3 + i))));
    }
    if (e.name === 'tyrant') { const p = 1 + 0.1 * Math.sin(t * 2 + e.seed); m.core.scale.set(1.0 * p, 0.8 * p, 1.3 * p); }
  }

  function frame(dt) {
    const nowMs = performance.now();
    const renderT = nowMs - VIEW.interpDelay;
    const t = nowMs / 1000;
    timeNow = t;
    S.nestGlow.emissiveIntensity = 1.2 + 0.5 * Math.sin(t * 2.2);
    S.core.emissiveIntensity = 1.1 + 0.6 * Math.sin(t * 3);
    S.acid.emissiveIntensity = 1.2 + 0.4 * Math.sin(t * 4);
    const cp = cam.position;
    const cmd = game.mode === 'commander';
    const q = getQuality();
    const far = cmd ? q.actorFarCommander : q.actorFarRange;
    const fullR2 = q.actorFullRange * q.actorFullRange;
    let cands = null;
    for (const e of ents.values()) {
      const dx = e.x - cp.x, dz = e.z - cp.z, dy = e.y - cp.y;
      e.d2 = dx * dx + dy * dy + dz * dz;
      e.show = nowMs - e.lastSeen <= VIEW.staleAfter && e.d2 < far * far;
      e.full = false;
      if (e.show && e.d2 < fullR2) (cands ||= []).push(e);
    }
    if (cands) {
      cands.sort((a, b) => a.d2 - b.d2);
      for (let i = 0; i < cands.length && i < q.actorFullMax; i++) cands[i].full = true;
    }
    for (const b of imps.values()) b.begin();
    pipBatch.begin();
    for (const b of tameBatches) b?.begin();
    for (const e of ents.values()) {
      const d2 = e.d2, show = e.show;
      e.group.visible = show && e.full;
      e.shown = show;
      if (!show) { if (e.bar) e.bar.group.visible = false; continue; }
      const s = sample(e, renderT);
      const x = s.a.x + (s.c.x - s.a.x) * s.k, y = s.a.y + (s.c.y - s.a.y) * s.k, z = s.a.z + (s.c.z - s.a.z) * s.k;
      const yaw = lerpAngle(s.a.yaw, s.c.yaw, s.k);
      e.speed = s.span > 0 ? Math.hypot(s.c.x - s.a.x, s.c.z - s.a.z) / (s.span / 1000) : 0;
      e.anim = s.a.anim;
      if (e.name === 'tyrant') tyrantTell(e, x, y, z);
      if (s.a.anim === 3 && !e.hurtSeen) { e.hurt = VIEW.hurtFlash; e.hurtSeen = true; } else if (s.a.anim !== 3) e.hurtSeen = false;
      e.x = x; e.y = y; e.z = z; e.yaw = yaw;
      e.group.position.set(x, y + (e.rise || 0), z);
      e.group.rotation.y = yaw;
      if (e.team !== null) { // a tamed brood (Tamer): its team's ring at its feet
        const rr = VIEW.pipRadius[e.name];
        (tameBatches[e.team] ??= teamRing(e.team)).add(x, y + 0.2, z, 0, rr, rr, rr);
      }
      if (cmd && e.team === null) {
        // From the commander's height a Vey is a few pixels: a glowing ground marker keeps it readable.
        const pr = VIEW.pipRadius[e.name] * Math.min(4, Math.max(1, Math.sqrt(d2) / 40));
        pipBatch.add(x, y + 0.2, z, 0, pr, pr, pr);
      }
      if (!e.full) {
        impBatch(e.name).add(x, y + (e.rise || 0), z, yaw, e.sc);
        if (e.bar) e.bar.group.visible = false;
        continue;
      }
      animate(e, dt, t, d2 < VIEW.animRange * VIEW.animRange);
      // health bar when damaged
      if (e.hp < 0.999 && e.hp > 0 && !game.targeting?.bars?.replaces3d()) {
        const b = bar(e);
        b.group.visible = true;
        const dist = Math.sqrt(d2);
        const sc = Math.min(5, Math.max(1, dist / 28)) * (e.name === 'tyrant' ? 3 : (ALIENS[e.name]?.stands ?? e.name) === 'skitter' ? 0.7 : 1);
        b.group.position.set(x, y + (e.rise || 0) + SPEC[e.name].barY * e.sc + 0.2 * sc, z);
        b.group.quaternion.copy(cam.quaternion);
        b.group.scale.setScalar(sc);
        const w = 1.24, hp = Math.max(0.02, e.hp);
        b.fill.scale.set(w * hp, 0.1, 1);
        b.fill.position.x = -w * (1 - hp) / 2;
      } else if (e.bar) e.bar.group.visible = false;
    }
    for (const b of imps.values()) b.end();
    pipBatch.end();
    for (const b of tameBatches) b?.end();
    const nestFar = (cmd ? q.actorFarCommander : q.actorFarRange) + 120;
    getHiveKit()?.beat(t);
    for (const v of nests.values()) {
      v.obj.visible = v.obj.position.distanceToSquared(cp) < nestFar * nestFar;
      const tilt = v.obj.userData.tilt;
      if (v.regrow > 0) {
        v.regrow = Math.max(0, v.regrow - dt);
        const k = 1 - v.regrow / VIEW.regrowTime;
        tilt.scale.y = 0.6 + 0.4 * (1 - (1 - k) * (1 - k));
      } else if (v.data.alive !== false) {
        tilt.scale.y = 1 + Math.sin(t * 1.3 + v.obj.position.x) * 0.012;
      }
    }
    updateFx(dt);
  }

  // ---------------------------------------------------------------- minimap overlay

  const hud = game.hud;
  const origDraw = hud?.drawMinimap;
  if (origDraw && hud.mctx) {
    hud.drawMinimap = function patched() {
      origDraw.call(this);
      try { drawMinimapOverlay(this); } catch { /* never break the HUD */ }
    };
  }

  function drawMinimapOverlay(h) {
    const c = h.minimap, ctx = h.mctx, N = c.width;
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2);
    ctx.clip();
    for (const v of nests.values()) {
      const [x, y] = h.map(v.obj.position.x, v.obj.position.z, N);
      const r = v.data.kind === 'lair' ? 5.5 : 4;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
      ctx.closePath();
      if (game.vision?.markState(v.obj.position.x, v.obj.position.z, 12) === 'mem') { // U.4: remembered nest: no alive or dead state
        ctx.globalAlpha = 0.55; ctx.strokeStyle = '#8c7a96'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.globalAlpha = 1;
        continue;
      }
      if (v.data.alive !== false) { ctx.fillStyle = COL.mapNest; ctx.fill(); ctx.strokeStyle = COL.mapNestEdge; } else { ctx.strokeStyle = COL.mapDead; }
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.fillStyle = COL.mapAlien;
    const nowMs = performance.now();
    for (const e of ents.values()) {
      if (nowMs - e.lastSeen > VIEW.staleAfter) continue;
      const [x, y] = h.map(e.x, e.z, N);
      const vey = ALIENS[e.name]?.stands ?? e.name;
      const r = vey === 'tyrant' ? 4 : vey === 'skitter' ? 1.3 : vey === 'spitter' ? 1.7 : 2.4;
      ctx.fillStyle = COL.mapHalo; ctx.fillRect(x - r - 1, y - r - 1, r * 2 + 2, r * 2 + 2); // dark halo so a Vey reads on green ground
      ctx.fillStyle = e.team === null ? COL.mapAlien : TEAMS[e.team].color; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- system interface

  return {
    id: 'aliens',

    /** The type key of a creature id ('a<n>'), or null. */
    typeOf(id) { return ents.get(idNum(id))?.name ?? null; },

    /** Living aliens for targeting: [{ id ('a<n>'), name, x, y, z, radius, height, hp (0..1) }]. */
    targets() {
      const out = [];
      for (const e of ents.values()) {
        const d = ALIENS[e.name];
        if (e.shown !== false && !e.dormant && d) out.push({ id: `a${e.key}`, name: d.name, ...(e.team !== null && { team: e.team, sub: 'Tamed brood' }), x: e.x, y: e.y, z: e.z, radius: d.radius, height: d.perch?.[e.nestKind] ?? d.height, hp: e.hp });
      }
      return out;
    },

    onWelcome(data) {
      if (!data) return;
      if (data.types?.length) types = data.types;
      for (const n of data.nests || []) setNest(n);
      for (const [id, type, x, y, z, yaw, hp01, dormant, team] of data.aliens || []) make(id, type, x, y, z, yaw, hp01, dormant, team ?? null);
    },

    onSnap(data) {
      if (!data?.a) return;
      const now = performance.now();
      for (const [id, x, y, z, yaw, anim] of data.a) {
        const e = ents.get(id);
        if (!e) continue;
        e.lastSeen = now;
        e.buf.push({ t: now, x, y, z, yaw, anim });
        if (e.buf.length > 12) e.buf.shift();
      }
    },

    messages: {
      alienadd(msg) {
        const e = make(msg.id, msg.type, msg.x, msg.y, msg.z, 0, 1, 0, msg.m ?? null);
        if (e) {
          const p = e.group.position;
          particles.burst(p.x, p.y + 0.2, p.z, 8, COL.core, 2.5, 0.1, 0.5);
        }
      },
      aliendel(msg) { const e = ents.get(idNum(msg.id)); if (e) kill(e); },
      alienwake(msg) { const e = ents.get(idNum(msg.id)); if (e) { e.dormant = false; sfx.alien('aggro', [e.x, e.y, e.z]); } },
      alienhit(msg) { const e = ents.get(idNum(msg.id)); if (e) hit(e, msg.hp01); },
      nest(msg) { nestEvent(msg); },
      alienatk(msg) { attack(msg); game.systems.find((s) => s.id === 'music')?.onAlienAttack(msg); },
    },

    frame,

    dispose() {
      offKit(); offHive();
      if (origDraw && hud) hud.drawMinimap = origDraw;
      for (const e of [...ents.values()]) drop(e);
      for (const b of imps.values()) b.dispose();
      pipBatch.dispose(); impMat.dispose();
      for (const b of tameBatches) { if (b) { b.mesh.material.dispose(); b.dispose(); } }
      for (const c of corpses) disposeAlien(c.model);
      for (const r of rings) r.mesh.material.dispose();
      particles.dispose(scene);
      scene.remove(root);
      nests.clear(); corpses.length = 0; spits.length = 0; rings.length = 0;
    },

    // exposed for tests / console debugging
    debug: { ents, nests, particles, get time() { return timeNow; } },
  };
}
