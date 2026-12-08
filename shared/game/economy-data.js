// Numbers, records and texts of the resource economy (N.6, DESIGN §17.7). N6a is the soldier half: ore seams on the map, the
// Gather action, the carry (slow, no sprint while full), the drop on death and delivery at the stronghold. Logic:
// shared/game/economy.js (pure: seam placement, amounts) and systems/gathering.js; the client half is
// client/src/systems/gathering.js; the bots' rules are bot-gather.js with their weights in bots-roles-data.js BOT_GATHER.
// Later steps (workers, construction sites, rebalance) add their numbers here.

/** Match option `settings.economy` ('classic' | 'gathered'). Classic = no seams and no gathering (only the passive income). */
export const ECONOMY_MODES = ['classic', 'gathered'];
export const ECONOMY_DEFAULT = 'gathered'; // N6a: gathered income is on by default; passive income is NOT reduced yet (N6d)

export const ECONOMY = {
  seedSalt: 0x0e5ea4,        // XOR-ed into the map seed: seams use their own stream, so wells, nests and outposts never move

  // ---- The ore seams. Sites are drawn in team 0's half and point-reflected (the same trick as wells and camps), so both
  // teams get the same: 2 safe near each base, 2 on the flanks, 2 beside camps or outposts (richer, guarded by Vey).
  // `at` = [u, v] in the map's own frame (u < 0 is team 0's side; jittered, then nudged to valid ground).
  kinds: {
    safe: {
      name: 'Ore seam', stock: 600, chunk: 25, regrow: 0.9, // flux-worth of ore: a seam holds `stock`; one gather takes up to `chunk`; regrows `regrow`/s
      at: [[-282, -50], [-258, 28]],
    },
    flank: {
      name: 'Flank seam', stock: 800, chunk: 32, regrow: 0.8,
      at: [[-165, 80], [-118, -112]],
    },
    camp: {
      name: 'Rich seam', stock: 1200, chunk: 45, regrow: 0.7,
      sources: ['camps', 'outposts'], // placed beside the first `count` team-0 camps, then outposts
      count: 2, offset: [17, 22], // m from the camp or outpost centre (inside a camp's aggro; an outpost's ruin)
    },
  },
  jitter: 10,                // m of random offset per site (from the seam stream)
  place: {
    baseMin: 46,             // from a stronghold's centre
    wellMin: 16,
    nestMin: 36,
    outpostMin: 26,          // from an outpost's centre (not for seams placed beside it)
    seamMin: 40,             // between seams
    edgeMargin: 55,          // from the arena edge
    minAboveSea: 1.4,
    maxSlope: 3.2,           // height spread over the seam's footprint
    footprint: 3,
    step: 6, maxRadius: 60, angles: 12,
  },

  // ---- Gathering and carrying.
  gather: {
    range: 5,                // m from the seam's centre a soldier may gather
    cast: 4,                 // s of the channel; moving or any damage interrupts it (the stock is only taken at the end)
    cooldown: 0,
  },
  carry: {
    capacity: 100,           // flux-worth of ore a soldier carries (about 4 safe gathers)
    fullSpeed: 0.85,         // speed multiplier while full (the 15% slow)
    fullNoSprint: true,      // cannot sprint while full
  },
  deliver: {
    range: 8,                // m from the stronghold's edge: walking in pays the team's flux at once
    minCarry: 1,
  },
  drop: {
    ttl: 90,                 // s a dropped load lies there (a killed carrier's ore; anyone may take it, the enemy too)
    pickup: 2.6,             // m: walking onto it picks it up (if there is room in the pack)
    scatter: 1.2,            // m of spread when several drops would overlap
    maxLive: 40,             // drops alive at once; the oldest goes first
  },
  sync: { stock: 2, snapStep: 1 }, // s between seam-stock updates to clients; carry is sent in the snapshot as a whole number
  fx: { color: '#7fe9ff', warm: '#ffd36a', full: '#ff9a5a', markerHeight: 3.2, prompt: 'Gather ore' },
};

export const GATHER_ID = 'item.gather';

/** The action record (the client's action bar reads ACTION_LIST). kind 'perk' = only through the system's provider (near a seam). */
export const ACTION_LIST = [{
  id: GATHER_ID, name: 'Gather Ore', kind: 'perk', icon: 'gather', target: 'self', gcd: false, cooldown: ECONOMY.gather.cooldown,
  cast: ECONOMY.gather.cast, castBreak: 'both',
  desc: `Stand at an ore seam for ${ECONOMY.gather.cast} s to take a load of ore. Carry up to ${ECONOMY.carry.capacity}, slowed ${Math.round((1 - ECONOMY.carry.fullSpeed) * 100)}% and unable to sprint while full; walk it to your stronghold to pay the team's flux. Moving or being hit stops it; a killed carrier drops the ore.`,
}];

export const ECONOMY_TEXT = {
  full: 'You cannot carry any more ore: deliver it at your stronghold',
  empty: 'This seam is spent for now; it regrows slowly',
  far: 'Move to an ore seam to gather',
  over: 'The match is over',
  off: 'Ore gathering is off in this match',
  delivered: (n) => `Delivered ${n} ore: +${n} flux`,
  picked: (n) => `Picked up ${n} ore`,
  dropped: 'You dropped your ore',
  cancelled: { damage: 'Gathering interrupted: you were hit', move: 'Gathering interrupted: you moved', cancel: 'Gathering cancelled', dead: '', weapon: 'Gathering interrupted' },
};
