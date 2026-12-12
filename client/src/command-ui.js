// Pure logic of the team command UI (N.10c): typed phrases, menu choice to a `cmd` payload, marker fade, chat filter,
// log lines. No DOM; tests/command-ui.test.js covers it. The DOM half is client/src/systems/comms.js.

import { MENU, PHRASES, MARKER, PRESS, CHAT_FILTERS, CHAT_FILTER_KEY, CHAT_ORDER_KINDS, PERM_LABEL } from './command-ui-data.js';
import { COMMANDS } from '../../shared/game/comms-data.js';

/** "/rally now" -> 'rally'; anything that is not a known slash command -> null (it goes to chat as typed). */
export function parsePhrase(text) {
  const m = /^\s*\/([a-z]+)\b/i.exec(String(text ?? ''));
  if (!m) return null;
  const k = PHRASES[m[1].toLowerCase()];
  return k && Object.hasOwn(COMMANDS, k) ? k : null;
}

/** Targeting ids the server understands: p3 (soldier), s12 (structure), a5 (alien). Anything else is not sent as an id. */
export const typedId = (id) => (typeof id === 'string' && /^[psa]\d+$/.test(id) ? id : null);

const round1 = (v) => Math.round(v * 10) / 10;

/**
 * The `cmd` message for command `k`. ctx: { ground: [x, z] | null (the point under the crosshair), aim: { id, hostile } | null
 * (the targeted thing) }. Returns { msg } or { error } (no ground point for a command that needs one).
 */
export function cmdPayload(k, ctx = {}) {
  const def = MENU.find((m) => m.k === k);
  if (!def) return { error: 'Unknown command.' };
  const msg = { t: 'cmd', k };
  const g = ctx.ground && Number.isFinite(ctx.ground[0]) && Number.isFinite(ctx.ground[1]) ? [round1(ctx.ground[0]), round1(ctx.ground[1])] : null;
  const id = typedId(ctx.aim?.id);
  if (def.at === 'none') return { msg };
  if (def.at === 'aim') { // focus: a hostile target only
    if (id && ctx.aim.hostile) { msg.id = id; return { msg }; }
    return { error: 'Target an enemy first.' };
  }
  if (def.at === 'aim-or-ground') {
    // attack takes a hostile target, defend a structure; the server resolves the id by its type prefix
    if (id && (k === 'attack' ? ctx.aim.hostile : id.startsWith('s'))) { msg.id = id; return { msg }; }
    if (!g) return { error: 'Aim at something or the ground first.' };
    msg.x = g[0]; msg.z = g[1];
    return { msg };
  }
  if (!g) return { error: 'Aim at the ground first.' };
  msg.x = g[0]; msg.z = g[1];
  return { msg };
}

/** K.1: a command-key press of `heldSeconds` is a 'tap' (quick) or a 'hold' (opens the menu). */
export const classifyPress = (heldSeconds) => (heldSeconds < PRESS.tapSeconds ? 'tap' : 'hold');

/** The soldier's own ground point [x, z] from a position ({ x, z }), or null. */
export const ownGround = (pos) => (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? [pos.x, pos.z] : null);

/** The menu snapshot for a long press: the crosshair's ground point is replaced by where I stand; the aim stays. */
export const menuSnapshotAt = (snap, pos) => ({ ...snap, ground: ownGround(pos) ?? snap?.ground ?? null });

/**
 * The quick-press command: in active combat (attackOn, with a typed fighting target) attack that target; otherwise rally at
 * my own position. Returns { msg } or { error } like cmdPayload.
 */
export function tapIntent({ attackOn = false, engaged = null, pos = null } = {}) {
  if (attackOn && typedId(engaged)) return cmdPayload('attack', { aim: { id: engaged, hostile: true } });
  return cmdPayload('rally', { ground: ownGround(pos), aim: null });
}

/** Marker state at match time `now`: null once expired, else { alpha (0..1), remain (s) }. */
export function markerState(rec, now) {
  if (!rec || !rec.k || !(now < rec.until)) return null;
  const remain = rec.until - now;
  return { remain, alpha: Math.max(MARKER.minAlpha, Math.min(1, remain / MARKER.fadeSeconds)) };
}

/** The target id form the client's `posOf` knows for a command record ({ id, idk }), or null. */
export function recTarget(rec) {
  if (rec?.id === null || rec?.id === undefined) return null;
  if (typeof rec.id === 'string') return rec.id;
  return rec.idk === 'structure' ? `s${rec.id}` : `p${rec.id}`;
}

/**
 * Does a chat line show under filter `mode`? `kind` is the server's tag on bot lines; a person's line has none and always
 * shows. all: everything; orders: orders and acks (no call-outs); off: no tagged bot line.
 */
export function chatVisible(kind, mode) {
  if (!kind || mode === 'all') return true;
  return mode === 'orders' ? CHAT_ORDER_KINDS.includes(kind) : false;
}

export const nextFilter = (m) => CHAT_FILTERS[(CHAT_FILTERS.indexOf(m) + 1) % CHAT_FILTERS.length];
export function loadFilter(store) {
  try { const v = store?.getItem(CHAT_FILTER_KEY); return CHAT_FILTERS.includes(v) ? v : 'all'; } catch { return 'all'; }
}
export function saveFilter(store, mode) { try { store?.setItem(CHAT_FILTER_KEY, mode); } catch { /* private mode */ } }

/** The log / toast line for a command that arrived (`cmdinfo`). */
export function cmdLine(rec, myId) {
  const def = COMMANDS[rec.k];
  if (!def) return null;
  const mine = rec.by === myId;
  const who = mine ? 'You' : rec.name || 'Command';
  const role = !mine && MARKER.roleName[rec.role] ? ` (${MARKER.roleName[rec.role]})` : '';
  const direct = rec.to !== undefined && rec.to !== null;
  return direct ? `${who}${role} orders you: ${def.label}` : `${who}${role}: ${def.label}`;
}

/** "Commands: everyone" and friends, the text of the state chip. */
export const permText = (perm) => `Commands: ${PERM_LABEL[perm] ?? PERM_LABEL.everyone}`;
