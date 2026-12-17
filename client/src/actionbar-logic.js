// Pure helpers for the action bar (client/src/actionbar.js), testable in Node without Vite/DOM.

/**
 * True when an action-bar slot `id` can currently be used by the soldier.
 * `weapon.<wid>` is only usable when `<wid>` is actually carried in `arsenalItems`
 * (a saved layout from an earlier life may still reference a different primary weapon).
 */
export function isActionUsable(id, { serverHas, arsenalItems, hasItem } = {}) {
  if (!id) return false;
  if (id.startsWith('item:')) return !!hasItem?.(id.slice(5));
  if (id.startsWith('weapon.')) return Array.isArray(arsenalItems) && arsenalItems.includes(id.slice(7));
  return !!serverHas?.(id) || id === 'basic.attack' || id === 'basic.reload';
}
