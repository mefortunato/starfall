// Tunables of the auto-attack modes (DESIGN §17.3). Logic: auto-attack.js, hooked into combat.js.

export const AUTO_ATTACK = {
  // Auto-target closest: the kinds of hostile, best first. The nearest one of the first kind that has a candidate in range
  // and line of sight is chosen. Deliberately no smart priorities (no healer, low-hp or caster preference).
  // Kinds: player (an enemy soldier), alien, structure (an enemy building), entity (any other targetable thing, e.g. a decoy).
  priority: ['player', 'alien', 'structure', 'entity'],
  scanInterval: 0.4,   // s between searches while a player with the option has no target
  maxChecks: 10,       // line-of-sight tests per kind per search (nearest first)
  prefilterSlack: 20,  // m added to the weapon range when discarding far candidates before the exact range test (structures are measured to their edge)
};

// Flags every player starts with (intent flags: false = off). Bots use the same flags through combat.setOptions.
export const AUTO_DEFAULTS = { persist: false, auto: false };
