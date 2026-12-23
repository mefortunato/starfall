// Pure helpers for the deploy loadout shop (client/src/hud.js), testable in Node without DOM.

import { WEAPONS, weaponUnlocked } from '../../shared/game/data.js';
import { unitTier, unitUnlocked, cleanTier } from '../../shared/game/units-data.js';
import { chooseDefaultLoadout } from '../../shared/game/default-loadout.js';

/**
 * Returns why the selected `primary` weapon cannot be deployed with right now (`locked` or `cost`)
 * along with the `fallback` weapon id that `chooseDefaultLoadout` will supply instead, or `null` if fine.
 */
export function primaryLoadoutIssue({ primary, tech, credits, profession, who = null } = {}) {
  if (!primary || !WEAPONS[primary]) return null;
  if (!weaponUnlocked(primary, tech, who)) {
    const fallback = chooseDefaultLoadout({ profession, tech, credits, who }).primary;
    return { kind: 'locked', fallback };
  }
  if (WEAPONS[primary].cost > credits) {
    const fallback = chooseDefaultLoadout({ profession, tech, credits, who }).primary;
    return { kind: 'cost', fallback };
  }
  return null;
}

/** One line about how each style fights (units-data.js `style`). */
export const UNIT_TEXT = {
  Quick: 'Swings and guards fastest, hits lightest. Its swings are the hardest to read.',
  Steady: 'The best guard: wide, long, and a blow stopped in time makes your next one stronger.',
  Crushing: 'Slow, heavy sweeps that hit several and push through a guard. A miss leaves you open.',
};
/** The numbers of a unit as short lines for its card: `race` gives the health it adds to. */
export function unitLines(U, race) {
  const L = U.swings.light, n = (v) => +v.toFixed(2), pct = Math.round((U.speed - 1) * 100);
  return [
    `${L.dmg} a swing · every ${n(L.interval)} s · lands after ${n(L.windup)} s`,
    `${race.hp + U.hp} health · ${pct ? `${Math.abs(pct)}% slower` : 'full speed'} · a block staggers for ${n(U.guard.stagger)} s`,
  ];
}

/** Why the picked `unit` cannot be deployed right now: { kind: 'locked' | 'cost', fallback: tier } or null if it can. */
export function unitIssue({ unit, tech, credits } = {}) {
  const tier = cleanTier(unit), can = (t) => unitUnlocked(t, tech) && unitTier(t).cost <= credits;
  if (can(tier)) return null;
  let fallback = tier;
  while (fallback > 1 && !can(fallback)) fallback--;
  return { kind: unitUnlocked(tier, tech) ? 'cost' : 'locked', fallback };
}
