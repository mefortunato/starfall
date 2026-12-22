// Guard and committed swings (DESIGN §17.19 A, package M.1). Off unless the match sets `settings.guard` (today only the
// Duel Yard does). Logic: systems/guard.js. Times in seconds, distances centre to centre in metres.

export const GUARD = {
  weapon: 'blade',          // the Light frame's own melee weapon: a guard press with the pistol out draws it first

  // The Light frame. Health is the same for every race but a small modifier.
  hp: 160,
  raceHp: { terran: 1, graven: 1.1, lumen: 0.95, kestrel: 0.92 },

  // Swings. dmg = health a landed swing takes from a soldier (before gear); it lands `windup` after the press on the nearest
  // enemy within `reach` and `arc` (half-angle, rad) of where the attacker then faces. interval: press to the next press.
  // recover: after the blow lands, before a guard can go up. breaks: beats a guard. fragile: a hit taken in the windup stops it.
  swings: {
    light: { dmg: 28, windup: 0.5, interval: 1.35, recover: 0.2, reach: 3.4, arc: 0.7 },
    lunge: { dmg: 28, windup: 0.5, interval: 1.5, recover: 0.3, reach: 3.4, arc: 0.7 },   // starts when the Lunge lands
    heavy: { dmg: 18, windup: 0.8, interval: 1.9, recover: 0.4, reach: 3.4, arc: 0.7, breaks: true, fragile: true },
  },
  cooldowns: { 'melee.dash': 8, 'melee.stagger': 5 },

  guard: {
    arc: Math.PI / 3,       // half-angle covered in front (120 degrees in all)
    raise: 0.05,            // from the press until it covers (a person has about 0.45 s to see a swing and press)
    fresh: 1.2,             // a guard younger than this staggers the attacker; an older one only softens the blow
    share: 0.15,            // share of a swing's damage that comes through
    again: 0.45,            // after lowering, before the next raise
    ranged: 0.5,            // x frontal ranged damage
  },
  stagger: 0.9,             // the attacker, when a fresh guard stops the swing: cannot act, barely moves
  broken: { stagger: 1.1, again: 1.6 },   // the guard's owner, when a heavy swing breaks it

  stamina: { raise: 8, drain: 16, refund: 12, ranged: 5 },   // points: per raise, per second held, back for a fresh guard, per shot stopped

  speed: { windup: 0.8, guard: 0.05, stagger: 0.2 },   // x movement speed in each state
};
