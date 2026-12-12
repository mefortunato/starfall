// Tunables of engaging and chain combat (DESIGN §16.8, which replaced the §17.3 persist / auto options). Logic: auto-attack.js
// (candidate helpers) and combat.js (the engaged target, chain, the "in combat" state).

export const AUTO_ATTACK = {
  // Chain combat: when the fighting target dies or becomes invalid, the nearest hostile of the first kind in this list that
  // has a candidate in weapon range and line of sight is engaged. Deliberately no smart priorities (no healer, low-hp or
  // caster preference). Kinds: player (an enemy soldier), alien, structure (an enemy building), entity (any other
  // targetable thing, e.g. a decoy).
  priority: ['player', 'alien', 'structure', 'entity'],
  maxChecks: 10,       // line-of-sight tests per kind per search (nearest first)
  prefilterSlack: 20,  // m added to the weapon range when discarding far candidates before the exact range test (structures are measured to their edge)
};

export const ENGAGE = {
  // "In combat" (the face assist, the Recall Beacon N.9): a fighting target is set, or the soldier took damage within this
  // many seconds.
  hurtWindow: 5,
};

// Flags every player starts with (intent flags: false = off). People send theirs in the `combat` message; bots set theirs
// through combat.setOptions (bots-data.js BOT.combat).
export const AUTO_DEFAULTS = { chain: false };
