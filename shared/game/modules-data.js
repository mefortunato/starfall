// Tunables of the commander-modules system (shared/game/systems/modules.js). The module
// values themselves (Split Lance = 3 strikes, Lingering Surge = 10 s...) live in
// items-data.js; these are how the system turns them into game effects.

export const MODULE_RULES = {
  // Seconds between checks for changed team modules (sent to the team as a 'modules' event).
  refresh: 1,
  // A demolish refund never exceeds this share of what the structure costs the team now.
  maxRefund: 0.9,
  // Split Lance: the orbital strike becomes n strikes on a ring around the aim point.
  split: {
    ring: 8,          // m from the aim point to each strike
    scale: 0.38,      // damage of each strike, as a share of a full strike
    radius: 0.7,      // blast radius of each strike, as a share of a full strike's
    stagger: 0.35,    // s between consecutive strikes (the first lands on the normal delay)
  },
  // Deep Scan module: every alien nest and loot crate shows on the team's minimap (sent when it changes, checked every `refresh`).
  deepScan: {
    botDetour: 2.5,   // bots of the team go this many times farther for a crate they can see on the map
  },
  // Lingering Surge: the heal wave leaves a zone that regenerates friendly soldiers.
  healZone: {
    radius: 1,        // as a share of the heal wave's radius
    regen: 8,         // hp per second
  },
};
