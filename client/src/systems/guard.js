// Client half of guard and committed swings (shared/game/systems/guard.js, DESIGN §17.19 A). The match decides everything; this
// sends the buttons and draws what the match says: the blade moves of every soldier (blade-moves.js) and what surrounds them (blade-fx.js:
// trail, lit edge, ward), sparks, the short standstill of a clash and the jolt of the picture.
//
// game.guardCtl (null unless the match runs with `settings.guard`), used by systems/aim.js for the mouse buttons:
//   swing()       the left button is down with a melee weapon: ask for a swing
//   hold(on)      the right button: keep the guard up while it is down

import './guard.css';
import { GUARD } from '../../../shared/game/guard-data.js';
import { GUARD_UI as U } from '../guard-ui-data.js';
import { BladeTrail, BladeEdge, Ward } from '../blade-fx.js';
import { sfx } from '../sfx.js';

/** Which way a cut goes through its target, in the attacker's axes: [left, up, forward]. */
const ALONG = { cutA: [0.86, -0.50, 0.1], cutB: [-0.97, -0.18, 0.1], heavy: [0, -1, 0.1], lunge: [0, 0.1, 1] };

export default function guard(game) {
  let on = false, held = false, askedGuard = 0, askedSwing = 0, cueT = 0;
  const bodies = new Map();       // id → { guardAt, swing: { kind, at, until }, staggerUntil, look: { body, view } } (performance.now() ms)
  const of = (id) => { let b = bodies.get(id); if (!b) bodies.set(id, b = { guardAt: null, swing: null, staggerUntil: 0, look: {} }); return b; };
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

  /** The moves and lights of a soldier: `body` as others see it, `view` my own hands. Made when first needed. */
  function lookOf(id, b, side) {
    if (b.look[side]) return b.look[side];
    const parent = side === 'view' ? game.camera : game.scene, R = { trail: new BladeTrail(parent), edge: new BladeEdge(), ward: new Ward(parent, U.ward[side], U.ward.strength[side]), was: false };
    if (side === 'view') R.ward.mesh.position.set(0, U.ward.view.y, U.ward.view.z);
    return b.look[side] = R;
  }
  /** The blade layers that show this soldier now. */
  const layers = (id) => [game.bodyOf(id)?.character?.fight, id === mine() ? game.soldier.viewModel.fight : null].filter(Boolean);
  const inFirst = (id) => id === mine() && !game.soldier.rig.thirdPerson;

  // the jolt of the picture: a spring per axis (pitch, yaw, roll)
  const jolt = { x: 0, y: 0, z: 0 };
  function punch(x, y, z) { const f = U.punch.freq; jolt.x += x * f; jolt.y += y * f; jolt.z += z * f; }
  function settle(dt) {
    const p = game.soldier.rig.punch, f = U.punch.freq, n = Math.max(1, Math.ceil(dt / 0.008)), h = Math.min(dt, 0.1) / n;
    for (const k of ['x', 'y', 'z']) for (let i = 0; i < n; i++) { jolt[k] += (-f * f * p[k] - 2 * U.punch.damp * f * jolt[k]) * h; p[k] += jolt[k] * h; }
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
    const b = of(m.a), now = performance.now(), heavy = m.k === 'heavy';
    b.swing = { kind: m.k, at: now, until: now + m.s * 1000 };
    b.guardAt = null;
    for (const L of layers(m.a)) L.swing(m.k, m.s);
    sfx.guard(heavy ? 'heavy' : 'windup', game.posOf(m.a));
  }

  function onGuard(m) {
    const b = of(m.a);
    b.guardAt = m.on ? performance.now() : null;
    if (m.on) sfx.guard('up', game.posOf(m.a));
  }

  function onClash(m) {
    const now = performance.now(), b = of(m.a), me = mine(), a = game.posOf(m.a), v = m.v ? game.posOf(m.v) : null, w = GUARD.weapon;
    const kind = b.swing?.kind || 'light', heavy = kind === 'heavy', Al = layers(m.a), move = (inFirst(m.a) ? Al[Al.length - 1] : Al[0])?.move?.id || 'cutA';
    b.swing = null;
    if (m.r === 'stop') { Al.forEach((L) => L.halt()); if (m.a === me) say(U.text.stop, 'bad'); else say(U.text.stopped, 'good'); return; }
    Al.forEach((L) => L.land());
    if (!v || !a) return;
    const vb = of(m.v), Vl = layers(m.v), victim = game.bodyOf(m.v), yaw = Math.atan2(v[0] - a[0], v[2] - a[2]), P = U.punch, side = move === 'cutB' ? -1 : 1;
    if (victim) victim.hitFrom = { xz: [a[0], a[2]], at: now };
    if (m.a === me) game.combatText.onHit({ a: m.a, v: m.v, w, r: 1, n: m.n });
    if (m.a === me && m.r !== 'guard') game.hud.hitmarker(false, false);
    const still = U.freeze[m.r];
    for (const L of [...Al, ...Vl]) L.freeze(still);
    if (m.r === 'hit' || m.r === 'break') {
      const [l, u, f] = ALONG[move] || ALONG.cutA, c = Math.cos(yaw), s = Math.sin(yaw), at = [v[0] - s * 0.22, v[1] + 0.12, v[2] - c * 0.22];
      if (!inFirst(m.v)) game.effects.vfx.cut(at, [l * c + f * s, u, f * c - l * s], heavy, U.colors.cut);
      if (m.a === me) punch(-P.hit, 0, 0);
      if (m.v === me) punch(P.hurt * 0.5, side * P.hurt * 0.6, side * P.hurt); else Vl.forEach((L) => L.hit(U.knock.hurt));
    }
    if (m.r === 'hit') { sfx.impact(false, v); return; }
    if (m.r === 'break') {
      vb.guardAt = null; vb.staggerUntil = now + m.s * 1000;
      Vl.forEach((L) => L.stagger(m.s));
      for (const R of Object.values(vb.look)) R.ward.strike(0, 0.2);
      if (!inFirst(m.v)) game.effects.vfx.clash([v[0] - Math.sin(yaw) * 0.5, v[1] + 0.2, v[2] - Math.cos(yaw) * 0.5], yaw, true, U.colors.heavy);
      sfx.guard('break', v);
      if (m.v === me) { punch(P.broken, 0, P.broken * 0.5); say(U.text.broken, 'bad'); } else if (m.a === me) say(U.text.broke, 'good');
      return;
    }
    const fresh = m.r === 'guard';
    game.effects.vfx.clash([v[0] - Math.sin(yaw) * 0.62, v[1] + 0.18, v[2] - Math.cos(yaw) * 0.62], yaw + Math.PI, fresh && !inFirst(m.v), U.colors[fresh ? 'fresh' : 'held']);
    for (const R of Object.values(vb.look)) R.ward.strike(side * -0.25, 0.25);
    Vl.forEach((L) => L.hit(fresh ? U.knock.guarded : U.knock.held));
    if (m.v === me) punch(P.guarded, 0, side * P.guarded);
    sfx.guard(m.r === 'guard' ? 'clash' : 'soft', v);
    if (m.r === 'guard') {
      b.staggerUntil = now + m.s * 1000;
      b.guardAt = null;
      Al.forEach((L) => { L.stagger(m.s); L.hit(U.knock.clashed); });
      if (m.a === me) punch(-P.clashed, 0, -side * P.clashed);
      if (m.v === me) say(U.text.guarded, 'good'); else if (m.a === me) say(U.text.staggered, 'bad');
    } else if (m.v === me) say(U.text.held, 'bad'); else if (m.a === me) say(U.text.heldFoe, 'good');
  }

  /** One soldier's lights after it was posed: `side` body or view, `blade` the weapon object, `shown` whether this side is on screen. */
  function light(id, b, side, L, blade, shown, now, dt) {
    const R = lookOf(id, b, side), T = U.trail, kind = b.swing?.kind || L.move?.kind || 'light', up = b.guardAt !== null, cutting = shown && L.cutting && !!blade;
    if (cutting && !R.was) {
      R.trail.life = T.life[kind]; R.trail.color(U.colors[kind], T.hdr[side]);
      sfx.shot(GUARD.weapon, game.posOf(id));
      if (side === 'view' || inFirst(id) || id === mine()) { const [x, y, z] = U.punch.swing, s = L.move?.id === 'cutB' ? -1 : 1; punch(x, y * s, z * s); }
    }
    R.was = cutting;
    if (!shown) R.trail.count = 0;
    R.trail.update(L.stop > 0 ? 0 : dt, blade, cutting);
    const wind = b.swing && now < b.swing.until ? Math.min(1, (now - b.swing.at) / (b.swing.until - b.swing.at) / U.edge.rise) : 0;
    R.edge.update(shown ? blade : null, wind * wind * U.edge[kind] * (side === 'view' ? 0.5 : 1), U.colors[kind]);
    R.ward.update(dt, up, up ? Math.max(0, 1 - (now - b.guardAt) / (GUARD.guard.fresh * 1000)) : R.ward.u.left.value, shown);
    return R;
  }

  function draw(id, b, now, dt) {
    const s = stance(id), first = inFirst(id), rec = game.bodyOf(id), C = rec?.character;
    if (id === mine()) {
      const vm = game.soldier.viewModel, L = vm.fight || vm.setFight(U.style, U.lamp);
      if (L.state === 'guard' || (L.state === 'ready' && b.guardAt !== null)) L.guard(b.guardAt !== null);
      light(id, b, 'view', L, vm.current, first && !!s, now, dt);
    }
    const L = C && (C.fight || C.setFight(U.style));
    if (L) {
      if (L.state === 'guard' || (L.state === 'ready' && b.guardAt !== null)) L.guard(b.guardAt !== null);
      const R = light(id, b, 'body', L, rec.gun, !first && !!s && C.group.visible && !C.dead, now, dt), W = U.ward.body;
      if (s) { const k = game.race.height / 1.8; R.ward.mesh.position.set(s.x + Math.sin(s.face) * W.z * k, s.y + W.y * k, s.z + Math.cos(s.face) * W.z * k); R.ward.mesh.rotation.y = s.face; }
    }
  }

  function clear() { for (const b of bodies.values()) { b.guardAt = null; b.swing = null; b.staggerUntil = 0; } for (const id of bodies.keys()) layers(id).forEach((L) => L.clear()); held = false; }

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

    frame(dt) {
      if (!on) return;
      const now = performance.now(), me = of(mine());
      if (!inFight()) held = false;
      if (held && me.guardAt === null && now - askedGuard > U.resend) { askedGuard = now; game.net.send({ t: 'guard', on: 1 }); }
      document.body.classList.toggle('staggered', now < me.staggerUntil);
      of(mine());
      for (const [n, body] of game.bodies) if (body.alive) of(`p${n}`);      // everyone stands ready, not only who has fought
      for (const [id, b] of bodies) draw(id, b, now, dt);
      settle(dt);
    },

    dispose() {
      clearTimeout(cueT);
      cue.remove();
      document.body.classList.remove('staggered');
      for (const b of bodies.values()) for (const R of Object.values(b.look)) { R.trail.dispose(); R.edge.dispose(); R.ward.dispose(); }
      delete game.guardCtl;
    },
  };
}
