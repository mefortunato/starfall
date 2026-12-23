// Client half of guard and committed swings (shared/game/systems/guard.js, DESIGN §17.19 A). The match decides everything; this
// sends the buttons and draws what the match says: the blade moves of every soldier (blade-moves.js) and what surrounds them (blade-fx.js:
// trail, lit edge, ward), sparks, the short standstill of a clash and the jolt of the picture.
//
// Every unit fights with its own weapon and its own set of moves (units-data.js `look`), while that weapon is in hand.
//
// game.guardCtl (null when the match runs with `settings.guard: false`), used by systems/aim.js for the mouse buttons:
//   swing()       the left button is down with my unit's weapon: ask for a swing
//   hold(on)      the right button: keep the guard up while it is down (draws the unit's weapon first)
// In tab mode the right button turns the camera, so the `guard` key does it there; it works in aim mode too.

import './guard.css';
import { unitTier, tierOfItems, tierOfWeapon } from '../../../shared/game/units-data.js';
import { GUARD_UI as U } from '../guard-ui-data.js';
import { BladeTrail, BladeEdge, Ward } from '../blade-fx.js';
import { matches } from '../keybinds.js';
import { sfx } from '../sfx.js';

/** Which way a cut goes through its target, in the attacker's axes: [left, up, forward]. */
const ALONG = { cutA: [0.86, -0.50, 0.1], cutB: [-0.97, -0.18, 0.1], riseA: [0.72, 0.66, 0.1], cleaveB: [-0.76, -0.62, 0.1], sweepA: [1, 0, 0.1], sweepB: [-1, 0, 0.1], heavy: [0, -1, 0.1], lunge: [0, 0.1, 1] };
/** The moves of the profession extras (systems/extras.js) borrow a swing's lights. */
const AS = { slam: 'heavy' }, asSwing = (k) => AS[k] ?? (U.colors[k] ? k : null);

