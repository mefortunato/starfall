// Tunables for the AI commander's build order (commander.js). Numbers only, so balance passes don't touch the logic.

/**
 * How many of each type the AI commander keeps standing (COMMANDER_BANK.extraCaps in bots-data.js adds to these when it hoards flux).
 * wall: 8 (was 16). Until the placement-context fix (match.placementContext hands out an array) place() only had its first try
 * checked properly, so most wall steps found no spot and the AI stood ~2-6 walls; with every try valid 16 walls made AI-only
 * matches drag past 35 min.
 */
export const COMMANDER_CAPS = { sentry: 6, cannon: 3, pylon: 3, wall: 8, beacon: 3, armory: 1, nanolab: 1, siege: 1, works: 1 };

/** The opening build order, one step per type; after it the AI claims wells and cycles COMMANDER_CYCLE. */
export const COMMANDER_OPENING = [
  'extractor', 'sentry', 'armory', 'extractor', 'works', 'sentry', 'wall', 'wall', 'nanolab',
  'extractor', 'beacon', 'siege', 'sentry', 'cannon', 'pylon', 'wall', 'wall', 'extractor',
  'cannon', 'sentry', 'beacon', 'pylon', 'cannon', 'wall', 'wall',
];

/** The defences it keeps topping up once the opening is done. */
export const COMMANDER_CYCLE = ['sentry', 'cannon', 'wall', 'wall', 'pylon', 'beacon', 'cannon', 'sentry', 'wall', 'works'];
