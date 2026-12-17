// Pure helpers for the deploy loadout shop (client/src/hud.js), testable in Node without DOM.

import { WEAPONS, weaponUnlocked } from '../../shared/game/data.js';
import { chooseDefaultLoadout } from '../../shared/game/default-loadout.js';

/**
 * Returns why the selected `primary` weapon cannot be deployed with right now (`locked` or `cost`)
 * along with the `fallback` weapon id that `chooseDefaultLoadout` will supply instead, or `null` if fine.
 */
export function primaryLoadoutIssue({ primary, tech, credits, profession } = {}) {
  if (!primary || !WEAPONS[primary]) return null;
  if (!weaponUnlocked(primary, tech)) {
    const fallback = chooseDefaultLoadout({ profession, tech, credits }).primary;
    return { kind: 'locked', fallback };
  }
  if (WEAPONS[primary].cost > credits) {
    const fallback = chooseDefaultLoadout({ profession, tech, credits }).primary;
    return { kind: 'cost', fallback };
  }
  return null;
}