export default function guard(game) {
  let on = false, held = false, keyHeld = false, askedGuard = 0, askedSwing = 0, cueT = 0;
  const bodies = new Map();       // id → { guardAt, swing: { kind, at, until }, staggerUntil, look: { body, view } } (performance.now() ms)
  const of = (id) => { let b = bodies.get(id); if (!b) bodies.set(id, b = { guardAt: null, swing: null, staggerUntil: 0, look: {} }); return b; };
  const mine = () => `p${game.myId}`;
  /** The melee weapon a soldier has in hand now, or null when it is a gun; and the numbers of the unit it belongs to. */
  const weaponOf = (id) => { const w = id === mine() ? game.soldier.arsenal?.cur : game.bodyOf(id)?.weapon; return tierOfWeapon(w) ? w : null; };
  const unitOf = (id) => unitTier(tierOfWeapon(weaponOf(id)));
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
    say, punch, body: of,
    /** Something other than a blade staggered soldier `id`. */
    stagger(id, s) { const b = of(id); b.swing = null; b.guardAt = null; b.staggerUntil = performance.now() + s * 1000; for (const L of layers(id)) L.stagger(s); },
    get guarding() { return held; },                 // the guard button is down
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
      const s = game.soldier, tier = value && inFight() && tierOfItems(s.arsenal?.items);
      if (tier && !tierOfWeapon(s.arsenal.cur)) s.select(unitTier(tier).weapon);
      if (!value) game.net.send({ t: 'guard', on: 0 });
    },
  };

  function onSwing(m) {
    const b = of(m.a), now = performance.now(), heavy = asSwing(m.k) === 'heavy' || tierOfWeapon(m.w) === 3;
    b.swing = { kind: m.k, at: now, until: now + m.s * 1000 };
    b.guardAt = null;
    for (const L of layers(m.a)) L.swing(m.k, m.s);
    for (const sys of game.systems) sys.onWindup?.(m);
    if (m.a === mine()) { const t = game.soldier.now; game.hud.attackBar?.onAttack?.(t, t + (unitTier(tierOfWeapon(m.w)).swings[m.k]?.interval ?? 0)); }
    sfx.guard(heavy ? 'heavy' : 'windup', game.posOf(m.a));
  }

  function onGuard(m) {
    const b = of(m.a);
    b.guardAt = m.on ? performance.now() : null;
    if (m.on) sfx.guard('up', game.posOf(m.a));
  }

  function onClash(m) {
    const now = performance.now(), b = of(m.a), me = mine(), a = game.posOf(m.a), v = m.v ? game.posOf(m.v) : null, w = weaponOf(m.a) || 'blade';
    const kind = b.swing?.kind || 'light', heavy = kind === 'heavy', Al = layers(m.a), move = (inFirst(m.a) ? Al[Al.length - 1] : Al[0])?.move?.id || 'cutA';
    b.swing = null;
    if (m.r === 'stop') { Al.forEach((L) => L.halt()); if (m.a === me) say(m.k && m.k !== 'heavy' ? U.text.stopMove : U.text.stop, 'bad'); else say(U.text.stopped, 'good'); return; }
    Al.forEach((L) => L.land());
    if (!v || !a) return;
    // a creature or a building is hit where the blade meets it, not at its middle
    if (m.v[0] !== 'p') { const d = Math.hypot(v[0] - a[0], v[2] - a[2]) || 1, k = Math.min(1, U.contact / d); v[0] = a[0] + (v[0] - a[0]) * k; v[2] = a[2] + (v[2] - a[2]) * k; v[1] = a[1]; }
    const vb = of(m.v), Vl = layers(m.v), victim = game.bodyOf(m.v), yaw = Math.atan2(v[0] - a[0], v[2] - a[2]), P = U.punch, side = /B$/.test(move) ? -1 : 1, W = U.weight[tierOfWeapon(w) - 1];
    if (victim) victim.hitFrom = { xz: [a[0], a[2]], at: now };
    if (m.a === me) game.combatText.onHit({ a: m.a, v: m.v, w, r: 1, n: m.n });
    if (m.a === me && m.r !== 'guard') game.hud.hitmarker(false, false);
    const still = U.freeze[m.r] * W;
    for (const L of [...Al, ...Vl]) L.freeze(still);
    if (m.r === 'hit' || m.r === 'break') {
      const [l, u, f] = ALONG[move] || ALONG.cutA, c = Math.cos(yaw), s = Math.sin(yaw), at = [v[0] - s * 0.22, v[1] + 0.12, v[2] - c * 0.22];
      if (!inFirst(m.v)) game.effects.vfx.cut(at, [l * c + f * s, u, f * c - l * s], heavy, U.colors.cut);
      if (m.a === me) punch(-P.hit, 0, 0);
      if (m.v === me) punch(P.hurt * 0.5 * W, side * P.hurt * 0.6 * W, side * P.hurt * W); else Vl.forEach((L) => L.hit(U.knock.hurt));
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
    Vl.forEach((L) => L.hit((fresh ? U.knock.guarded : U.knock.held) * W));
    if (m.v === me) punch(P.guarded * W, 0, side * P.guarded * W);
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
    const R = lookOf(id, b, side), T = U.trail, did = b.swing?.kind || L.move?.kind || 'light', kind = asSwing(did) || 'light', up = b.guardAt !== null, cutting = shown && L.cutting && !!blade && !!asSwing(did), coated = b.coatUntil > now;
    if (cutting && !R.was) {
      R.trail.life = T.life[kind]; R.trail.from = blade.userData.holds?.kind === 'maul' ? T.head : null; R.trail.color(U.colors[kind], T.hdr[side]);
      sfx.shot(weaponOf(id) || 'blade', game.posOf(id));
      if (side === 'view' || inFirst(id) || id === mine()) { const [x, y, z] = U.punch.swing, s = /B$/.test(L.move?.id) ? -1 : 1; punch(x, y * s, z * s); }
    }
    R.was = cutting;
    if (!shown) R.trail.count = 0;
    R.trail.update(L.stop > 0 ? 0 : dt, blade, cutting);
    const wind = b.swing && now < b.swing.until ? Math.min(1, (now - b.swing.at) / (b.swing.until - b.swing.at) / U.edge.rise) : 0;
    R.edge.update(shown ? blade : null, Math.max(wind * wind * U.edge[kind], coated ? U.edge.coat : 0) * (side === 'view' ? 0.5 : 1), coated ? b.coat : U.colors[kind]);
    R.ward.update(dt, up, up ? Math.max(0, 1 - (now - b.guardAt) / (unitOf(id).guard.fresh * 1000)) : R.ward.u.left.value, shown);
    return R;
  }

  /** A gun is in hand: the arms belong to it again, and the lights go out. */
  function rest(id, b, C) {
    if (id === mine() && game.soldier.viewModel.fight) game.soldier.viewModel.setFight(null);
    if (C?.fight) C.setFight(null);
    b.swing = null; b.guardAt = null;
    for (const R of Object.values(b.look)) { R.was = false; R.trail.count = 0; R.trail.update(0, null, false); R.edge.update(null, 0, U.colors.light); R.ward.update(1, false, 0, false); }
  }

  function draw(id, b, now, dt) {
    const s = stance(id), first = inFirst(id), rec = game.bodyOf(id), C = rec?.character, look = weaponOf(id) ? unitOf(id).look : null;
    if (!look) { rest(id, b, C); return; }
    if (id === mine()) {
      const vm = game.soldier.viewModel, L = vm.fight?.name === look ? vm.fight : vm.setFight(look, game.freeView ? U.lamp : null);
      if (L.state === 'guard' || (L.state === 'ready' && b.guardAt !== null)) L.guard(b.guardAt !== null);
      light(id, b, 'view', L, vm.current, first && !!s, now, dt);
    }
    const L = C && (C.fight?.name === look ? C.fight : C.setFight(look));
    if (L) {
      if (L.state === 'guard' || (L.state === 'ready' && b.guardAt !== null)) L.guard(b.guardAt !== null);
      const R = light(id, b, 'body', L, rec.gun, !first && !!s && C.group.visible && !C.dead, now, dt), W = U.ward.body;
      if (s) { const k = game.race.height / 1.8; R.ward.mesh.position.set(s.x + Math.sin(s.face) * W.z * k, s.y + W.y * k, s.z + Math.cos(s.face) * W.z * k); R.ward.mesh.rotation.y = s.face; }
    }
  }

  /** Tab mode: the left button held still swings my unit's weapon again and again until it is let go (aim mode: systems/aim.js). */
  let pressed = 0, frames = 0, attacking = false;
  function tabAttack(now) {
    const c = game.controls, s = game.soldier;
    if (game.inputMode || !c?.left || !inFight() || !tierOfWeapon(s.arsenal?.cur)) { pressed = 0; attacking = false; return; }
    if (!attacking) {
      if (c.orbiting || c.right) { pressed = 0; return; }
      if (!pressed) { pressed = now; frames = 0; }
      if (now - pressed < U.holdAfter || ++frames < 4) return;     // frames: a slow picture must not turn a drag into an attack
      attacking = true;
      if (c.down) c.down.moved = 1e9;                // letting go is no click on a target
    }
    if (!held) ctl.swing();
  }

  function clear() { for (const b of bodies.values()) { b.guardAt = null; b.swing = null; b.staggerUntil = 0; b.coatUntil = b.dosed = 0; } for (const id of bodies.keys()) layers(id).forEach((L) => L.clear()); held = false; }

  // the guard key (the only guard in tab mode, where the right button turns the camera)
  const typing = (e) => game.chatting || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '');
  const onKeyDown = (e) => { if (on && !game.disposed && !typing(e) && !e.repeat && inFight() && matches(game.controls.bindings, 'guard', e)) { keyHeld = true; ctl.hold(true); } };
  const onKeyUp = (e) => { if (keyHeld && matches(game.controls.bindings, 'guard', e)) { keyHeld = false; ctl.hold(false); } };
  const drop = () => { if (keyHeld) { keyHeld = false; ctl.hold(false); } };
  window.addEventListener('keydown', onKeyDown); window.addEventListener('keyup', onKeyUp); window.addEventListener('blur', drop);

  return {
    id: 'guard',

    onWelcome(data) {
      on = !!data?.on;
      if (!on) return;
      game.guardCtl = ctl;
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
      if (!inFight()) held = keyHeld = false;
      if (held && me.guardAt === null && now - askedGuard > U.resend) { askedGuard = now; game.net.send({ t: 'guard', on: 1 }); }
      tabAttack(now);
      document.body.classList.toggle('staggered', now < me.staggerUntil);
      of(mine());
      for (const [n, body] of game.bodies) if (body.alive) of(`p${n}`);      // everyone stands ready, not only who has fought
      for (const [id, b] of bodies) draw(id, b, now, dt);
      settle(dt);
    },

    dispose() {
      clearTimeout(cueT);
      window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', drop);
      cue.remove();
      document.body.classList.remove('staggered');
      for (const b of bodies.values()) for (const R of Object.values(b.look)) { R.trail.dispose(); R.edge.dispose(); R.ward.dispose(); }
      delete game.guardCtl;
    },
  };
}
