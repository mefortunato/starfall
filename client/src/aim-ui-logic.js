// Aim mode, client side: the pure parts (no DOM, no three.js) so tests can reach them. The system is systems/aim.js.

import { AIM_UI } from './aim-ui-data.js';

/**
 * What the movement keys do in a mode. Tab mode: A and D turn (Z and C strafe), the mouse turns only with a button held.
 * Aim mode (or the right button held): A and D strafe, the mouse always looks.
 */
export function keyMap(aimOn, rightHeld = false) {
  const steering = !!aimOn || !!rightHeld;
  return { turnKeys: steering ? 'strafe' : 'turn', mouseLook: aimOn ? 'always' : rightHeld ? 'held' : 'none' };
}

/** The mode a toggle press asks for: the opposite of where we are going (a pending switch counts as where we are going). */
export function wantedMode(on, pending) { return pending ? !pending.to : !on; }

/** Why a toggle press cannot send anything (a text), or null. `combat` is the match option (choice / tab / aim). */
export function toggleBlock(combat, role = 'soldier') {
  if (role !== 'soldier') return AIM_UI.text.refused.role;
  if (combat === 'tab') return AIM_UI.text.notAllowedTab;
  if (combat === 'aim') return AIM_UI.text.notAllowedAim;
  return null;
}

/** The refusal text for the server's `refused` reason. */
export const refusalText = (reason) => AIM_UI.text.refused[reason] || AIM_UI.text.refusedFallback;

/**
 * May a shot go out now? s: { on, soldier (alive, soldier mode), lookOk (pointer locked or the lock is off), pending, held (the button),
 * edge (a click not yet answered), ready (arsenal: rate, ammo, reload) }.
 */
export function shouldFire(s) {
  if (!s.on || !s.soldier || !s.lookOk || s.pending || !s.ready) return false;
  return !!(s.held || s.edge); // holding repeats every weapon (guns and melee) at its rate: `ready` is the rate gate
}

/** Crosshair look: 'off' (not in aim mode), 'switching', 'paused' (no pointer lock: click to resume), 'reloading', 'empty' or 'ready'. */
export function crosshairState({ on, lookOk, pending, reloading, ammo }) {
  if (!on) return 'off';
  if (pending) return 'switching';
  if (!lookOk) return 'paused';
  if (reloading) return 'reloading';
  if (ammo !== undefined && ammo <= 0) return 'empty';
  return 'ready';
}

/**
 * Merges the `hit` events of one shot (a scatter shot sends one per pellet) into one feedback: { v, w, n (total), pellets, head,
 * r (best result) }. push() takes an event at time t (ms); take(t) returns the merged groups whose window has passed.
 */
export class HitMerger {
  constructor(windowMs = AIM_UI.mergeMs) { this.windowMs = windowMs; this.groups = new Map(); }

  push(msg, t) {
    const key = `${msg.v}|${msg.w}`;
    let g = this.groups.get(key);
    if (!g) { g = { v: msg.v, w: msg.w, a: msg.a, n: 0, pellets: 0, head: false, r: 0, at: t }; this.groups.set(key, g); }
    g.n += msg.n || 0; g.pellets++; g.head ||= !!msg.head; g.r = Math.max(g.r, msg.r || 0);
  }

  take(t) {
    const out = [];
    for (const [key, g] of this.groups) if (t - g.at >= this.windowMs) { out.push(g); this.groups.delete(key); }
    return out;
  }
}

/** Which marker a merged hit shows: 'kill' when its victim died, 'head' on a head hit, else 'hit'. */
export const markerKind = (g, killed = false) => (killed ? 'kill' : g.head ? 'head' : 'hit');

/** A unit vector in a rounded wire form: the server wants | |d| - 1 | small. */
export function wireDir(d) {
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  return [d[0] / l, d[1] / l, d[2] / l].map((x) => Math.round(x * 10000) / 10000);
}

/** The aim-mode hint line, from the live bindings (a keybinds.js bindings object); `comboLabel` formats a combo. */
export function aimHelp(bindings, comboLabel) {
  const key = (cmd) => comboLabel(bindings?.[cmd]?.[0]);
  const H = AIM_UI.help, l = key('turnLeft'), r = key('turnRight'), tab = key('aimMode'), rl = key('slot.R');
  return [H.look, H.fire, l && r ? H.strafe(l, r) : null, tab ? H.tab(tab) : null, rl ? H.reload(rl) : null, H.actions, H.release]
    .filter(Boolean).join(' · ');
}

/** The earliest the next shot may go out (s, soldier clock): the weapon's interval at its fire-rate stat, plus a margin for jitter. */
export const nextShotAt = (now, interval, fireRate = 1, margin = AIM_UI.fireMargin) => now + interval / fireRate + margin;

/** Where a melee swing "ends" for the swish effect: the eye plus the unit direction d, range metres on. */
export const swingEnd = (eye, d, range) => [eye[0] + d[0] * range, eye[1] + d[1] * range, eye[2] + d[2] * range];
