// The soldier's input (DESIGN §16.1): mouse (hold right = mouse-look and steer, hold left = orbit, both = run
// forward, click = target, wheel = zoom), movement keys, targeting keys, and the action-bar and window keys, all
// through the remappable bindings in keybinds.js. Intents only: the match decides.

import * as THREE from 'three';
import { CONTROLS as C } from './controls-data.js';
import {
  loadBindings, saveBindings, defaultBindings, isDown, commandFor, matches, isModifierCode,
} from './keybinds.js';

const TYPING = /^(INPUT|TEXTAREA|SELECT)$/;

/** How the walk key (Shift) behaves: 'hold' (walk only while it is held, the default) or 'toggle'. Saved in the browser. */
const WALK_MODE_KEY = 'starfall.walkMode';
export function loadWalkMode() {
  try { return globalThis.localStorage?.getItem(WALK_MODE_KEY) === 'toggle' ? 'toggle' : 'hold'; } catch { return 'hold'; }
}
export function saveWalkMode(mode) {
  try { globalThis.localStorage?.setItem(WALK_MODE_KEY, mode === 'toggle' ? 'toggle' : 'hold'); } catch { /* private mode */ }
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
    this.walk = false;         // Shift walks (run is the default); held or toggled by `walkMode`
    this.walkMode = loadWalkMode();
    this.autorun = false;
    this.walkArmed = false;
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
    if (this.walkMode === 'hold') this.walk = false; // a held walk key is lost with the focus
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
    const g = this.g, cam = g.camera, hidden = this.right || this.orbiting;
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
    if (this.walkArmed && !matches(this.bindings, 'walk', e)) this.walkArmed = false;
    const cmd = commandFor(this.bindings, e);
    if (cmd === 'walk') { if (this.walkMode === 'hold') this.walk = true; else this.walkArmed = true; }
    if (e.code === 'Space' && !g.soldier.alive) return; // the deploy key
    if (!cmd) return;
    const held = this.bindings[cmd] && /^(forward|back|turn|strafe|jump)/.test(cmd);
    if (this.run(cmd, e) || held) e.preventDefault();
  }

  onKeyUp(e) {
    this.keys.delete(e.code);
    if (this.walkMode === 'hold') { if (matches(this.bindings, 'walk', e)) this.walk = false; }
    else if (this.walkArmed && matches(this.bindings, 'walk', e)) { this.walkArmed = false; if (this.active) this.walk = !this.walk; }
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
      case 'clearTarget': t.clear(); return true;
      case 'attack': t.toggleAttack(); return true;
      case 'autorun': this.autorun = !this.autorun; return true;
      case 'resetCamera': this.rig.reset(); return true;
      default:
        if (cmd.startsWith('squad')) { t.squad(+cmd.slice(5)); return true; }
        return false;
    }
  }

  // ---------------------------------------------------------------- movement (called by the Soldier every frame)

  /**
   * Turn in place (A/D without the right button) and work out the move: { wx, wz, run, jump, moving }. wish is
   * scaled for walking, backpedalling and strafing; the caller passes `run` to the physics as "sprint".
   */
  setWalkMode(mode) { this.walkMode = mode === 'toggle' ? 'toggle' : 'hold'; this.walk = false; this.walkArmed = false; saveWalkMode(this.walkMode); }

  movement(dt, noSprint = false) {
    const s = this.g.soldier;
    if (!this.active) { if (this.right || this.left) this.releaseAll(); return { wx: 0, wz: 0, run: true, jump: false, moving: false }; }
    const D = (c) => (this.down_(c) ? 1 : 0);
    let fwd = D('forward') - D('back');
    let strafe = D('strafeRight') - D('strafeLeft');
    const turnKeys = D('turnRight') - D('turnLeft');
    if (this.right) strafe += turnKeys; else s.yaw -= turnKeys * C.turnRate * dt;
    if (fwd !== 0 || strafe !== 0) this.autorun = false;
    if (this.autorun || (this.left && this.right)) fwd = Math.max(fwd, 1);
    const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw), rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw);
    const f = fwd >= 0 ? fwd : fwd * C.backScale, st = strafe * C.strafeScale;
    let wx = fx * f + rx * st, wz = fz * f + rz * st;
    const len = Math.hypot(wx, wz);
    if (len > 1) { wx /= len; wz /= len; }
    const run = !noSprint; // physics: sprint speed is "run", plain speed is half of it (no-sprint gear caps running there)
    const gait = this.walk ? (run ? C.walkScale : C.walkScale * 2) : 1;
    wx *= gait; wz *= gait;
    return { wx, wz, run, jump: this.down_('jump'), moving: len > 0 || turnKeys !== 0 };
  }
}
