// The pure parts of controller support (gamepad.js): stick shaping, button states, the action-bar chords, which key a
// command is bound to, the next button in a d-pad direction, and the saved options.

import { BUTTONS, PAD, SOLDIER, CHORD_ORDER, CHORDS } from './gamepad-data.js';

/** A stick with a round dead zone, rescaled so the edge of the zone is 0 and full travel 1. */
export function stick(x = 0, y = 0, dead = PAD.deadzone) {
  const len = Math.hypot(x, y);
  if (len <= dead) return { x: 0, y: 0, len: 0 };
  const out = Math.min(1, (len - dead) / (1 - dead));
  return { x: (x / len) * out, y: (y / len) * out, len: out };
}

/** A look stick: the same direction, the strength raised to `curve`. */
export function curved(s, curve = PAD.lookCurve) {
  if (!s.len) return s;
  const k = s.len ** curve / s.len;
  return { x: s.x * k, y: s.y * k, len: s.len ** curve };
}

/** { A: bool, ... } of a Gamepad object. */
export function buttonsDown(pad) {
  const out = {};
  BUTTONS.forEach((name, i) => { const b = pad?.buttons?.[i]; out[name] = !!b && (b.pressed || b.value > PAD.press); });
  return out;
}

/** What a button press does on foot, given what is held: a command id, a pad action, or null. */
export function soldierAction(button, down) {
  if (button === 'LB' || button === 'RB') return null;
  const i = CHORD_ORDER.indexOf(button);
  for (const mod of ['LB', 'RB']) if (down[mod] && i >= 0) return CHORDS[mod][i];
  return SOLDIER[button] ?? null;
}

/** The key event fields of the first key bound to a command, or null. */
export function keyOf(bindings, cmd) {
  const combo = bindings?.[cmd]?.find(Boolean);
  if (!combo) return null;
  const parts = combo.split('+'), code = parts.pop();
  return { code, ctrlKey: parts.includes('Ctrl'), shiftKey: parts.includes('Shift'), altKey: parts.includes('Alt') };
}

/** The next camera distance after `now` (R3). */
export const nextZoom = (now, zooms = PAD.zooms) => zooms.find((z) => z > now + 0.1) ?? zooms[0];

/**
 * The rectangle ({ x, y } centres) to jump to from `from` in direction `dir`: the nearest one ahead, things off to the side
 * counting double. Returns its index, or -1.
 */
export function nextInDirection(from, list, dir) {
  const [dx, dy] = { Up: [0, -1], Down: [0, 1], Left: [-1, 0], Right: [1, 0] }[dir];
  let best = -1, score = Infinity;
  list.forEach((p, i) => {
    const ahead = (p.x - from.x) * dx + (p.y - from.y) * dy;
    if (ahead <= 2) return;
    const side = Math.abs((p.x - from.x) * dy - (p.y - from.y) * dx);
    const s = ahead + side * 2;
    if (s < score) { score = s; best = i; }
  });
  return best;
}

const KEY = 'starfall.gamepad';
const clampSens = (v) => Math.min(PAD.sensitivity.max, Math.max(PAD.sensitivity.min, Number(v) || PAD.sensitivity.def));
const store_ = () => { try { return globalThis.localStorage || null; } catch { return null; } };

/** { sensitivity, invertY } */
export function loadPadPrefs(store = store_()) {
  let saved = null;
  try { saved = JSON.parse(store?.getItem(KEY) ?? 'null'); } catch { /* bad entry */ }
  return { sensitivity: clampSens(saved?.sensitivity), invertY: saved?.invertY === true };
}
export function savePadPrefs(prefs, store = store_()) {
  try { store?.setItem(KEY, JSON.stringify({ sensitivity: clampSens(prefs.sensitivity), invertY: !!prefs.invertY })); } catch { /* private mode */ }
}
