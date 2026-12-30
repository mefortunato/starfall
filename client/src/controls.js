// The soldier's input (DESIGN §16.1): movement keys, targeting keys, and the action-bar and window keys, all through the
// remappable bindings in keybinds.js, and the pointer lock. The mouse's looking and its buttons are systems/aim.js. Intents
// only: the match decides.

import * as THREE from 'three';
import { CONTROLS as C } from './controls-data.js';
import { newSwingAssist, stepSwingAssist, pickSwingTarget, yawToward, wrap } from './swing-assist.js';
import {
  loadBindings, saveBindings, defaultBindings, isDown, commandFor, matches, isModifierCode,
} from './keybinds.js';

const TYPING = /^(INPUT|TEXTAREA|SELECT)$/;

/**
 * How the sprint key (Shift) behaves: 'hold' (sprint only while it is held, the default) or 'toggle' (each press switches the
 * sprint on or off; it also drops when you stop or run out of stamina). Saved in the browser. N.7: Shift used to walk; the old
 * `starfall.walkMode` setting is read as the fallback so a saved Toggle choice carries over.
 */
const SPRINT_MODE_KEY = 'starfall.sprintMode', LEGACY_MODE_KEY = 'starfall.walkMode';
export function loadSprintMode() {
  try {
    const ls = globalThis.localStorage;
    return (ls?.getItem(SPRINT_MODE_KEY) ?? ls?.getItem(LEGACY_MODE_KEY)) === 'toggle' ? 'toggle' : 'hold';
  } catch { return 'hold'; }
}
export function saveSprintMode(mode) {
  try { globalThis.localStorage?.setItem(SPRINT_MODE_KEY, mode === 'toggle' ? 'toggle' : 'hold'); } catch { /* private mode */ }
}

