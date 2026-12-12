// How an item is named on the plain-text screens (pre-deploy and draft): no three.js, so the pure parts can run in tests.
import { describeItem, gearRating, getBase } from '../../shared/game/items.js';

/** Tier colours, index = tier - 1 (the same as items-view.js, which imports three). */
export const TIER_COLORS = ['#c9d3dc', '#6dff7a', '#4aa8ff', '#c77dff', '#ffb238'];
export const tierColor = (tier) => TIER_COLORS[Math.min(5, Math.max(1, tier || 1)) - 1];

/** { name, tierName, tier, rating, kind, color, lines } for a { base, tier, traits } item; `lines` is at most `max` effect lines. */
export function itemLabel(item, max = 2) {
  const d = describeItem(item);
  return {
    name: d.name, tierName: d.tierName, tier: item?.tier ?? 1, rating: gearRating(item), kind: getBase(item?.base)?.kind ?? null,
    color: tierColor(item?.tier), lines: d.lines.slice(0, max),
  };
}
