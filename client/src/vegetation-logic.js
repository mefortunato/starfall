// Seeded variant choice for plants, rocks and props. No three.js, no DOM, so tests can import it directly. Everything is deterministic: the same hash always picks the same model.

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
