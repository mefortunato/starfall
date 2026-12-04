// Soldier stats: the numbers items, perks and other systems change about a soldier. Systems
// add to them through the `playerStats(stats, p)` match hook (see systems/index.js); the
// match combines them into p.stats and the code that moves, shoots, heals and hurts reads them.
// Neutral stats change nothing, so a match without stat-changing systems plays as before.

/**
 * Neutral value of each stat. Every stat is a multiplier (1 = unchanged) except maxHp, which is
 * added to the race's health.
 *   speed, jump      movement speed and jump velocity
 *   fireRate         shots per second (2 = twice as fast)
 *   reload           reload time (0.75 = 25% faster)
 *   magazine         magazine size (rounded, at least 1)
 *   maxHp            extra health (additive)
 *   dmgPlayers       damage dealt to soldiers
 *   dmgStructures    damage dealt to structures
 *   dmgTaken         damage received
 *   spread           shot spread
 *   regen            race health regeneration
 *   heal             healing done with the Nano Mender
 */
export const STAT_DEFAULTS = Object.freeze({
  speed: 1, jump: 1, fireRate: 1, reload: 1, magazine: 1, maxHp: 0,
  dmgPlayers: 1, dmgStructures: 1, dmgTaken: 1, spread: 1, regen: 1, heal: 1,
});

/** Stats combined by adding instead of multiplying. */
export const ADDITIVE_STATS = Object.freeze(['maxHp']);

export const STAT_KEYS = Object.freeze(Object.keys(STAT_DEFAULTS));

/** Shared read-only neutral stats, for callers that only read (default arguments). */
export const NEUTRAL_STATS = STAT_DEFAULTS;

/** A fresh neutral stats object. */
export function baseStats() {
  return { ...STAT_DEFAULTS };
}

/** a combined with b: multipliers multiply, additive stats add. Missing keys count as neutral. Returns a new object. */
export function combineStats(a, b) {
  const out = {};
  for (const k of STAT_KEYS) {
    const x = a?.[k] ?? STAT_DEFAULTS[k], y = b?.[k] ?? STAT_DEFAULTS[k];
    out[k] = ADDITIVE_STATS.includes(k) ? x + y : x * y;
  }
  return out;
}

/** Same values for every stat? */
export function sameStats(a, b) {
  return STAT_KEYS.every((k) => (a?.[k] ?? STAT_DEFAULTS[k]) === (b?.[k] ?? STAT_DEFAULTS[k]));
}
