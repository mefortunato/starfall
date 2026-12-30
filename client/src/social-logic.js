// The pure half of client/src/systems/social.js and of the invite card (main.js): the mute list and invite links.

const KEY = 'starfall.muted';
const MAX_MUTED = 100;
const fold = (name) => String(name ?? '').trim().toLowerCase();

/** The names this browser has muted, kept between matches. Muting is by name: it covers players and spectators. */
export function muteList(store = globalThis.localStorage) {
  let names = [];
  try { const v = JSON.parse(store?.getItem(KEY) || '[]'); if (Array.isArray(v)) names = v.filter((n) => typeof n === 'string'); } catch { /* none */ }
  const set = new Set(names.map(fold));
  return {
    has: (name) => set.has(fold(name)),
    /** Mutes or unmutes; returns whether the name is muted now. */
    toggle(name) {
      const k = fold(name);
      if (!k) return false;
      if (!set.delete(k)) set.add(k);
      try { store?.setItem(KEY, JSON.stringify([...set].slice(-MAX_MUTED))); } catch { /* private window: this visit only */ }
      return set.has(k);
    },
  };
}

/** A link that brings a friend into match `id`, on `team` (0 | 1) when given. */
export function inviteUrl(origin, id, team) {
  return `${origin}/?join=${encodeURIComponent(id)}${team === 0 || team === 1 ? `&team=${team}` : ''}`;
}

/** { id, team (0 | 1 | null) } from a page address's query, or null when it is no invite. */
export function parseInvite(search) {
  const q = new URLSearchParams(search);
  const id = (q.get('join') || '').toLowerCase();
  if (!/^[a-z0-9]{1,12}$/.test(id)) return null;
  const team = q.get('team');
  return { id, team: team === '0' ? 0 : team === '1' ? 1 : null };
}
