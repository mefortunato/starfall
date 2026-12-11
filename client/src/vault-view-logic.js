// Pure helpers of the Vault client half (systems/vault.js): which items can be banked, who may withdraw what, reach and channel
// progress. No DOM, so tests/vault-view.test.js covers them.

/** Items a soldier can bank: pack items, then equipped ones (modules are the commander's). [{ item, where: 'pack' | 'eq' }] */
export function bankable(inv) {
  if (!inv) return [];
  const out = [];
  for (const it of inv.pack ?? []) if (it) out.push({ item: it, where: 'pack' });
  for (const arr of Object.values(inv.eq ?? {})) for (const it of arr ?? []) if (it) out.push({ item: it, where: 'eq' });
  return out;
}

/** The team's entries split for one viewer: mine (withdrawable) first, then the rest, each in vault order. */
export function splitItems(items, myId) {
  const mine = [], others = [];
  for (const e of items ?? []) (e.by === myId ? mine : others).push(e);
  return { mine, others, all: [...mine, ...others] };
}

/** Flat distance from a soldier to the edge of the Vault's footprint <= range (the server's rule, for the prompt only). */
export function inReach(pos, vault, radius, range) {
  if (!pos || !vault) return false;
  return Math.hypot(pos.x - vault.x, pos.z - vault.z) - radius <= range;
}

/** Fill 0..1 of a channel started at `start` lasting `dur` seconds, at time `now`. */
export function channelFill(start, dur, now) {
  return Math.max(0, Math.min(1, (now - start) / Math.max(0.01, dur)));
}

/** Whole seconds left of a channel (never negative). */
export function channelLeft(start, dur, now) {
  return Math.max(0, Math.ceil(start + dur - now - 1e-6));
}

/** Slots used / capacity as text, e.g. "3/8 slots". */
export function slotsText(used, cap) {
  return `${used}/${cap} slots`;
}
