// Client half of guard and committed swings (shared/game/systems/guard.js, DESIGN §17.19 A). The match decides everything; this
// sends the buttons and draws what the match says: windups, the light screen of a guard, clashes and staggers.
//
// game.guardCtl (null unless the match runs with `settings.guard`), used by systems/aim.js for the mouse buttons:
//   swing()       the left button is down with a melee weapon: ask for a swing
//   hold(on)      the right button: keep the guard up while it is down

import './guard.css';
import * as THREE from 'three';
import { GUARD } from '../../../shared/game/guard-data.js';
import { GUARD_UI as U } from '../guard-ui-data.js';
import { sfx } from '../sfx.js';

const ACTION = { lunge: 'melee.dash', heavy: 'melee.stagger' };   // which of SWING.specials a swing looks like

export default function guard(game) {
  let on = false, held = false, askedGuard = 0, askedSwing = 0, cueT = 0;
  const bodies = new Map();       // id → { guardAt, swing: { kind, until }, staggerUntil, mesh, flashAt, glintAt, starAt } (performance.now() ms)
  const of = (id) => { let b = bodies.get(id); if (!b) bodies.set(id, b = { guardAt: null, swing: null, staggerUntil: 0, mesh: null, flashAt: -1e9, glintAt: 0, starAt: 0 }); return b; };
  const mine = () => `p${game.myId}`;
  const inFight = () => game.mode === 'soldier' && game.soldier.alive && !game.chatting;

  const cue = document.createElement('div');
  cue.id = 'guard-cue';
  document.getElementById('hud')?.append(cue);
  function say(text, tone) {
    cue.textContent = text;
    cue.className = tone;
    cue.classList.add('on');
    clearTimeout(cueT);
    cueT = setTimeout(() => cue.classList.remove('on'), U.cue);
  }

  // A curved screen of light in front of the body, 120 degrees wide like the guard itself. The body faces +Z.
  const P = U.panel;
  const geo = new THREE.CylinderGeometry(P.radius, P.radius, P.height, 24, 1, true, -GUARD.guard.arc, GUARD.guard.arc * 2).translate(0, P.y + P.height / 2, 0);
  const edges = new THREE.EdgesGeometry(geo, 60);
  function screenOf(b) {
    if (b.mesh) return b.mesh;
    const mat = (o) => ({ color: U.colors.fresh, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending });
    b.mesh = new THREE.Group();
    b.mesh.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ ...mat(P.fresh), side: THREE.DoubleSide })), new THREE.LineSegments(edges, new THREE.LineBasicMaterial(mat(1))));
    game.scene.add(b.mesh);
    return b.mesh;
  }

  /** Where a body stands and faces: { x, y, z, face } or null. Mine is the predicted one. */
  function stance(id) {
    if (id === mine()) { const s = game.soldier; return s.alive ? { x: s.pos.x, y: s.pos.y, z: s.pos.z, face: s.yaw + Math.PI } : null; }
    const g = game.bodyOf(id)?.character?.group;
    return g?.visible ? { x: g.position.x, y: g.position.y, z: g.position.z, face: g.rotation.y } : null;
  }

  const ctl = {
    swing() {
      const now = performance.now();
      if (now - askedSwing < U.resend) return;
      askedSwing = now;
      game.net.send({ t: 'swing' });
    },
    hold(value) {
      if (held === value) return;
      held = value;
      askedGuard = 0;
      if (!value) game.net.send({ t: 'guard', on: 0 });
    },
  };

  function onSwing(m) {
    const b = of(m.a), now = performance.now(), body = game.bodyOf(m.a), at = game.posOf(m.a), heavy = m.k === 'heavy';
    b.swing = { kind: m.k, until: now + m.s * 1000 };
    body?.character?.swing(m.w, ACTION[m.k] || null, m.s / U.strike);
    if (m.a === mine()) game.soldier.viewModel.swing(heavy, m.s / U.viewStrike);
    sfx.guard(heavy ? 'heavy' : 'windup', at);
  }

  function onGuard(m) {
    const b = of(m.a);
    b.guardAt = m.on ? performance.now() : null;
    if (m.on) sfx.guard('up', game.posOf(m.a));
  }

  /** The point a swing that met nobody ends at: straight ahead, at chest height. */
  function ahead(id) {
    const s = stance(id), at = game.posOf(id), r = GUARD.swings.light.reach * 0.8;
    return s && at ? [at[0] + Math.sin(s.face) * r, at[1], at[2] + Math.cos(s.face) * r] : null;
  }

  function onClash(m) {
    const now = performance.now(), b = of(m.a), me = mine(), a = game.posOf(m.a), v = m.v ? game.posOf(m.v) : null, w = GUARD.weapon;
    b.swing = null;
    if (m.r === 'stop') { if (m.a === me) say(U.text.stop, 'bad'); else say(U.text.stopped, 'good'); return; }
    const to = v || ahead(m.a);
    if (a && to) { game.effects.swing(a, to, w, m.r === 'hit' || m.r === 'break'); sfx.shot(w, a); }
    if (!v) return;
    const vb = of(m.v), victim = game.bodyOf(m.v);
    if (victim && a) victim.hitFrom = { xz: [a[0], a[2]], at: now };
    if (m.a === me) game.combatText.onHit({ a: m.a, v: m.v, w, r: 1, n: m.n });
    if (m.a === me && m.r !== 'guard') game.hud.hitmarker(false, false);
    if (m.r === 'hit') { sfx.impact(false, v); return; }
    if (m.r === 'break') {
      vb.guardAt = null; vb.staggerUntil = now + m.s * 1000;
      sfx.guard('break', v);
      if (m.v === me) say(U.text.broken, 'bad'); else if (m.a === me) say(U.text.broke, 'good');
      return;
    }
    vb.flashAt = now;
    if (a) {                                     // sparks where the blade met the guard
      const mid = [(a[0] + v[0]) / 2, (a[1] + v[1]) / 2 + 0.1, (a[2] + v[2]) / 2];
      game.effects.vfx.slashHit(mid, Math.atan2(a[0] - v[0], a[2] - v[2]), m.r === 'guard', U.colors[m.r === 'guard' ? 'fresh' : 'held']);
    }
    sfx.guard(m.r === 'guard' ? 'clash' : 'soft', v);
    if (m.r === 'guard') {
      b.staggerUntil = now + m.s * 1000;
      b.guardAt = null;
      game.bodyOf(m.a)?.character?.flinch?.(0.6, [v[0], v[2]]);
      if (m.v === me) say(U.text.guarded, 'good'); else if (m.a === me) say(U.text.staggered, 'bad');
    } else if (m.v === me) say(U.text.held, 'bad'); else if (m.a === me) say(U.text.heldFoe, 'good');
  }

  function draw(id, b, now) {
    const s = stance(id), first = id === mine() && !game.soldier.rig.thirdPerson;
    const flash = Math.max(0, 1 - (now - b.flashAt) / P.flashFor), up = b.guardAt !== null;
    if (b.mesh || up) {
      const mesh = screenOf(b);
      mesh.visible = !!s && (up || flash > 0);
      if (mesh.visible) {
        const fresh = up ? now - b.guardAt <= GUARD.guard.fresh * 1000 : true;
        mesh.position.set(s.x, s.y, s.z);
        mesh.rotation.y = s.face;
        const [skin, line] = mesh.children, base = (fresh ? P.fresh : P.held) * (first ? P.first / P.fresh : 1);
        skin.material.color.set(fresh ? U.colors.fresh : U.colors.held); line.material.color.copy(skin.material.color);
        skin.material.opacity = Math.max(up ? base : 0, flash * P.flash * (first ? 0.4 : 1));
        line.material.opacity = Math.min(1, skin.material.opacity * 1.8);
      }
    }
    if (!s) return;
    if (b.swing && now < b.swing.until && now >= b.glintAt && !first) {      // the blade lights up while it is raised: the thing to watch for
      b.glintAt = now + U.glint.every;
      const heavy = b.swing.kind === 'heavy', gun = game.bodyOf(id)?.gun, p = new THREE.Vector3(s.x, s.y + game.race.height * 0.95, s.z);
      if (gun?.userData.muzzle) { gun.updateWorldMatrix(true, false); p.copy(gun.userData.muzzle).applyMatrix4(gun.matrixWorld); }
      game.effects.vfx.flare([p.x, p.y, p.z], U.colors[heavy ? 'heavy' : 'light'], heavy ? U.glint.heavy : U.glint.light, 0.14, 0.4);
    }
    if (now < b.staggerUntil && now >= b.starAt && !first) {
      b.starAt = now + U.stars;
      game.effects.stun([s.x, s.y + game.race.height * 0.85, s.z]);
    }
  }

  function clear() { for (const b of bodies.values()) { b.guardAt = null; b.swing = null; b.staggerUntil = 0; } held = false; }

  return {
    id: 'guard',

    onWelcome(data) {
      on = !!data?.on;
      if (!on) return;
      game.guardCtl = ctl;
      const rig = game.soldier.rig;
      rig.zoomTarget = rig.dist = U.camera.zoom; rig.shoulder = U.camera.shoulder; rig.pitch = U.camera.pitch;
    },

    onSnap(d) {
      if (!d) return;
      const b = of(mine());
      if (!d[0]) b.guardAt = null; else if (b.guardAt === null) b.guardAt = performance.now();
    },

    messages: { swing: onSwing, guard: onGuard, clash: onClash },
    clear,

    frame() {
      if (!on) return;
      const now = performance.now(), me = of(mine());
      if (!inFight()) held = false;
      if (held && me.guardAt === null && now - askedGuard > U.resend) { askedGuard = now; game.net.send({ t: 'guard', on: 1 }); }
      document.body.classList.toggle('staggered', now < me.staggerUntil);
      for (const [id, b] of bodies) draw(id, b, now);
    },

    dispose() {
      clearTimeout(cueT);
      cue.remove();
      document.body.classList.remove('staggered');
      for (const b of bodies.values()) if (b.mesh) { b.mesh.removeFromParent(); for (const c of b.mesh.children) c.material.dispose(); }
      geo.dispose(); edges.dispose();
      delete game.guardCtl;
    },
  };
}
