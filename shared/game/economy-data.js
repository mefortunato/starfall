// Numbers, records and texts of the resource economy (N.6, DESIGN §17.7). N6a is the soldier half: ore seams on the map, the
// Gather action, the carry (slow, no sprint while full), the drop on death and delivery at the stronghold. Logic:
// shared/game/economy.js (pure: seam placement, amounts) and systems/gathering.js; the client half is
// client/src/systems/gathering.js; the bots' rules are bot-gather.js with their weights in bots-roles-data.js BOT_GATHER.
// Later steps (workers, construction sites, rebalance) add their numbers here. N6d: the Ore Depot drop-off (DEPOT; the structure
// record is STRUCTURES.depot in data.js) and the AI commander's ore plan (BOT_ORE). C.1 (owner decision): there is ONE economy, the
// gathered one: the passive income (data.js MATCH.strongholdIncome 1.2, STRUCTURES.extractor.income 1.0, MATCH.startFlux 560) is
// low because ore delivered by soldiers and workers pays for the rest. No option selects another.

/**
 * The Ore Depot (N6d): a cheap forward drop-off. Soldiers and workers deliver carried ore at the nearest finished own depot or the
 * stronghold. It must stand within `seamRange` m of an ore seam (and then ignores the territory rule), so it is a forward post by
 * nature. Its structure record (hp, cost, time, footprint) is STRUCTURES.depot in data.js.
 */
export const DEPOT = {
  seamRange: 32,            // m from a seam's centre the depot's centre must be (any seam: forward ones are the point)
  deliverRange: 6,          // m from the depot's edge: walking in pays the carried ore (the stronghold's is ECONOMY.deliver.range)
};                          // (the per-team limit is STRUCTURES.depot.max)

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

/**
 * Bigger ore packs: a soldier buys them with their own credits at the stronghold services, one level at a time, and keeps them
 * for the whole match (death does not lose them). A bigger pack also means more ore at risk. Level 0 is ECONOMY.carry.capacity.
 */
export const PACKS = [
  { name: 'Large ore pack', capacity: 150, cost: 60 },
  { name: 'Hauling frame', capacity: 200, cost: 120 },
];

/**
 * An Ore Depot set up by a soldier: the action `item.depot` near a seam that no drop-off covers. The soldier pays `cost` of their
 * own credits (never the team's flux), and a construction site appears that soldiers or workers build. It counts toward the team's
 * depot limit (STRUCTURES.depot.max). Cancelling or demolishing it pays no flux; its buyer gets `refund` of the credits back.
 */
export const SOLDIER_DEPOT = {
  cost: 100,                // credits
  reach: 20,                // m from a seam's centre the soldier may set it up
  cover: 45,                // m: not while a depot, a depot site or the stronghold is this near the seam
  rings: [15, 18, 22],      // m from the seam it is placed at (outside gathering reach, so the two keys never clash)
  angles: 16,               // spots tried per ring, nearest the soldier's side first
  clear: 1.5,               // m beyond its footprint no soldier may stand
  perSoldier: 1,            // standing (or unfinished) depots one soldier may own
  cast: 3,                  // s
  cooldown: 30,             // s after a use
  refund: 0.5,              // share of the credits back when the commander removes it
};

/** Bots and gathering: who buys packs and sets up depots keeps this many credits over the price. */
export const BOT_QUARTERMASTER = { packReserve: 60, depotReserve: 20, depotAfter: 240 }; // depotAfter (s): the commander gets the first go at depots

/**
 * The AI commander's ore plan (N6d, commander.js oreThink): how many workers it hires by its flux, where it puts depots and when it
 * moves its standing gatherer off a contested seam.
 */
