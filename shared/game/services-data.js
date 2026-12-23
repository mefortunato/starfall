// Tunable numbers of stronghold services (shared/game/systems/services.js, DESIGN §17.4): the
// loadout screen a living soldier opens at their own stronghold, and the auto-heal around it.
// Distances are metres from the EDGE of the stronghold (STRUCTURES.stronghold.radius).

import { WEAPONS } from './data.js';
import { unitTier, tierOfItems, tierOfWeapon } from './units-data.js';

export const SERVICES = {
  // Entering (the interact key): a living soldier within this distance of their own complete stronghold.
  enterRadius: 10,
  // While the screen is open the soldier must stay within this distance, or it closes.
  stayRadius: 16,
  // What an open services screen does to the soldier.
  protect: {
    invulnerable: true, // all damage to the soldier is ignored
    noAttack: true,     // attacks and actions deal nothing; the chosen target is cleared every tick
  },
  // Swapping gear while the screen is open: items added cost `chargeRate` x their price, items
  // taken off refund `refundRate` x their price (1 = full price back).
  chargeRate: 1,
  refundRate: 0.5,
  // Seconds between swaps (stops a rapid-fire buy/sell loop).
  swapCooldown: 1,

  // Auto-heal around the stronghold.
  heal: {
    radius: 22,        // m from the stronghold's edge
    perSecond: 0.08,   // share of max hp restored per second
    hurtDelay: 2,      // s after taking damage before healing resumes
    enemyRadius: 45,   // m from the soldier: an enemy soldier or alien this close turns healing off
  },
};

/** The weapons of a loadout { primary, mender, grenades } as ids by slot. */
function parts(l) {
  return { primary: l?.primary || null, mender: l?.mender ? 'mender' : null, grenade: l?.grenades ? 'grenade' : null };
}

/**
 * What changing loadout `from` into `to` costs: { charge, refund, net } (net < 0 = credits back).
 * Items kept are free; weapons replaced are refunded at refundRate and new ones charged at chargeRate.
 */
export function swapCost(from, to, S = SERVICES) {
  const a = parts(from), b = parts(to);
  let charge = 0, refund = 0;
  for (const k of Object.keys(a)) {
    if (a[k] === b[k]) continue;
    if (a[k]) refund += WEAPONS[a[k]].cost * S.refundRate;
    if (b[k]) charge += WEAPONS[b[k]].cost * S.chargeRate;
  }
  const u = unitTier(from?.unit), v = unitTier(to?.unit);
  if (u !== v) { refund += u.cost * S.refundRate; charge += v.cost * S.chargeRate; }
  charge = Math.round(charge); refund = Math.round(refund);
  return { charge, refund, net: charge - refund };
}

/** The loadout ({ unit, primary, mender, grenades }) an arsenal's items make up. */
export function loadoutOfItems(items) {
  return {
    unit: tierOfItems(items) || 1,
    primary: items.find((i) => i !== 'pistol' && i !== 'mender' && i !== 'grenade' && !tierOfWeapon(i)) || null,
    mender: items.includes('mender'),
    grenades: items.includes('grenade'),
    ...(items.includes('pistol') ? null : { guns: false }),
  };
}
