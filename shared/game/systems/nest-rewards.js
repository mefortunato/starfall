// Nest rewards (N.5c, DESIGN §7.2 and §17.12): nests are the team's alien XP source and give only a token share of items.
// Numbers: ../nests.js (NESTS.axpMul, NESTS.loot). Camps are the item source instead (systems/camps.js, alien XP 0).
//
// - alienXp hook (read by systems/perks.js): a kill of a nest alien (pack member, Broodmother, a brood kid, the Tyrant's lair
//   pack) gives its type's team alien XP x NESTS.axpMul[kind] (flank above home). Raiders (no nest) are left alone.
// - Item loot: per nest kill a seeded chance at one item in a crate (kind 'crate'), the Broodmother ('core') with a better
//   chance and tier; home nests mostly Tier 1-2, flank nests Tier 2-3 (more Tier 3 late). The lair has no table here (the
//   Tyrant keeps its guaranteed drop, tyrant.js).
// API (match.nestRewards): dropFor(nestId, role ('member' | 'core'), index, threat) → [item descriptions] (pure, seeded),
//   kindOf(alien) → nest kind or null, stats { kills, drops: { tier: n }, xpBoost }.
// No wire data: crates go through the inventory system's own messages.

import { mulberry32 } from '../../terrain.js';
import { NESTS } from '../nests.js';
import { rollLoot } from './loot.js';

export default function nestRewards(match) {
  const stats = { kills: { home: 0, flank: 0, lair: 0 }, drops: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, crates: 0 };
  const counts = new Map(); // nest id → kills so far (the loot stream index)
  const L = NESTS.loot;

  const kindOf = (a) => (a?.nest ? match.aliens?.nestOf?.(a)?.kind ?? match.map.nests?.find((n) => n.id === a.nest)?.kind ?? null : null);
  const num = (id) => Number(String(id).replace(/\D/g, '')) || 0;

  /** Rolled item descriptions for the index-th kill at nest `nestId` (kind from the map). Pure and seeded. */
  function dropFor(nestId, role, index, threat = match.threat ?? 1) {
    const kind = match.map.nests?.find((n) => n.id === nestId)?.kind;
    const table = L[kind];
    if (!table) return [];
    const e = table[role];
    if (!e) return [];
    const rng = mulberry32(((match.seed ^ L.seedXor) + num(nestId) * 0x9e3779b1 + index * 0x85ebca6b + (role === 'core' ? 0x51ed51ed : 0)) >>> 0);
    if (rng() >= e.chance) return [];
    const late = table.late && threat >= table.late.threat ? table.late[role] : null;
    return [rollLoot(rng, late ?? e.tierWeights)];
  }

  match.nestRewards = { dropFor, kindOf, stats };

  return {
    id: 'nestRewards',

    alienXp(xp, alien) {
      const kind = kindOf(alien);
      return kind ? xp * (NESTS.axpMul[kind] ?? 1) : xp;
    },

    onAlienKilled(alien) {
      const kind = kindOf(alien);
      if (!kind) return;
      stats.kills[kind] = (stats.kills[kind] ?? 0) + 1;
      const inv = match.inventory;
      const i = counts.get(alien.nest) ?? 0;
      counts.set(alien.nest, i + 1);
      const descs = dropFor(alien.nest, alien.type === 'broodmother' ? 'core' : 'member', i);
      if (!inv || !descs.length) return;
      for (const d of descs) {
        stats.drops[d.tier]++;
        stats.crates++;
        inv.spawnCrate({ x: alien.pos.x, z: alien.pos.z, items: [inv.newItem(d)], kind: 'crate', ttl: L.ttl });
      }
    },
  };
}
