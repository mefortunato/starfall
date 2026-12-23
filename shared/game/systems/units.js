// Units (DESIGN §17.19 C; numbers and names: units-data.js): the body of each soldier's unit. `p.unit` (1..3) is set at the
// deploy (match.spawn), by the stronghold services and by the Duel Yard; the melee weapon in the arsenal goes with it, so
// clients read a soldier's unit from their items (tierOfItems) and nothing extra is sent.

import { combineStats } from '../stats.js';
import { unitTier } from '../units-data.js';

export default function units() {
  return {
    id: 'units',
    playerStats(s, p) {
      const u = unitTier(p.unit);
      return u.hp || u.speed !== 1 ? combineStats(s, { maxHp: u.hp, speed: u.speed }) : s;
    },
  };
}