export const BOT_ORE = {
  think: 5,                 // s between its ore decisions
  // Workers: the base target (BOT_WORKERS.targetSites) plus one while the team is poor, plus one per finished depot, up to `maxWorkers`.
  poorFlux: 260, extraPoor: 1, perDepot: 1, maxWorkers: 5,
  // Depots: after `afterStep` build steps, one per own flank or camp seam farther than `minHomeDist` m from the stronghold with no
  // drop-off within `coverDist` m, nearest the stronghold first, while the flux covers it plus `reserve`; at most STRUCTURES.depot.max.
  depot: { afterStep: 5, minHomeDist: 120, coverDist: 70, reserve: 60, kinds: ['flank', 'camp'], every: 45, tries: 24,
    campClear: 50,          // m: not beside a Brood camp that is alive (a camp seam's depot waits until the camp is cleared)
    hostileSafe: 45 },      // m: no awake Vey or enemy soldier this near the seam
  // Contested seam: an enemy soldier within `threat` m of the seam a worker is ordered to gather at moves it to the safest seam.
  contested: { threat: 40 },
  // Gather orders: a poor AI commander tells one bot soldier at a time to gather (the same order a person's commander gives).
  order: { belowFlux: 250, every: 60, minTime: 120, minBots: 3 }, // not in the opening, and not from a squad smaller than minBots
};

export const GATHER_ID = 'item.gather';
export const DEPOT_ID = 'item.depot';

/** The action record (the client's action bar reads ACTION_LIST). kind 'perk' = only through the system's provider (near a seam). */
export const ACTION_LIST = [{
  id: GATHER_ID, name: 'Gather Ore', kind: 'perk', icon: 'gather', target: 'self', gcd: false, cooldown: ECONOMY.gather.cooldown,
  cast: ECONOMY.gather.cast, castBreak: 'both',
  desc: `Stand at an ore seam for ${ECONOMY.gather.cast} s to take a load of ore. Carry up to ${ECONOMY.carry.capacity}, slowed ${Math.round((1 - ECONOMY.carry.fullSpeed) * 100)}% and unable to sprint while full; walk it to your stronghold to pay the team's flux. Moving or being hit stops it; a killed carrier drops the ore. Bigger ore packs are sold at the stronghold.`,
}, {
  id: DEPOT_ID, name: 'Set Up Depot', kind: 'perk', icon: 'depot', target: 'self', gcd: false, cooldown: SOLDIER_DEPOT.cooldown,
  cast: SOLDIER_DEPOT.cast, castBreak: 'both',
  desc: `Near an ore seam with no drop-off, pay ${SOLDIER_DEPOT.cost} of your own credits to start an Ore Depot. You or a Hauler then have to build it; your team delivers ore there.`,
}];

export const ECONOMY_TEXT = {
  full: 'You cannot carry any more ore: deliver it at your stronghold or a depot',
  nearSeam: 'Must be placed near an ore seam',
  empty: 'This seam is spent for now; it regrows slowly',
  far: 'Move to an ore seam to gather',
  over: 'The match is over',
  delivered: (n) => `Delivered ${n} ore: +${n} flux`,
  picked: (n) => `Picked up ${n} ore`,
  dropped: 'You dropped your ore',
  pack: (name, cap) => `${name}: you now carry ${cap} ore`,
  packAtBase: 'Ore packs are sold at your stronghold',
  packMax: 'You have the biggest ore pack',
  packPoor: (n) => `Not enough credits: that costs \u00a4 ${n}.`,
  depotPlaced: (who) => `${who} set up an Ore Depot site: it needs a builder`,
  depotStarted: 'Depot site placed: walk to it and hold E to build',
  depot: {
    far: 'Move near an ore seam to set up a depot', covered: 'A drop-off is already near this seam',
    max: 'Your team has all the depots it can', own: 'You already have a depot up',
    poor: `A depot costs \u00a4 ${SOLDIER_DEPOT.cost}`, room: 'No room for a depot here',
  },
  cancelled: { damage: 'Gathering interrupted: you were hit', move: 'Gathering interrupted: you moved', cancel: 'Gathering cancelled', dead: '', weapon: 'Gathering interrupted' },
};
