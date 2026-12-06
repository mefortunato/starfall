// The smart default loadout (H.1): what a soldier takes at match start and at every respawn when the player has not
// picked one, or the picked one is no longer possible (locked or too expensive). Pure: the match, the HUD and the bots call
// the same function. Preferences: default-loadout-data.js.
//
//   chooseDefaultLoadout({ profession, tech, credits, last?, prefer?, mender?, grenadeReserve? }) -> { primary, mender, grenades }
//
// profession: id (unknown = no preference); tech: Set of completed structure types; credits: what the soldier can spend.
// last: the player's own last choice { primary, mender, grenades }: kept when still possible (unlocked, affordable); a
//   sidearm-only choice is not kept by a melee profession. prefer: ordered primaries that replace the profession's list (bots
//   pass their style's weapons); a melee profession keeps only the melee ones. mender: force the mender on or off (default:
//   by the profession's role). A melee profession never gets the pistol as its primary: the free Service Blade is the floor.

import { WEAPONS, weaponUnlocked } from './data.js';
import { PROFESSIONS } from './professions-data.js';
import { isMelee } from './melee-data.js';
import { DEFAULT_LOADOUT as D } from './default-loadout-data.js';

/** Does this profession fight in melee by design (its default primary is melee)? */
export const isMeleeProfession = (profession) => D.meleeProfessions.includes(profession);

/** The ordered primaries a profession prefers (melee professions end with the free melee floor). */
export function preferredPrimaries(profession, prefer = null) {
  const melee = isMeleeProfession(profession);
  if (prefer?.length) return melee ? [...prefer.filter(isMelee), ...D.meleeOrder] : [...prefer];
  return melee ? [...D.meleeOrder] : [...(D.rangedOrder[profession] || D.rangedOrder.default)];
}

export function chooseDefaultLoadout({ profession, tech = new Set(), credits = 0, last = null, prefer = null, mender = undefined, grenadeReserve = D.grenadeReserve } = {}) {
  const melee = isMeleeProfession(profession);
  const ok = (id, budget) => !!WEAPONS[id] && weaponUnlocked(id, tech) && WEAPONS[id].cost <= budget;
  const keep = !!last && (last.primary ? ok(last.primary, credits) : !melee); // the player's own choice still holds
  const primary = keep ? (last.primary || null) : (preferredPrimaries(profession, prefer).find((id) => ok(id, credits)) ?? null);
  let left = credits - (primary ? WEAPONS[primary].cost : 0);
  const wantMender = keep ? !!last.mender : (mender ?? D.menderRoles.includes(PROFESSIONS[profession]?.role));
  const wantGrenades = keep ? !!last.grenades : D.grenades;
  const out = { primary, mender: false, grenades: false };
  if (wantMender && ok('mender', left)) { out.mender = true; left -= WEAPONS.mender.cost; }
  if (wantGrenades && ok('grenade', left - (keep ? 0 : grenadeReserve))) out.grenades = true;
  return out;
}
