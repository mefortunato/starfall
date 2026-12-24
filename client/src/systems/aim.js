// Client half of aiming (shared/game/systems/aim.js; DESIGN §17.17): how a soldier looks and fires. The server decides
// everything; this only sends intents and draws predictions.
//
//  - The camera is held in first person (camera-rig.js force1p), the pointer is locked and the mouse always looks. The left
//    button swings the unit's weapon or fires the gun in hand (hold to go on) as `shot { o, d, ts }`: o = the camera eye,
//    d = the camera forward, ts = the match time of the world being drawn (game.renderMatchTime). The muzzle flash and tracer
//    are drawn at once; the ammo is spent here too (game.inputMode.ownsAmmo stops the later `hit` event from spending it twice);
//    the server's `hit` events make the markers. The right button guards (systems/guard.js).
//  - Esc or a lost pointer lock pauses firing (click to resume). A window that needs the mouse (AIM_UI.panels), the chat and
//    death give the cursor back; it is taken again when they are over.
//
// game.inputMode (null for a commander) is the hook the rest of the client reads; see game.js.

import './aim.css';
import * as THREE from 'three';
import { WEAPONS } from '../../../shared/game/data.js';
import { WEAPON_COMBAT } from '../../../shared/game/combat-data.js';
import { canFire } from '../../../shared/game/arsenal.js';
import { tierOfWeapon } from '../../../shared/game/units-data.js';
import { isMelee } from '../../../shared/game/melee-data.js';
import { AIM_UI } from '../aim-ui-data.js';
import { aimHelp, shouldFire, crosshairState, HitMerger, markerKind, wireDir, nextShotAt, swingEnd } from '../aim-ui-logic.js';
import { comboLabel } from '../keybinds.js';
import { sfx } from '../sfx.js';

