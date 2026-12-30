// Controller support. One loop for the whole page (menus and matches) reads the first connected gamepad and turns it into
// what the game already understands: key-binding commands become key events, the pointer becomes mouse events, and only the
// analog things (moving, looking, the commander's camera, attack and guard) talk to the game directly. So a new screen or
// key works with a pad without code here. Intents only: the match decides, the same as for keyboard and mouse.
//
// Three contexts: 'soldier' (alive on foot, no window open), 'commander' (top-down view), 'ui' (everything else).

import './gamepad.css';
import { AIM_UI } from './aim-ui-data.js';
import { CONTROLS } from './controls-data.js';
import { PAD, EXTRA_PANELS } from './gamepad-data.js';
import {
  stick, curved, buttonsDown, soldierAction, keyOf, nextZoom, nextInDirection, loadPadPrefs,
} from './gamepad-logic.js';

const PANELS = [...AIM_UI.panels, ...EXTRA_PANELS].map((s) => `${s}:not([hidden])`).join(', ');
const CLICKABLE = 'button, a[href], input, select, textarea, summary, [role=button], [role=tab]';

export function mountGamepad(getGame) {
  const cursor = document.createElement('div');
  cursor.id = 'pad-cursor';
  cursor.hidden = true;
  document.body.append(cursor);

  let at = { x: innerWidth / 2, y: innerHeight / 2 };
  let active = false;           // the pad was used last (not the mouse or keyboard)
  let pointer = false;          // on foot: the pointer is out (Back)
  let prev = {}, last = performance.now(), context = 'ui', game = null, raf = 0;
  const held = new Map();       // button → what to undo when it is let go

  // ---------------------------------------------------------------- synthetic input

  const key = (type, init) => document.body.dispatchEvent(new KeyboardEvent(type, { ...init, key: init.key ?? init.code, bubbles: true, cancelable: true }));
  /** Press a key now, return the release. */
  const hold = (init) => { key('keydown', init); return () => key('keyup', init); };
  const tap = (code) => hold({ code, key: code })();
  const holdCommand = (cmd) => { const k = game && keyOf(game.controls.bindings, cmd); return k ? hold(k) : null; };

  const under = () => document.elementFromPoint(at.x, at.y);
  const mouse = (el, type, button = 0, extra = {}) => el?.dispatchEvent(new MouseEvent(type, {
    bubbles: true, cancelable: true, view: window, clientX: at.x, clientY: at.y, button, ...extra,
  }));

  /**
   * A mouse button under the pointer. On the battlefield it stays down until the pad's button is let go (drag to box-select).
   * On the HUD and menus the whole click happens at once: the HUD rebuilds some bars while a button would be held.
   */
  function press(button) {
    let el = under();
    if (!el) return null;
    if (el.tagName === 'CANVAS') {
      mouse(el, 'mousedown', button);
      return () => mouse(under(), 'mouseup', button);
    }
    el = el.closest(CLICKABLE) ?? el;
    mouse(el, 'mousedown', button);
    mouse(el, 'mouseup', button);
    if (button !== 0) { mouse(el, 'contextmenu', button); return null; } // clears a slot, drops an item
    if (el.tagName === 'SELECT') { stepSelect(el, 1); return null; }
    el.focus?.({ preventScroll: true });
    mouse(el, 'click');
    return null;
  }

  const changed = (el) => {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  /** A synthetic click cannot open a drop-down list: step through it (A, d-pad left and right). */
  function stepSelect(el, by) {
    el.selectedIndex = (el.selectedIndex + by + el.options.length) % el.options.length;
    changed(el);
  }

  /** The buttons on screen that can be pressed now, with their centres. */
  function targets() {
    const out = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (el === cursor || el.disabled || el.tagName === 'CANVAS') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      if (!el.matches(CLICKABLE)) { // a clickable card or cell: the outermost thing with a pointer cursor
        if (getComputedStyle(el).cursor !== 'pointer' || getComputedStyle(el.parentElement).cursor === 'pointer' || el.closest(CLICKABLE)) continue;
      }
      const x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y);
      if (top && (el === top || el.contains(top))) out.push({ x, y, el });
    }
    return out;
  }

  function jump(dir) {
    const el = under();
    if (dir === 'Left' || dir === 'Right') {
      if (el?.type === 'range') { if (dir === 'Right') el.stepUp(); else el.stepDown(); changed(el); return; }
      if (el?.tagName === 'SELECT') { stepSelect(el, dir === 'Right' ? 1 : -1); return; }
    }
    const list = targets(), i = nextInDirection(at, list, dir);
    if (i < 0) { scroll(el, dir === 'Down' ? 200 : dir === 'Up' ? -200 : 0); return; }
    at = { x: list[i].x, y: list[i].y };
    mouse(under(), 'mousemove');
  }

  function scroll(from, dy) {
    for (let el = from; el && dy; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) { el.scrollTop += dy; return; }
    }
  }

  // ---------------------------------------------------------------- buttons

  const release = (button) => { held.get(button)?.(); held.delete(button); };
  const releaseAll = () => { for (const b of [...held.keys()]) release(b); };

  function gameMenuButton() {
    const menu = game?.gameMenu;
    if (menu?.open) menu.close();
    else if (menu && !document.querySelector(PANELS) && game.mode !== 'over' && !pointer) menu.show();
    else back();
  }

  /** B: close what is open. */
  function back() {
    if (pointer && !document.querySelector(PANELS)) pointer = false; // a window opened with the pointer closes first
    else tap('Escape');
  }

  /** The held team-command menu has no digits on a pad: A and B move its highlight, letting go of the d-pad sends it. */
  let picked = -1;
  function pickCommand(step) {
    const items = [...document.querySelectorAll('.cu-menu:not([hidden]) .cu-item')];
    if (!items.length) { picked = -1; return false; }
    items[picked]?.dispatchEvent(new MouseEvent('mouseleave'));
    picked = picked < 0 ? (step > 0 ? 0 : items.length - 1) : (picked + step + items.length) % items.length;
    items[picked].dispatchEvent(new MouseEvent('mouseenter'));
    return true;
  }

  function soldierButton(button, down) {
    if ((button === 'A' || button === 'B') && pickCommand(button === 'A' ? 1 : -1)) return null;
    if (button === 'Left') picked = -1;
    const action = soldierAction(button, down);
    switch (action) {
      case null: return null;
      case 'fire': game.inputMode?.fire?.(true); return () => game?.inputMode?.fire?.(false);
      case 'guard': game.guardCtl?.hold(true); return () => game?.guardCtl?.hold(false);
      case 'jump': game.controls.pad.jump = true; return () => { if (game) game.controls.pad.jump = false; };
      case 'sprint': game.controls.pad.sprint = !game.controls.pad.sprint; return null;
      case 'zoom': game.soldier.rig.zoomTarget = nextZoom(game.soldier.rig.zoomTarget); return null;
      case 'pointer': pointer = true; return null;
      case 'menu': gameMenuButton(); return null;
      case 'scores': return hold({ code: 'Semicolon' });
      default: return holdCommand(action);
    }
  }

  function uiButton(button) {
    switch (button) {
      case 'A': return press(0);
      case 'B': back(); return null;
      case 'X':
        if (context !== 'commander' && game?.mode === 'dead') { tap('Space'); return null; } // deploy
        return press(2);
      case 'Start': gameMenuButton(); return null;
      case 'Back': if (pointer) pointer = false; return null;
      case 'Up': case 'Down': case 'Left': case 'Right': jump(button); return null;
      default: break;
    }
    if (game?.mode === 'dead' || game?.mode === 'spectate') { // change who is watched; follow a teammate or fly free
      if (button === 'LB') return hold({ code: 'ArrowLeft' });
      if (button === 'RB') return hold({ code: 'ArrowRight' });
      if (button === 'Y') return hold({ code: game.mode === 'dead' ? 'KeyV' : 'Space' });
    }
    if (context !== 'commander') return null;
    if (button === 'Y') return hold({ code: 'Space' });
    if (button === 'L3') return hold({ code: 'KeyE' });
    if (button === 'R3') return hold({ code: 'KeyR' });
    return null;
  }

  // ---------------------------------------------------------------- frame

  function contextNow() {
    if (!game || game.chatting || game.gameMenu?.open || document.querySelector(PANELS)) return 'ui';
    if (game.mode === 'commander') return 'commander';
    return game.mode === 'soldier' && game.soldier.alive && !pointer ? 'soldier' : 'ui';
  }

  const setActive = (on) => {
    if (on === active) return;
    active = on;
    document.body.classList.toggle('pad-active', on);
    if (!on) { releaseAll(); pointer = false; if (game) game.controls.padActive = false; }
  };

  function step(now) {
    raf = requestAnimationFrame(step);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    const next = getGame();
    if (next !== game) { held.clear(); pointer = false; game = next; }
    const gp = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected && p.mapping === 'standard');
    if (!gp || document.hidden) { setActive(false); cursor.hidden = true; idle(); prev = {}; return; }

    const down = buttonsDown(gp);
    const L = stick(gp.axes[0], gp.axes[1]), R = stick(gp.axes[2], gp.axes[3]);
    if (L.len || R.len || Object.values(down).some(Boolean)) setActive(true);
    if (!active) { cursor.hidden = true; idle(); prev = down; return; }

    if (game && game.mode !== 'soldier') pointer = false; // dying or taking the chair puts the HUD pointer away
    const was = context;
    context = contextNow();
    if (context !== was) releaseAll(); // what was held belongs to the other context; press again
    if (game) {
      game.controls.padActive = !pointer;
      if (pointer) game.controls.unlock();
    }

    for (const b of Object.keys(down)) {
      if (down[b] && !prev[b]) {
        const undo = context === 'soldier' ? soldierButton(b, down) : context === 'commander' && ['LB', 'RB', 'LT', 'RT'].includes(b) ? null : uiButton(b);
        if (undo) held.set(b, undo);
      } else if (!down[b] && prev[b]) release(b);
    }
    prev = down;

    idle();
    cursor.hidden = context === 'soldier';
    if (context === 'soldier') soldierSticks(L, R, dt);
    else pointerSticks(L, R, down, dt);
  }

  /** No analog input from the pad. */
  function idle() {
    const p = game?.controls.pad;
    if (p) { p.fwd = 0; p.strafe = 0; }
  }

  function soldierSticks(L, R, dt) {
    const p = game.controls.pad;
    p.fwd = -L.y; p.strafe = L.x;
    const look = curved(R);
    if (!look.len) return;
    const prefs = loadPadPrefs(), px = (rate, v) => (rate * prefs.sensitivity * v * dt) / CONTROLS.sens;
    game.soldier.rig.steer(px(PAD.lookYaw, look.x), px(PAD.lookPitch, prefs.invertY ? -look.y : look.y));
  }

  function pointerSticks(L, R, down, dt) {
    if (L.len) {
      const v = curved(L, 1.5);
      at = { x: Math.min(innerWidth - 1, Math.max(0, at.x + v.x * PAD.cursorSpeed * dt)), y: Math.min(innerHeight - 1, Math.max(0, at.y + v.y * PAD.cursorSpeed * dt)) };
      mouse(under(), 'mousemove');
    }
    cursor.style.transform = `translate(${at.x}px, ${at.y}px)`;
    if (context !== 'commander') { scroll(under(), R.y * PAD.scrollSpeed * dt); return; }

    const c = game.commanderCtl;
    if (!c) return;
    const speed = c.height * PAD.panSpeed * dt, sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
    c.target.x += (R.x * cos + R.y * sin) * speed;   // stick up = forward (-sin, -cos), right = (cos, -sin)
    c.target.y += (-R.x * sin + R.y * cos) * speed;
    c.yaw += ((down.LB ? 1 : 0) - (down.RB ? 1 : 0)) * PAD.turnSpeed * dt;
    const zoom = (down.LT ? 1 : 0) - (down.RT ? 1 : 0); // one wheel notch is a factor of 1.12: scale the wheel's clamp
    if (zoom) c.height = Math.min(260, Math.max(35, c.height * 2 ** ((zoom * dt) / PAD.zoomSpeed)));
  }

  // The mouse or keyboard takes over. Events made here are not trusted, so they do not count.
  const real = (e) => { if (e.isTrusted) setActive(false); };
  const types = ['mousemove', 'mousedown', 'keydown'];
  for (const t of types) window.addEventListener(t, real, true);
  raf = requestAnimationFrame(step);

  return {
    dispose() {
      cancelAnimationFrame(raf);
      for (const t of types) window.removeEventListener(t, real, true);
      setActive(false);
      cursor.remove();
    },
  };
}