/** Swing assist on/off (default on), saved in the browser. */
const SWING_ASSIST_KEY = 'starfall.swingAssist';
export function loadSwingAssist() {
  try { return globalThis.localStorage?.getItem(SWING_ASSIST_KEY) !== 'off'; } catch { return true; }
}
export function saveSwingAssist(on) {
  try { globalThis.localStorage?.setItem(SWING_ASSIST_KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
}

export class Controls {
  constructor(game) {
    this.g = game;
    this.bindings = loadBindings(game.myName);
    this.keys = new Set();
    this.locked = false;
    this.sprint = false;       // the sprint key (Shift) is held or toggled on (N.7); the stamina meter decides if it works
    this.sprintMode = loadSprintMode();
    this.autorun = false;
    this.swingAssist = loadSwingAssist();
    this.assist = newSwingAssist();
    this.padActive = false;    // a controller is in use (gamepad.js): aiming needs no pointer lock
    this.pad = { fwd: 0, strafe: 0, jump: false, sprint: false }; // its analog move (-1..1), jump and sprint toggle
    this.sprintArmed = false;
    this.sprintMoved = false;  // toggle mode: the soldier has moved since the sprint was switched on
    // Pointer lock hides the cursor and gives raw mouse deltas; `localStorage starfall.nolock = true` turns it off (the cursor
    // is only hidden and its movement is read from its position), for remote desktops and automated tests.
    this.noLock = (() => { try { return JSON.parse(localStorage.getItem('starfall.nolock')) === true; } catch { return false; } })();
    this.unbind = [];
    this.bind();
  }

  get soldier() { return this.g.soldier; }
  get rig() { return this.g.soldier.rig; }
  get active() { return this.g.mode === 'soldier' && this.g.soldier.alive && !this.g.chatting; }

  saveBindings() { saveBindings(this.g.myName, this.bindings); }
  resetBindings() { this.bindings = defaultBindings(); this.saveBindings(); }
  down_(cmd) { return isDown(this.bindings, cmd, this.keys); }

  // ---------------------------------------------------------------- listeners

  bind() {
    const g = this.g, canvas = g.canvas;
    const on = (t, type, fn, opts) => { t.addEventListener(type, fn, opts); this.unbind.push(() => t.removeEventListener(type, fn, opts)); };
    on(window, 'keydown', (e) => this.onKeyDown(e));
    on(window, 'keyup', (e) => this.onKeyUp(e));
    on(document, 'mousemove', (e) => this.onMouseMove(e));
    on(canvas, 'wheel', (e) => { if (this.active) { this.rig.zoom(e.deltaY); e.preventDefault(); } }, { passive: false });
    on(canvas, 'contextmenu', (e) => e.preventDefault());
    on(document, 'pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; });
    on(window, 'blur', () => this.releaseAll());
  }

  dispose() {
    for (const u of this.unbind) u();
    this.releaseAll();
  }

  /** Let go of everything (chat opened, died, window lost focus): held keys, the locked cursor. */
  releaseAll() {
    this.keys.clear();
    Object.assign(this.pad, { fwd: 0, strafe: 0, jump: false, sprint: false });
    if (this.sprintMode === 'hold') this.sprint = false; // a held sprint key is lost with the focus
    this.unlock();
  }

  lock() {
    if (!this.noLock) { try { this.g.canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* needs a user gesture */ } }
    this.g.canvas.style.cursor = 'none';
  }

  unlock() {
    if (document.pointerLockElement) document.exitPointerLock?.();
    this.g.canvas.style.cursor = '';
  }

  // ---------------------------------------------------------------- mouse

  onMouseMove(e) {
    const g = this.g;
    if (g.mode === 'commander' && e.target === g.canvas) g.commanderCtl.onMouseMove(e);
    if (g.mode === 'commander' && e.target !== g.canvas) g.commanderCtl.mouseIn = false;
  }

  /** The point on the ground (or a wall) under the crosshair: for ground-targeted actions. */
  groundPoint() {
    const at = this.rig.lookPoint(false);
    return [at[0], at[2]];
  }

  // ---------------------------------------------------------------- keyboard

  onKeyDown(e) {
    const g = this.g;
    if (g.disposed || g.chatting || TYPING.test(e.target?.tagName || '') || e.target?.isContentEditable) return;
    if (e.defaultPrevented) return;
    this.keys.add(e.code);
    if (g.mode === 'commander' || g.mode === 'over') return;
    if (e.repeat) {
      if (e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'Tab') e.preventDefault();
      return;
    }
    if (g.commsUi?.menuKey(e)) { e.preventDefault(); return; } // the command menu is open: digits pick, Esc closes
    if (this.sprintArmed && !matches(this.bindings, 'sprint', e)) this.sprintArmed = false;
    const cmd = commandFor(this.bindings, e);
    if (cmd === 'sprint') { if (this.sprintMode === 'hold') this.sprint = true; else this.sprintArmed = true; }
    if (e.code === 'Space' && !g.soldier.alive) return; // the deploy key
    if (!cmd) return;
    const held = this.bindings[cmd] && /^(forward|back|strafe|jump)/.test(cmd);
    if (this.run(cmd, e) || held) e.preventDefault();
  }

  onKeyUp(e) {
    this.keys.delete(e.code);
    if (this.sprintMode === 'hold') { if (matches(this.bindings, 'sprint', e)) this.sprint = false; }
    else if (this.sprintArmed && matches(this.bindings, 'sprint', e)) { this.sprintArmed = false; if (this.active) { this.sprint = !this.sprint; this.sprintMoved = false; } }
    if (matches(this.bindings, 'commandMenu', e)) this.g.commsUi?.release();
    if (isModifierCode(e.code)) { /* modifiers released: nothing to do */ }
  }

  /** Run a one-shot command. Returns true when the key was ours (so the browser should not act on it). */
  run(cmd, e) {
    const g = this.g, t = g.targeting, soldier = g.soldier.alive && g.mode === 'soldier';
    if (cmd.startsWith('slot.')) { if (soldier) g.actionBar.useSlot(cmd.slice(5)); return soldier; }
    switch (cmd) {
      case 'actionBook': g.actionBar.book.toggle(); return true;
      case 'perksPanel': g.pperksPanel.toggle(); return true;
      case 'combatLog': g.combatText.toggleLog(); return true;
      case 'keybinds': g.keybindScreen.toggle(); return true;
      case 'locker': return !!g.lockerUi?.toggleKey();
      case 'minimapTurn': g.hud.mapToggleOrient(); return true;
      case 'minimapZoom': g.hud.mapNextZoom(); return true;
      case 'commandMenu': g.commsUi?.open(); return true; // held: released in onKeyUp
      case 'forward': case 'back': case 'strafeLeft': case 'strafeRight': return false;
      default: break;
    }
    if (!soldier) return false;
    switch (cmd) {
      case 'targetNext': t.cycle(1, 'enemy'); return true;
      case 'targetPrev': t.cycle(-1, 'enemy'); return true;
      case 'friendNext': t.cycle(1, 'friendly'); return true;
      case 'friendPrev': t.cycle(-1, 'friendly'); return true;
      case 'targetSelf': t.self(); return true;
      case 'healNext': g.teamWindow?.aimNextLowest(); return true;
      case 'markFocus': g.focusMarks?.markCurrent(); return true;
      case 'markSquad': g.focusMarks?.markCurrent(true); return true;
      case 'clearTarget': return t.clear() || e?.code !== 'Escape'; // Esc with no aim is left for the game menu (systems/game-menu.js)
      case 'autorun': this.autorun = !this.autorun; return true;
      case 'resetCamera': this.rig.reset(); return true;
      default:
        if (cmd.startsWith('squad')) { t.squad(+cmd.slice(5)); return true; }
        return false;
    }
  }

  // ---------------------------------------------------------------- movement (called by the Soldier every frame)

  /**
   * Work out the move: { wx, wz, sprint, jump, moving }. wish is scaled for
   * backpedalling and strafing. `sprint` is only the wish to sprint (the key, unless gear forbids it): the stamina meter
   * (client/src/systems/stamina.js, the same shared step the match runs) decides whether the body really sprints.
   */
  setSprintMode(mode) { this.sprintMode = mode === 'toggle' ? 'toggle' : 'hold'; this.sprint = false; this.sprintArmed = false; saveSprintMode(this.sprintMode); }

  setSwingAssist(on) { this.swingAssist = !!on; saveSwingAssist(this.swingAssist); }

  /** Swing assist (swing-assist.js): lean the view toward the enemy my swing was started at while it winds up. */
  assistSwing(dt) {
    const g = this.g, s = g.soldier, w = g.guardCtl?.windup() ?? null, turned = this.rig.turned;
    this.rig.turned = 0;
    s.yaw += stepSwingAssist(this.assist, dt, {
      enabled: this.swingAssist, swing: w?.at ?? null, turned,
      pick: () => {
        const eye = s.eye(new THREE.Vector3()).toArray();
        return pickSwingTarget({ ...s.pos, yaw: s.yaw }, g.targeting.entities('enemy'), w.reach, (e) => {
          const to = [e.x - eye[0], e.y + (e.h ?? 1.8) * 0.6 - eye[1], e.z - eye[2]], d = Math.hypot(...to) || 1;
          return g.trace(eye, to.map((v) => v / d), d, true, true).t >= d - e.radius - 0.5;
        });
      },
      error: (id) => { const at = g.posOf(id); return at && wrap(yawToward(s.pos.x, s.pos.z, at[0], at[2]) - s.yaw); },
    });
  }

  movement(dt, noSprint = false) {
    const s = this.g.soldier;
    if (!this.active) return { wx: 0, wz: 0, sprint: false, jump: false, moving: false };
    const D = (c) => (this.down_(c) ? 1 : 0);
    const clamp1 = (v) => Math.max(-1, Math.min(1, v));
    let fwd = clamp1(D('forward') - D('back') + this.pad.fwd);
    const strafe = clamp1(D('strafeRight') - D('strafeLeft') + this.pad.strafe);
    if (fwd !== 0 || strafe !== 0) this.autorun = false;
    this.assistSwing(dt);
    if (this.autorun) fwd = Math.max(fwd, 1);
    const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw), rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw);
    const f = fwd >= 0 ? fwd : fwd * C.backScale, st = strafe * C.strafeScale;
    let wx = fx * f + rx * st, wz = fz * f + rz * st;
    const len = Math.hypot(wx, wz);
    if (len > 1) { wx /= len; wz /= len; }
    if (this.sprintMode === 'toggle') { // a toggled sprint ends when you stop moving (not before you start)
      if (len > 0) this.sprintMoved = true; else if (this.sprintMoved) { this.sprint = false; this.sprintMoved = false; }
    }
    if (len === 0) this.pad.sprint = false; // the stick's sprint lasts until you stop
    return { wx, wz, sprint: (this.sprint || this.pad.sprint) && !noSprint, jump: this.down_('jump') || this.pad.jump, moving: len > 0 };
  }
}
