// Rules of the team window: pure, importable in node for tests.
import { TEAMWIN } from './team-window-data.js';
import { HPBARS } from './hpbars-data.js';
import { hpStage, hpFraction } from './hpbars-logic.js';

/**
 * One row from what the client knows of a teammate: { id, name, tag, order, me, alive, hp, max, seenAgoMs }.
 * state: 'ok' | 'down' (dead, waiting to respawn) | 'unseen' (alive but no hp row lately). stage: 0 healthy, 1 low, 2 critical.
 */
export function rowOf({ id, name, tag = '', order = 0, me = false, alive = true, hp = null, max = 0, seenAgoMs = 0 }) {
  const frac = hpFraction(hp, max);
  const state = !alive ? 'down' : !me && (hp === null || hp === undefined || seenAgoMs > TEAMWIN.staleMs) ? 'unseen' : 'ok';
  const shown = state === 'ok' ? Math.max(0, Math.round(hp ?? 0)) : null;
  return {
    id, name, tag, order, me, state,
    frac: state === 'ok' ? frac : 0,
    stage: state === 'ok' ? hpStage(frac) : 0,
    text: state === 'down' ? TEAMWIN.text.down : state === 'unseen' ? TEAMWIN.text.unseen : `${shown} / ${Math.round(max)}`,
  };
}

/**
 * Stable order: my own row first; then by join order, or (mode 'hp') the living by lowest hp share first, unseen after them,
 * the down last. A new array; the rows are not copied.
 */
export function sortRows(rows, mode = 'order') {
  const rank = (r) => (r.me ? -1 : mode !== 'hp' ? 0 : r.state === 'ok' ? 1 : r.state === 'unseen' ? 2 : 3);
  return rows.slice().sort((a, b) => rank(a) - rank(b) || (mode === 'hp' && a.state === 'ok' && b.state === 'ok' && a.frac !== b.frac ? a.frac - b.frac : 0) || a.order - b.order);
}

/** The teammate (not me, alive and seen) after `currentId` in lowest-hp-first order, wrapping; the lowest when none is current. */
export function nextLowest(rows, currentId) {
  const list = sortRows(rows.filter((r) => !r.me && r.state === 'ok'), 'hp');
  if (!list.length) return null;
  const i = list.findIndex((r) => r.id === currentId);
  return list[(i + 1) % list.length].id;
}

/** Highlight of a row by the aim and the fighting target ('fight' | 'aim' | null), as the target plates and the minimap. */
export function rowTarget(id, aim, engaged) {
  if (id === engaged) return 'fight';
  if (id === aim) return 'aim';
  return null;
}

export const rowColor = (r) => HPBARS.colors[r.me ? 'me' : 'friend'][r.stage];

// ---------------------------------------------------------------- the saved options

export function normalizePrefs(raw) {
  const d = TEAMWIN.defaults;
  return {
    on: typeof raw?.on === 'boolean' ? raw.on : d.on,
    collapsed: typeof raw?.collapsed === 'boolean' ? raw.collapsed : d.collapsed,
    sort: TEAMWIN.sorts.includes(raw?.sort) ? raw.sort : d.sort,
  };
}
export function loadPrefs(storage) {
  try { return normalizePrefs(JSON.parse(storage?.getItem(TEAMWIN.storageKey))); } catch { return normalizePrefs(null); }
}
export function savePrefs(storage, prefs) {
  try { storage?.setItem(TEAMWIN.storageKey, JSON.stringify(normalizePrefs(prefs))); } catch { /* private mode */ }
}