const PANELS = AIM_UI.panels.map((s) => `${s}:not([hidden])`).join(', ');
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export default function aim(game) {
  let rangeMult = 1;           // welcome.sys.aim.rangeMult: the server's reach of a ray is the weapon's range x this
  let held = false, edge = 0;  // left button down; a click not yet answered (performance.now() ms it expires, 0 = none)
  let nextAt = 0;              // s (soldier clock): the earliest the next shot goes out
  let applied = false;         // the forced camera and input hook are in place
  let panel = false;           // a window that needs the cursor is open
  let wanted = false;          // the pointer should be locked (last frame)
  let lookX = 0, lookY = 0;
  const merger = new HitMerger();
  const hitAt = new Map();     // victim id → ms of my last hit on it
  const killedAt = new Map();  // victim id → ms I killed it
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
  const unbind = [];

  // ---------------------------------------------------------------- DOM: the crosshair

  const cross = h('div');
  cross.id = 'aim-cross';
  cross.hidden = true;
  const marker = h('b', 'ac-mark');
  const hint = h('span', 'ac-hint', AIM_UI.text.clickToLock);
  cross.append(h('i', 'ac-dot'), h('i', 'ac-t ac-n'), h('i', 'ac-t ac-s'), h('i', 'ac-t ac-e'), h('i', 'ac-t ac-w'), marker, hint);
  (document.getElementById('crosshair') || document.getElementById('hud'))?.append(cross);

  // ---------------------------------------------------------------- state

  const lookOk = () => !panel && !!game.controls && (game.controls.locked || game.controls.noLock);
  const inSoldier = () => game.mode === 'soldier' && game.soldier.alive && !game.chatting;
  const aimOn = () => game.role === 'soldier';

  // ---------------------------------------------------------------- the generic hook other code reads

  const mode = {
    ownsAmmo: (w) => w !== 'mender',   // fps.js attackMade: the shot already spent the round here (a Mender spends on the heal)
    get nextAt() { return nextAt; },
    lookOk,
    /** A `hit` event of mine: hitscan hits make merged markers here; melee, projectiles and heals keep the usual path. */
    ownHit(msg) {
      if (msg.heal || WEAPONS[msg.w]?.projectile || typeof msg.v !== 'string') return false;
      const now = performance.now();
      merger.push(msg, now);
      hitAt.set(msg.v, now);
      return true;
    },
    onKill(msg) { killed(`p${msg.id}`); },
    /** A creature (alien, camp mob, boss) died by my hand (`aliendel { by }`): the same marker as for a soldier. */
    onCreatureKill(msg) { killed(String(msg.id)); },
    /** The bottom hint line of a soldier. */
    helpText: () => game.helpText ?? aimHelp(game.controls.bindings, comboLabel),
    /** An action pressed now takes the crosshair target on the server: the ray goes along. */
    actionRay() {
      const d = forward();
      return { d: wireDir([d.x, d.y, d.z]), ts: round3(game.renderMatchTime()) };
    },
  };

  /** The victim died by my hand: the kill marker, if it was my hit that did it (a merged hit still waiting shows it later). */
  function killed(id) {
    const now = performance.now();
    killedAt.set(id, now);
    if (hitAt.has(id) && now - hitAt.get(id) < AIM_UI.killAttributeMs && !pendingGroup(id)) showMarker('kill');
  }

  const pendingGroup = (id) => [...merger.groups.values()].some((g) => g.v === id);
  const round3 = (x) => Math.round(x * 1000) / 1000;

  function forward() {
    game.camera.updateMatrixWorld();
    return game.camera.getWorldDirection(v2);
  }

  // ---------------------------------------------------------------- markers

  let markT = 0;
  function showMarker(kind) {
    marker.className = `ac-mark ${kind}`;
    marker.style.opacity = '1';
    clearTimeout(markT);
    markT = setTimeout(() => { marker.style.opacity = '0'; }, AIM_UI.marker[kind]);
  }

  function flushHits(now) {
    for (const g of merger.take(now)) {
      const killed = (killedAt.get(g.v) ?? -1e9) > now - 600;
      const kind = markerKind(g, killed);
      showMarker(kind);
      if (g.v[0] !== 's') sfx.hit(kind === 'kill');
      // The floating number: one for the whole shot (the combat text shows what the match resolved).
      game.combatText?.onHit({ a: g.a, v: g.v, w: g.w, r: g.head ? 2 : Math.max(1, g.r), n: Math.round(g.n), head: g.head ? 1 : undefined });
    }
    if (hitAt.size > 24) for (const [k, t] of hitAt) if (now - t > 2000) { hitAt.delete(k); killedAt.delete(k); }
  }

  // ---------------------------------------------------------------- firing

  function ready(now) {
    const a = game.soldier.arsenal;
    if (!a || now < nextAt) return false;
    if (a.cur === 'mender') return true;               // the match spends it only when something is mended
    return canFire(a, now);
  }

  function shoot(now) {
    const s = game.soldier, a = s.arsenal, w = a.cur, wc = WEAPON_COMBAT[w];
    if (!wc) return;
    game.camera.updateMatrixWorld();
    const eye = s.eye(v1), d = wireDir(forward().toArray());
    const o = [round3(eye.x), round3(eye.y), round3(eye.z)];
    game.net.send({ t: 'shot', o, d, ts: round3(game.renderMatchTime()) });
    nextAt = nextShotAt(now, wc.interval, a.stats?.fireRate ?? 1);
    if (w === 'mender') { game.hud?.attackBar?.onAttack?.(now, nextAt); return; } // nothing to show until the match mends someone
    s.attackMade(w, true);                             // ammo, reload and the view model's kick or swing
    // Ammo drift: the server sends no reply for a shot it drops (rate) and no ammo count, so the local magazine can run
    // below the server's. When it empties here, tell the server to reload too: both then refill at the same moment.
    if (a.reloading === w && !(a.ammo[w] > 0)) game.net.send({ t: 'reload' });
    if (isMelee(w)) {                                  // swing on every click, hit or whiff: view model (attackMade), my body as seen by others, swish
      game.drawSwing(`p${game.myId}`, o, swingEnd(o, d, (wc.range ?? AIM_UI.weaponRangeFallback) * rangeMult), w, 0);
    } else if (!WEAPONS[w].projectile) {
      const hit = game.trace(o, d, (wc.range ?? AIM_UI.weaponRangeFallback) * rangeMult);   // the tracer stops at the weapon's range: the cap is visible
      game.drawAttack(`p${game.myId}`, null, w, hit.hit ? 1 : 0, true, hit.end);
    }
  }

  function fireTick(now) {
    const s = game.soldier, a = s.arsenal;
    if (!a || !aimOn()) { edge = 0; return; }
    if (tierOfWeapon(a.cur) && game.guardCtl) {        // a unit's own weapon: committed swings (systems/guard.js): the match times them
      if (((held && !game.guardCtl.guarding) || edge > performance.now()) && inSoldier() && lookOk()) game.guardCtl.swing();
      return;
    }
    const t = performance.now();
    const edgeLive = edge > t;
    if (!edgeLive) edge = 0;
    const can = shouldFire({
      on: true, soldier: inSoldier(), lookOk: lookOk(), held, edge: edgeLive, ready: ready(now),
    });
    if (!can) {
      // Held on an empty magazine (nothing reloading): reload, like the shot that emptied it. The click resumes after the reload.
      if ((held || edgeLive) && lookOk() && inSoldier() && a.cur !== 'mender' && !(a.ammo[a.cur] > 0) && !a.reloading) s.reload();
      return;
    }
    edge = 0;
    shoot(now);
  }

  // ---------------------------------------------------------------- input

  const on_ = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); unbind.push(() => target.removeEventListener(type, fn, opts)); };
  const canvasHit = (e) => e.target === game.canvas;

  // Capture phase: a soldier's canvas buttons belong to this system.
  on_(window, 'mousedown', (e) => {
    if (!aimOn() || !canvasHit(e) || game.mode !== 'soldier') return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (panel) return;
    if (!lookOk()) { game.controls.lock(); return; }  // the first click only takes the pointer
    if (e.button === 2) game.guardCtl?.hold(true);
    if (e.button === 0) { held = true; edge = performance.now() + AIM_UI.pressBuffer * 1000; }
  }, true);
  on_(window, 'mouseup', (e) => { if (e.button === 0) held = false; if (e.button === 2) game.guardCtl?.hold(false); }, true);
  on_(window, 'wheel', (e) => { if (aimOn() && canvasHit(e) && !game.freeView) e.stopImmediatePropagation(); }, true);
  on_(document, 'mousemove', (e) => {
    const c = game.controls;
    let dx, dy;
    if (c?.locked) { dx = e.movementX; dy = e.movementY; } else { dx = e.clientX - lookX; dy = e.clientY - lookY; }
    lookX = e.clientX; lookY = e.clientY;
    if (!aimOn() || !inSoldier() || !lookOk()) return;
    game.soldier.rig.steer(dx, dy);
  });
  on_(document, 'pointerlockchange', () => { if (!lookOk()) { held = false; edge = 0; game.guardCtl?.hold(false); } });
  on_(window, 'blur', () => { held = false; edge = 0; });

  // ---------------------------------------------------------------- frame

  function applyMode(want) {
    const rig = game.soldier.rig;
    if (want && !applied) {
      applied = true;
      rig.force1p = !game.freeView;     // a duel may be fought in third person: the wheel zooms (systems/duel.js)
      game.inputMode = mode;
      document.body.classList.add('aim-on');
    } else if (!want && applied) {
      applied = false;
      rig.force1p = false;
      if (game.inputMode === mode) game.inputMode = null;
      document.body.classList.remove('aim-on');
      held = false; edge = 0;
      wanted = false;
      game.controls.unlock();
    }
  }

  /** The cursor: taken while I fight, given back for a window that needs it, the chat and death. Only a change asks for the
   *  lock: when the player let go of it with Esc, a click takes it again. */
  function framePointer() {
    panel = !!document.querySelector(PANELS);
    const want = inSoldier() && !panel;
    if (want === wanted) return;
    wanted = want;
    if (want) game.controls.lock();
    else { held = false; edge = 0; game.guardCtl?.hold(false); game.controls.unlock(); }
  }

  return {
    id: 'aim',

    onWelcome(data) {
      rangeMult = data?.rangeMult ?? 1;
    },

    frame() {
      const now = performance.now();
      applyMode(aimOn());
      if (applied) framePointer();
      flushHits(now);
      const show = aimOn() && game.mode === 'soldier';
      cross.hidden = !show;
      if (show) {
        const a = game.soldier.arsenal;
        const st = crosshairState({ on: true, lookOk: lookOk(), reloading: !!a?.reloading, ammo: a ? a.ammo[a.cur] : undefined });
        if (cross.dataset.state !== st) cross.dataset.state = st;
      }
      fireTick(game.soldier.now);
    },

    dispose() {
      applyMode(false);
      clearTimeout(markT);
      for (const u of unbind) u();
      cross.remove();
    },
  };
}
