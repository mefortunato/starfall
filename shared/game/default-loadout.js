// The smart default loadout (H.1): what a soldier takes at match start and at every respawn when the player has not
// picked one, or the picked one is no longer possible (locked or too expensive). Pure: the match, the HUD and the bots call
// the same function. Preferences: default-loadout-data.js; the units: units-data.js.
//
//   chooseDefaultLoadout({ profession, tech, credits, last?, prefer?, melee?, spare?, mender?, grenadeReserve? }) -> { unit, primary, mender, grenades }
//
// profession: id (unknown = no preference); tech: Set of completed structure types; credits: what the soldier can spend.
// last: the player's own last choice: each part is kept when still possible (unlocked, affordable); a unit that is not steps
//   down to the best one below it. prefer: ordered guns or the ram that replace the profession's list (bots pass their style's).
// melee: fights with its unit's weapon: the best unit it can pay for and no gun (default: by profession; a `prefer`red ram
//   still comes along). spare: others spend what is left on a better unit, and everyone keeps `unitReserve` back (bots). mender: force it on or off (default: by role). who: { prof, rank } where the profession extras decide who carries what (arms-data.js): others than a Deadeye put everything into their unit.
// Every soldier carries its unit's melee weapon and the pistol whatever is chosen here.

import { WEAPONS, weaponUnlocked } from './data.js';
import { PROFESSIONS } from './professions-data.js';
import { mayCarry } from './arms-data.js';
import { isMelee } from './melee-data.js';
import { TOP_TIER, unitTier, unitUnlocked } from './units-data.js';
import { DEFAULT_LOADOUT as D } from './default-loadout-data.js';

/** Does this profession fight in melee by design? */
export const isMeleeProfession = (profession) => D.meleeProfessions.includes(profession);

/** The best unit up to `max` that is unlocked and costs at most `credits`. */
export function bestUnit(max, tech, credits) {
  for (let t = max; t > 1; t--) if (unitUnlocked(t, tech) && unitTier(t).cost <= credits) return t;
  return 1;
}

/** The ordered primaries a profession prefers (a melee profession wants none: at most a ram). */
export function preferredPrimaries(profession, prefer = null, melee = isMeleeProfession(profession)) {
  const list = prefer?.length ? prefer : D.rangedOrder[profession] || D.rangedOrder.default;
  return melee ? (prefer || []).filter(isMelee) : [...list];
}

export function chooseDefaultLoadout({ profession, tech = new Set(), credits = 0, last = null, prefer = null, melee = isMeleeProfession(profession), spare = false, mender = undefined, who = null, grenadeReserve = D.grenadeReserve } = {}) {
  if (who && !mayCarry('pistol', who)) melee = true;
  let left = credits;
  const ok = (id, budget = left) => !!WEAPONS[id] && weaponUnlocked(id, tech, who) && WEAPONS[id].cost <= budget;
  const take = (n) => { const u = bestUnit(n, tech, left - (spare ? D.unitReserve : 0)); left -= unitTier(u).cost; return u; };
  const ram = !last && melee ? preferredPrimaries(profession, prefer, melee).find((id) => ok(id)) ?? null : null;
  if (ram) left -= WEAPONS[ram].cost;
  const unit = take(last ? last.unit ?? 1 : melee ? TOP_TIER : 1);
  const keep = !!last && (!last.primary || ok(last.primary)); // the player's own choice of gun still holds (none is a choice too)
  const primary = ram ?? (keep ? last.primary || null : preferredPrimaries(profession, prefer, melee).find((id) => ok(id)) ?? null);
  if (primary && !ram) left -= WEAPONS[primary].cost;
  const wantMender = keep ? !!last.mender : (mender ?? D.menderRoles.includes(PROFESSIONS[profession]?.role));
  const wantGrenades = keep ? !!last.grenades : D.grenades;
  const out = { unit, primary, mender: false, grenades: false };
  if (wantMender && ok('mender')) { out.mender = true; left -= WEAPONS.mender.cost; }
  if (wantGrenades && ok('grenade', left - (keep ? 0 : grenadeReserve))) { out.grenades = true; left -= WEAPONS.grenade.cost; }
  if (spare && !last && !melee) out.unit = bestUnit(TOP_TIER, tech, left - D.unitReserve);
  return out;
}
