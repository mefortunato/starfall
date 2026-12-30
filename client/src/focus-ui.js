// Focus marks on the client (N.10d): pure logic, importable in node for tests. The team's marks keyed by marker, the
// fade of a mark, and the `mark` intent of the mark key. The DOM and meshes are in systems/focus-marks.js.

import { FOCUS_UI } from './focus-ui-data.js';

/**
 * Applies a server `mark` event to marks (a Map marker id → mark). A new mark replaces the marker's old one; { id: null,
 * by, was } removes the marker's mark on `was`. Returns 'added' | 'moved' | 'removed' | null (nothing changed).
 */
export function applyMarkEvent(marks, msg) {
  if (!msg || msg.by === undefined || msg.by === null) return null;
  const had = marks.get(msg.by);
  if (msg.id === null || msg.id === undefined) {
    if (!had || (msg.was !== undefined && had.id !== msg.was)) return null;
    marks.delete(msg.by);
    return 'removed';
  }
  marks.set(msg.by, { id: msg.id, idk: msg.idk, by: msg.by, name: msg.name, role: msg.role, since: msg.since, until: msg.until, sq: msg.sq ?? null });
  return had ? (had.id === msg.id ? 'moved' : 'added') : 'added';
}

/** Drops marks past their time; returns how many went. */
export function pruneMarks(marks, now) {
  let n = 0;
  for (const [k, mk] of marks) if (!(now < mk.until)) { marks.delete(k); n++; }
  return n;
}

/** Opacity of a mark at match time now (fades over the last FOCUS_UI.fadeSeconds), or 0 once over. */
export function markAlpha(mk, now) {
  if (!mk || !(now < mk.until)) return 0;
  return Math.max(FOCUS_UI.minAlpha, Math.min(1, (mk.until - now) / FOCUS_UI.fadeSeconds));
}

/**
 * The mark key: { msg } to send or { error }. aim: the aim id, engaged: the fighting target id (used when there is no aim),
 * hostile(id) → bool, mine: my current mark (pressing the key on it again clears it).
 */
export function markIntent({ aim = null, engaged = null, hostile = () => false, mine = null, squad = false, hint = 'Target an enemy to mark it.' } = {}) {
  const id = aim && hostile(aim) ? aim : engaged && hostile(engaged) ? engaged : null;
  if (!id) return { error: hint };
  // The same key on my own mark clears it; the other key moves it between the squad and the team.
  if (mine && mine.id === id && (mine.sq ?? null) !== null === squad) return { msg: { t: 'mark', id: null } };
  return { msg: { t: 'mark', id, ...(squad ? { squad: true } : {}) } };
}

/** The line shown when a mark arrives. */
export function markLine(mk, targetName, myId) {
  const who = mk.by === myId ? 'You' : mk.name || 'A teammate';
  return `${who} marked ${targetName || 'a target'} for ${(mk.sq ?? null) === null ? 'focus' : 'your squad'}.`;
}

/**
 * The commander's pick: the candidate ({ id, x, y }: screen px, r: its own radius in px, default 0) nearest the cursor
 * (sx, sy) within max(r, minPx) of it; soldiers and creatures are listed before structures by the caller, so on a tie
 * (within `tie` px) the first listed wins. Returns the id or null.
 */
export function pickNearest(cands, sx, sy, minPx = FOCUS_UI.pick.px) {
  let best = null, bd = Infinity;
  for (const c of cands) {
    const d = Math.hypot(c.x - sx, c.y - sy);
    if (d <= Math.max(c.r ?? 0, minPx) && d < bd - FOCUS_UI.pick.tie) { bd = d; best = c.id; }
  }
  return best;
}
