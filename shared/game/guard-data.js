// Guard and committed swings (DESIGN §17.19 A): what every unit shares. Each unit's own swings and guard are in units-data.js.
// Logic: systems/guard.js. A match can turn it off with `settings.guard: false`. Times in seconds.

export const GUARD = {
  // Lag compensation (guard.js): the most a client's report is believed. rtt: how far a guard press is dated back and a blow held
  // for it; view: how far back the people under a swing are looked up; an rtt under `floor` counts as none.
  lag: { rtt: 0.25, view: 0.22, floor: 0.03 },

  buffer: 0.2,              // s: a swing asked for this shortly before it is possible starts the moment it is (a held button keeps the exact pace)
  ranged: 0.5,              // x frontal ranged damage behind a guard
  creature: 0.35,           // x a creature's frontal melee damage behind a guard
  unguardable: ['toxin'],   // damage no guard softens
  broken: { stagger: 1.1, again: 1.6 },   // the guard's owner, when a guard break beats it

  stamina: { raise: 8, drain: 16, refund: 12, ranged: 5 },   // points: per raise, per second held, back for a fresh guard, per shot or bite stopped

  speed: { windup: 0.8, guard: 0.05, stagger: 0.2 },   // x movement speed in each state
  cone: 0.6,                // rad: against structures, how far off the aim may be
};

// Bots that hold a melee weapon in a normal match (bot-guard.js). Pairs are [at skill 0, at skill 1].
export const GUARD_BOT = {
  react: [0.42, 0.2],       // s from seeing a swing to answering it
  read: [0.12, 0.6],        // chance to guard a swing it could see
  late: 0.2,                // s before the blow that the guard goes up
  hold: 0.12,               // s it stays up after the blow
  threat: 1.6,              // m past the foe's reach in which a swing is worth answering
  breaker: [0.1, 0.8],      // chance to answer a held guard with the guard break
  heldFor: 0.5,             // s a guard must have been up to count as held
};
