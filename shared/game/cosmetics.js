// The pure rules of cosmetics (data in cosmetics-data.js): what feat totals unlock, and what a soldier may be said to wear.
import { COSMETICS, COSMETIC_SLOTS } from './cosmetics-data.js';
import { FEATS } from './feats-data.js';

const BY_ID = new Map(COSMETICS.map((c) => [c.id, c]));
export const cosmeticById = (id) => BY_ID.get(id) ?? null;

/** How far `totals` ({ featId: times completed }) is toward a cosmetic: { value, goal }. */
export function cosmeticProgress(c, totals = {}) {
  const n = c.need, at = (id) => totals[id] || 0;
  if (n.feat) return { value: Math.min(at(n.feat), n.count), goal: n.count };
  const list = n.family ? FEATS.filter((f) => f.family === n.family) : FEATS;
  const goal = n.family ? n.count : n.total;
  return { value: Math.min(list.reduce((s, f) => s + at(f.id), 0), goal), goal };
}
export const isUnlocked = (c, totals) => { const p = cosmeticProgress(c, totals); return p.value >= p.goal; };
export const unlockedIds = (totals) => COSMETICS.filter((c) => isUnlocked(c, totals)).map((c) => c.id);

/** What earns a cosmetic, in words. */
export function needText(c) {
  const n = c.need;
  if (n.feat) { const f = FEATS.find((x) => x.id === n.feat); return n.count === 1 ? `Complete ${f.name}: ${f.text.toLowerCase()}` : `Complete ${f.name} ${n.count} times`; }
  if (n.family) return `Complete ${n.count} ${n.family} feats (${FEATS.filter((f) => f.family === n.family).map((f) => f.name).join(', ')})`;
  return `Complete ${n.total} feats of any kind`;
}

/** { emblem?, marking?, finish? } with only known ids in their own slot, or null when nothing valid is there. */
export function cleanCosmetics(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const out = {};
  for (const slot of COSMETIC_SLOTS) if (typeof x[slot] === 'string' && BY_ID.get(x[slot])?.slot === slot) out[slot] = x[slot];
  return Object.keys(out).length ? out : null;
}
