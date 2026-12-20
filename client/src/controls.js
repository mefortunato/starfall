// The soldier's input (DESIGN §16.1): mouse (hold right = mouse-look and steer, hold left = orbit, both = run
// forward, click = target, wheel = zoom), movement keys, targeting keys, and the action-bar and window keys, all
// through the remappable bindings in keybinds.js. Intents only: the match decides.

import * as THREE from 'three';
import { CONTROLS as C } from './controls-data.js';
import { toggleForCommand } from './combat-toggles.js';
import { newFaceAssist, stepFaceAssist, yawToward, wrap } from './face-assist.js';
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

/** Combat face assist on/off (default on), saved in the browser. */
const FACE_ASSIST_KEY = 'starfall.faceAssist';
export function loadFaceAssist() {
  try { return globalThis.localStorage?.getItem(FACE_ASSIST_KEY) !== 'off'; } catch { return true; }
}
export function saveFaceAssist(on) {
  try { globalThis.localStorage?.setItem(FACE_ASSIST_KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
}

export class Controls {
  constructor(game) {
    this.g = game;
    this.bindings = loadBindings(game.myName);
    this.keys = new Set();
    this.right = false;
    this.left = false;
    this.down = null;          // { x, y, moved } of the left press
    this.orbiting = false;
    this.locked = false;
    this.cursor = { x: innerWidth / 2, y: innerHeight / 2 };
    this.last = { x: 0, y: 0 };
    this.sprint = false;       // the sprint key (Shift) is held or toggled on (N.7); the stamina meter decides if it works
    this.sprintMode = loadSprintMode();
    this.autorun = false;
    this.faceAssist = loadFaceAssist();
    this.assist = newFaceAssist();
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
    on(canvas, 'mousedown', (e) => this.onMouseDown(e));
    on(window, 'mouseup', (e) => this.onMouseUp(e));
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

  /** Let go of everything (chat opened, died, window lost focus): buttons, held keys, the locked cursor. */
  releaseAll() {
    this.keys.clear();
    if (this.sprintMode === 'hold') this.sprint = false; // a held sprint key is lost with the focus
    this.right = this.left = this.orbiting = false;
    this.down = null;
    this.rig && (this.rig.orbiting = false);
    this.g.mouse.left = this.g.mouse.right = false;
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

  onMouseDown(e) {
    if (!this.active || e.target !== this.g.canvas) return;
    this.cursor = { x: e.clientX, y: e.clientY };
    this.last = { x: e.clientX, y: e.clientY };
    if (e.button === 2) {
      this.right = true;
      this.g.mouse.right = true;
      if (this.down) this.down.moved = 1e9; // both buttons: never a click
      this.orbiting = false;
      this.rig.orbiting = false;
      this.rig.beginSteer();
      this.lock();
    } else if (e.button === 0) {
      this.left = true;
      this.g.mouse.left = true;
      this.down = { x: e.clientX, y: e.clientY, moved: this.right ? 1e9 : 0 };
    }
    e.preventDefault();
  }

  onMouseMove(e) {
    const g = this.g;
    if (g.mode === 'commander' && e.target === g.canvas) g.commanderCtl.onMouseMove(e);
    if (g.mode === 'commander' && e.target !== g.canvas) g.commanderCtl.mouseIn = false;
    this.cursor = { x: e.clientX, y: e.clientY };
    const dx = this.locked ? e.movementX : e.clientX - this.last.x, dy = this.locked ? e.movementY : e.clientY - this.last.y;
    this.last = { x: e.clientX, y: e.clientY };
    if (!this.active || (!this.right && !this.left)) return;
    if (this.right) { this.rig.steer(dx, dy); return; }
    this.down.moved += Math.abs(dx) + Math.abs(dy);
    if (!this.orbiting && this.down.moved > C.clickSlop) { this.orbiting = true; this.rig.orbiting = true; this.lock(); }
    if (this.orbiting) this.rig.orbitBy(dx, dy);
  }

  onMouseUp(e) {
    if (e.button === 2 && this.right) {
      this.right = false;
      this.g.mouse.right = false;
      if (!this.orbiting) this.unlock();
    }
    if (e.button === 0 && this.left) {
      const d = this.down;
      this.left = false;
      this.g.mouse.left = false;
      this.down = null;
      const wasOrbit = this.orbiting;
      this.orbiting = false;
      this.rig.orbiting = false;
      if (wasOrbit && !this.right) this.unlock();
      else if (!wasOrbit && d && !this.right && this.active && d.moved <= C.clickSlop) {
        const ndcX = (d.x / innerWidth) * 2 - 1, ndcY = -(d.y / innerHeight) * 2 + 1;
        this.g.targeting.pick(ndcX, ndcY);
      }
    }
  }

  /** The point on the ground (or a wall) under the cursor, or screen centre while it is hidden: for ground-targeted actions. */
  groundPoint() {
    const g = this.g, cam = g.camera, hidden = this.right || this.orbiting || !!g.inputMode?.cursorHidden;
    const x = hidden ? 0 : (this.cursor.x / innerWidth) * 2 - 1, y = hidden ? 0 : -(this.cursor.y / innerHeight) * 2 + 1;
    cam.updateMatrixWorld();
    const o = cam.position.toArray();
    const v = new THREE.Vector3(x, y, 0.5).unproject(cam).sub(cam.position).normalize().toArray();
    const hit = g.trace(o, v, 160, true, true);
    return [hit.end[0], hit.end[2]];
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
    const held = this.bindings[cmd] && /^(forward|back|turn|strafe|jump)/.test(cmd);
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
      case 'forward': case 'back': case 'strafeLeft': case 'strafeRight': case 'turnLeft': case 'turnRight': return false;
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
      case 'clearTarget': return t.clear() || e?.code !== 'Escape'; // Esc with no aim is left for the game menu (systems/game-menu.js)
      case 'attack': case 'chain': toggleForCommand(cmd).flip(g); return true; // the permanent combat buttons (combat-toggles.js)
      case 'autorun': this.autorun = !this.autorun; return true;
      case 'resetCamera': this.rig.reset(); return true;
      default:
        if (cmd.startsWith('squad')) { t.squad(+cmd.slice(5)); return true; }
        return false;
    }
  }

  // ---------------------------------------------------------------- movement (called by the Soldier every frame)

  /**
   * Turn in place (A/D without the right button) and work out the move: { wx, wz, sprint, jump, moving }. wish is scaled for
   * backpedalling and strafing. `sprint` is only the wish to sprint (the key, unless gear forbids it): the stamina meter
   * (client/src/systems/stamina.js, the same shared step the match runs) decides whether the body really sprints.
   */
  setSprintMode(mode) { this.sprintMode = mode === 'toggle' ? 'toggle' : 'hold'; this.sprint = false; this.sprintArmed = false; saveSprintMode(this.sprintMode); }

  setFaceAssist(on) { this.faceAssist = !!on; saveFaceAssist(this.faceAssist); }

  /** Combat face assist (face-assist.js): ease the facing toward the fighting target; never while the right button looks around. */
  assistFace(dt, turnKey, moving = false) {
    const g = this.g, s = g.soldier;
    const at = g.engaged ? g.posOf(g.engaged) : null;
    const yaw = stepFaceAssist(this.assist, dt, {
      enabled: this.faceAssist, soldier: g.mode === 'soldier', rightHeld: this.right, turnKey, moving, orbiting: this.orbiting,
      hasTarget: !!at,
      los: () => { const t = g.targeting, info = t.describe(g.engaged); return !!info && info.hostile && t.measure(info, at).los; },
      error: () => wrap(yawToward(s.pos.x, s.pos.z, at[0], at[2]) - s.yaw),
    });
    if (yaw) s.yaw = wrap(s.yaw + yaw);
  }

  movement(dt, noSprint = false) {
    const s = this.g.soldier;
    if (!this.active) { if (this.right || this.left) this.releaseAll(); return { wx: 0, wz: 0, sprint: false, jump: false, moving: false }; }
    const D = (c) => (this.down_(c) ? 1 : 0);
    let fwd = D('forward') - D('back');
    let strafe = D('strafeRight') - D('strafeLeft');
    const turnKeys = D('turnRight') - D('turnLeft');
    if (this.right || this.g.inputMode?.turnIsStrafe) strafe += turnKeys; else s.yaw -= turnKeys * C.turnRate * dt; // aim mode: A and D strafe
    if (fwd !== 0 || strafe !== 0) this.autorun = false;
    this.assistFace(dt, turnKeys !== 0, fwd !== 0 || strafe !== 0 || this.autorun || (this.left && this.right));
    if (this.autorun || (this.left && this.right)) fwd = Math.max(fwd, 1);
    const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw), rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw);
    const f = fwd >= 0 ? fwd : fwd * C.backScale, st = strafe * C.strafeScale;
    let wx = fx * f + rx * st, wz = fz * f + rz * st;
    const len = Math.hypot(wx, wz);
    if (len > 1) { wx /= len; wz /= len; }
    if (this.sprintMode === 'toggle') { // a toggled sprint ends when you stop moving (not before you start)
      if (len > 0) this.sprintMoved = true; else if (this.sprintMoved) { this.sprint = false; this.sprintMoved = false; }
    }
    return { wx, wz, sprint: this.sprint && !noSprint, jump: this.down_('jump'), moving: len > 0 || turnKeys !== 0 };
  }
}
