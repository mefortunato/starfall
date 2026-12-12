// The death drop rule (DESIGN §4, D.1), pure and shared by the inventory system and its tests.
//
// A candidate is { item, carried, pickedAt }: a found item the dying soldier holds, the seconds it has been carried
// (carrier alive) and the match time it was picked up. Attuned candidates (carried >= the attune time of the item's tier) are not eligible.
// Candidates are ranked by gear rating ascending, ties by pickup time ascending (so of equal ratings the older ranks
// lower, the newer higher), then by uid for a total order. With 4+ eligible the pool is the indices
// ceil((n-1) * band[0]) .. floor((n-1) * band[1]) (the 25th to 75th percentile positions: n=4 → 1..2, 5 → 1..3, 8 → 2..5); with 2 or 3 the highest ranked is excluded; with 1 it is the pool.
// `count` distinct items are drawn uniformly from the pool with the given seeded rng (fewer if the pool is smaller).

import { gearRating } from '../items.js';
import { DEATH_DROP } from '../death-drop-data.js';

/** Seconds an item of this tier must be carried to attune (tier 1..5; out of range clamps). */
export const attuneTime = (item, D = DEATH_DROP) => {
  const t = D.attuneSeconds;
  return t[Math.max(0, Math.min(t.length - 1, (item?.tier ?? 1) - 1))];
};
export const isAttuned = (item, carried, D = DEATH_DROP) => carried >= attuneTime(item, D);

/** The ranked eligible candidates (ascending), exposed for tests. */
export function rankCandidates(cands, D = DEATH_DROP) {
  const uidNum = (c) => Number(String(c.item.uid).replace(/\D/g, '')) || 0;
  return cands
    .filter((c) => c?.item && !isAttuned(c.item, c.carried, D))
    .map((c) => ({ c, r: gearRating(c.item) }))
    .sort((a, b) => a.r - b.r || (a.c.pickedAt ?? 0) - (b.c.pickedAt ?? 0) || uidNum(a.c) - uidNum(b.c))
    .map((x) => x.c);
}

/** The pool a pick is drawn from, from the ranked eligible list. */
export function dropPool(ranked, D = DEATH_DROP) {
  const n = ranked.length;
  if (n <= 1) return ranked.slice();
  if (n <= 3) return ranked.slice(0, n - 1);
  const lo = Math.ceil((n - 1) * D.band[0] - 1e-9), hi = Math.floor((n - 1) * D.band[1] + 1e-9);
  return ranked.slice(lo, Math.max(lo, hi) + 1);
}

/** The items a death drops: candidates (see above), rng () → [0, 1). Returns the chosen candidates. */
export function pickDeathDrop(cands, rng, D = DEATH_DROP) {
  const pool = dropPool(rankCandidates(cands, D), D);
  const out = [];
  for (let k = 0; k < D.count && pool.length; k++) out.push(pool.splice(Math.min(pool.length - 1, Math.floor(rng() * pool.length)), 1)[0]);
  return out;
}
