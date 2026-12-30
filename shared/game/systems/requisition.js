// The Requisition capstone (DESIGN §7.3): a commander power, Supply Drop, that puts a crate of Tier 3 gear on a spot.
// The cast, cost and cooldown are the ordinary power path (match.usePower, data.js POWERS.supply); this system keeps the
// power to teams holding the card and drops the crate. The team's bots near it go and take it (bots.js reads the crate's
// `for`); the AI commander drops one where its soldiers stand (commander-war.js). Numbers: ../perks-data.js REQUISITION.

import { REQUISITION as R } from '../perks-data.js';
import { POWERS, TEAMS } from '../data.js';
import { rollLoot } from './loot.js';
import { onLanes, walkableOn } from '../lanes.js';
import { mulberry32 } from '../../terrain.js';

export default function requisition(match) {
  const rng = mulberry32((match.seed ^ 0x5d0b0c5) >>> 0);
  const falling = [];
  const stats = { drops: [0, 0] };
  match.requisition = { stats };

  function land({ team, x, z }) {
    const inv = match.inventory;
    if (!inv) return;
    const items = [];
    for (let i = 0; i < R.items; i++) items.push(inv.newItem(rollLoot(rng, R.tierWeights, TEAMS[team].faction), { found: true }));
    if (match.loot) match.loot.dropped += items.length; // counted, but never refused: the cache is guaranteed
    const id = inv.spawnCrate({ x, z, items, kind: 'supply', ttl: R.ttl });
    const crate = inv.crates.get(id);
    if (crate) crate.for = team;
    match.toTeam(team, { t: 'note', m: R.note });
  }

  return {
    id: 'requisition',
    powerCheck(why, team, kind) {
      if (why || kind !== 'supply') return why;
      return match.perks?.has(team, R.card) ? null : R.locked;
    },
    onPower(team, kind, x, z) {
      if (kind !== 'supply') return;
      // Lane maps: a spot up in the highland comes down onto the nearest lane.
      if (!walkableOn(match.map, x, z, 2)) ({ x, z } = onLanes(match.map, { x, z }, 2));
      falling.push({ team, x, z, at: match.time + POWERS.supply.delay });
      stats.drops[team]++;
    },
    tick() {
      for (let i = falling.length - 1; i >= 0; i--) if (match.time >= falling[i].at) land(falling.splice(i, 1)[0]);
    },
  };
}
