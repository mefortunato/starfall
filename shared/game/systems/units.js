// Units (DESIGN §17.19 C; numbers and names: units-data.js): the body of each soldier's unit. `p.unit` (1..3) is set at the
// deploy (match.spawn), by the stronghold services and by the Duel Yard; the melee weapon in the arsenal goes with it, so
// clients read a soldier's unit from their items (tierOfItems) and nothing extra is sent.

// Two rules keep the unit what decides a fight (M.4): perks and gear together add at most UNIT_CAP, and a kill pays a share of
// what the victim's unit cost (BOUNTY).

import { baseStats, combineStats } from '../stats.js';
import { unitTier, UNIT_CAP, BOUNTY } from '../units-data.js';
import { COMBAT } from '../combat-data.js';
import { MATCH } from '../data.js';
import { getRace } from '../../races.js';

/** Credits a kill of a soldier in this unit pays on top of the usual ones. */
export const bountyOf = (unit) => Math.round(unitTier(unit).cost * BOUNTY.share);

export default function units(match) {
  const stats = { bounties: 0, bountyCredits: 0 };
  match.units = { stats };
  /** s without what p's perks and gear add past the cap. */
  function capped(s, p) {
    let g = baseStats();
    for (const sys of match.systems) if (UNIT_CAP.sources.includes(sys.id) && sys.playerStats) g = sys.playerStats(g, p);
    const hp = g.maxHp - getRace(p.race).hp * UNIT_CAP.health;
    const dmg = g.dmgPlayers * (1 + COMBAT.rating.ar * (g.ar - 1)); // attack rating is damage too
    if (hp <= 0 && dmg <= 1 + UNIT_CAP.damage) return s;
    return { ...s, maxHp: s.maxHp - Math.max(0, Math.round(hp)), dmgPlayers: s.dmgPlayers * Math.min(1, (1 + UNIT_CAP.damage) / dmg) };
  }
  return {
    id: 'units',
    onKill(v, killer) {
      const n = bountyOf(v.unit);
      if (!n || !killer || killer.team === v.team) return;
      killer.credits = Math.min(MATCH.maxCredits, killer.credits + n);
      stats.bounties++;
      stats.bountyCredits += n;
    },
    playerStats(s0, p) {
      const s = capped(s0, p);
      const u = unitTier(p.unit);
      return u.hp || u.speed !== 1 ? combineStats(s, { maxHp: u.hp, speed: u.speed }) : s;
    },
  };
}
