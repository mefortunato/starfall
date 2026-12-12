// Pure helpers of the vegetation kit (Q.6): seeded variant choice and LOD selection. No three.js, no DOM, so tests can
// import it directly. Everything is deterministic: the same hash always picks the same model.

/** Index into `list` (entries with a `weight`) for u in [0, 1): weighted, deterministic. */
export function pickWeighted(list, u) {
  let total = 0;
  for (const e of list) total += e.weight ?? 1;
  let t = Math.min(0.999999, Math.max(0, u)) * total;
  for (let i = 0; i < list.length; i++) {
    t -= list[i].weight ?? 1;
    if (t < 0) return i;
  }
  return list.length - 1;
}

/**
 * LOD level for a squared distance: 0 inside `lodDist`, 1 up to `lodDist * step`, 2 up to `lodDist * step^2`, ..., capped at
 * `levels - 1`. With the default step of Infinity there are only two levels (near, far).
 */
export function lodFor(d2, lodDist, levels = 2, step = Infinity) {
  let level = 0, edge = lodDist;
  while (level < levels - 1 && d2 >= edge * edge) { level++; edge *= step; }
  return level;
}

/** Share of full size (1 .. 0) for an item at distance d inside range R, shrinking from `start` * R (no popping at the edge). */
export function rangeFade(d, R, start) {
  const a = R * start;
  if (d <= a) return 1;
  if (d >= R) return 0;
  const t = (d - a) / (R - a);
  return 1 - t * t * (3 - 2 * t);
}

/** True when the cover cell grows a bush instead of ground cover (seeded share). */
export function isBush(u, share) { return u < share; }
