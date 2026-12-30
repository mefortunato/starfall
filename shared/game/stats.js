// Soldier stats: the numbers items, perks and other systems change about a soldier. Systems
// add to them through the `playerStats(stats, p)` match hook (see systems/index.js); the
// match combines them into p.stats and the code that moves, shoots, heals and hurts reads them.
// Neutral stats change nothing, so a match without stat-changing systems plays as before.

/**
 * Neutral value of each stat. Every stat is a multiplier (1 = unchanged) except maxHp (added to the
 * race's health), def and crit (additive).
 *   speed, jump      movement speed and jump velocity
 *   fireRate         shots per second (2 = twice as fast)
 *   reload           reload time (0.75 = 25% faster)
 *   swap             time to change the weapon in hand (0.75 = 25% faster; combat-data.js WEAPON_SWITCH)
 *   magazine         magazine size (rounded, at least 1)
 *   maxHp            extra health (additive)
 *   dmgPlayers       damage dealt to soldiers
 *   dmgStructures    damage dealt to structures
 *   dmgTaken         damage received
 *   spread           a scattergun's pellet cone (lower = tighter); other guns: a little more damage (COMBAT.rating.spread)
 *   regen            race health regeneration
 *   heal             healing done with the Nano Mender
 *   ar               attack rating: half of what it adds is added damage (COMBAT.rating.ar)
 *   def              defence (additive): each point takes 1.5% off soldiers' attacks (COMBAT.rating.def) and makes turrets miss more
 *   crit             crit chance (additive)
 *   critMul          crit damage (multiplier on the crit multiplier)
 */
export const STAT_DEFAULTS = Object.freeze({
  speed: 1, jump: 1, fireRate: 1, reload: 1, magazine: 1, swap: 1, maxHp: 0,
  dmgPlayers: 1, dmgStructures: 1, dmgTaken: 1, spread: 1, regen: 1, heal: 1,
  ar: 1, def: 0, crit: 0, critMul: 1,
});

/** Stats combined by adding instead of multiplying. */
export const ADDITIVE_STATS = Object.freeze(['maxHp', 'def', 'crit']);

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
