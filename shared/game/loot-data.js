// Loot sources: every tunable number for how gear enters a match (DESIGN §4–5, §14).
// shared/game/systems/loot.js holds only logic.
//
// - Kill drops: a soldier killed by an enemy soldier may drop a 'kill' crate with rolled items.
// - Supply crates: on a timer, a mirrored pair of 'supply' crates lands in the contested
//   middle of the map (one at a site, one at its point reflection through the centre), so
//   neither team is favoured. Better tier weights than kill drops.
// - Budget bands: match.settings.gearBudget (gear rating per player, DESIGN §5) selects a band.
//   Fresh matches are where gear is found, so they get the most loot; geared matches get
//   fewer but better items, which keeps the power gap and snowballing in check.
//
// tierWeights are the chance weights of tiers 1..5 (see items.js rollItem).

/** Salts XOR-ed into match.seed for the loot random streams (kills and supply are independent). */
export const LOOT_SEED = { kill: 0x10070a, supply: 0x5099e1 };

/** gearBudget used when match.settings has none (DESIGN §5 default: Skirmish). */
export const DEFAULT_BUDGET = 8;

/** Chance weights of the item kind a crate item is rolled as. Modules are the commander's gear. */
export const KIND_WEIGHTS = { armor: 18, implant: 22, mod: 22, program: 12, utility: 14, module: 12 };

/** Hard ceiling on the kill-drop chance after the killer's lootChance is added. */
export const MAX_KILL_CHANCE = 0.75;

/**
 * Budget bands, checked in order: the first band with gearBudget <= upTo applies.
 *   kill:   chance (0..1) per enemy kill, items per crate, tierWeights, ttl (s on the ground),
 *           cap (live kill crates; a kill past the cap drops nothing).
 *   supply: firstAt (match time of the first drop, s), interval (s between drops), items per
 *           crate [min, max], tierWeights, ttl (s), cap (live supply crates; a drop that would
 *           pass the cap is skipped and the timer moves on).
 *   maxItems: total loot items (kill drops and supply crates) one match may produce (null: no limit).
 */
export const BANDS = [
  {
    id: 'fresh', upTo: 0, maxItems: null, campMaxItems: 80, campTierBoost: 0,
    kill: { chance: 0.11, items: 1, tierWeights: [66, 25, 8, 1, 0], ttl: 90, cap: 5 },
    supply: { firstAt: 150, interval: 150, items: [1, 2], tierWeights: [38, 36, 20, 5, 1], ttl: 240, cap: 4 },
  },
  {
    id: 'skirmish', upTo: 8, maxItems: null, campMaxItems: 60, campTierBoost: 0,
    kill: { chance: 0.08, items: 1, tierWeights: [58, 30, 10, 2, 0], ttl: 90, cap: 6 },
    supply: { firstAt: 180, interval: 180, items: [1, 2], tierWeights: [30, 38, 25, 6, 1], ttl: 240, cap: 4 },
  },
  {
    id: 'veteran', upTo: 24, maxItems: 80, campMaxItems: 36, campTierBoost: 1,
    kill: { chance: 0.09, items: 1, tierWeights: [44, 32, 17, 6, 1], ttl: 90, cap: 6 },
    supply: { firstAt: 210, interval: 210, items: [1, 2], tierWeights: [16, 32, 34, 15, 3], ttl: 240, cap: 2 },
  },
  {
    id: 'unlimited', upTo: Infinity, maxItems: 60, campMaxItems: 28, campTierBoost: 1,
    kill: { chance: 0.08, items: 1, tierWeights: [32, 32, 23, 11, 2], ttl: 90, cap: 4 },
    supply: { firstAt: 240, interval: 240, items: [1, 2], tierWeights: [10, 26, 36, 22, 6], ttl: 240, cap: 2 },
  },
];

/**
 * Supply sites in the map's own frame (see map.js): u runs from team 0's base (u < 0) to
 * team 1's (u > 0), v across. Each site spawns with its mirror (-u, -v), so every drop is a
 * fair pair. Sites sit in the contested middle: by the contested wells, the forward wells
 * and the centre line. A drop picks a site pair other than the last one.
 */
export const SUPPLY_SITES = [
  { u: 0, v: 150 },   // between the centre and the contested wells
  { u: 22, v: 60 },   // just off the centre
  { u: -60, v: 0 },   // centre line, between the forward wells
];

/** Placement search when a site is blocked or under the sea: rings of `angles` points, `step` m apart, up to `maxRadius`. */
export const PLACEMENT = { step: 4, maxRadius: 32, angles: 8, minAboveSea: 0.5 };

/** Text of the supply-drop note. */
export const SUPPLY_NOTE = 'Supply crates dropped in the contested zone.';
