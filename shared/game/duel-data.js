// The Duel Yard (DESIGN §17.19, package M.1): one soldier against one bot in a small walled ring, round after round.
// Logic: systems/duel.js (rounds), bot-duel.js (the opponent). Times in seconds, distances in metres, angles in radians.

export const YARD = {
  settings: { outposts: false, lanes: false, fields: false, combat: 'aim' },   // match settings the yard needs
  soldiers: 1,
  hp: 160,                  // health of the first unit, whatever the race; the unit adds its own
  radius: 16,               // inside of the ring wall
  wall: { count: 24, height: 4, thick: 0.35 },
  gaps: [5, 12, 20, 40],    // m between the duellists at the start of a round, to choose from
  gap: 12,
  room: 4,                  // m kept free behind each: a long gap makes the ring wider
  countdown: 2,             // both stand ready, nobody can swing
  over: 2.6,                // after a kill, before the next round
  spot: { step: 20, half: 400, baseGap: 140, wellGap: 32, edge: 80, slope: 0.7, rings: [6, 12, 18, 24] },   // the search for level, open ground (slope: m of height difference allowed)
  target: 10,               // duels in a session goal: the HUD counts to it
  defaultLevel: 2,
  defaultUnits: [1, 1],     // yours, the rival's
};

// The opponent's five levels. Every pair is a random range.
//   react     from seeing something (a swing starts, a stagger, a guard) to answering it
//   read      chance to guard a swing it could see
//   late      a read guard goes up this long before the blow lands
//   turn      how fast it turns to face you (rad/s): low levels can be circled
//   pause     between its own attacks
//   counter   chance to hit back while you are staggered
//   punish    chance to attack in the gap after your swing
//   rash      chance to swing into a raised guard anyway
//   breaker   chance to answer a held guard with the guard break
//   stop      chance to interrupt your guard break with a quick swing (otherwise it may guard, and be broken)
//   fidget    raised guards per second without a reason
//   space     how well it stays just outside your reach between attacks (0..1)
//   strafe    share of full speed when circling
//   lunge     Lunges per second when the distance is right
export const DUEL_LEVELS = [
  { name: 'Recruit', react: [0.38, 0.65], read: 0.12, late: [0.12, 0.3], turn: 2.2, pause: [1.1, 2.4], counter: 0.4, punish: 0.05, rash: 0.8, breaker: 0.05, stop: 0.1, fidget: 0.12, space: 0, strafe: 0.2, lunge: 0.05 },
  { name: 'Regular', react: [0.3, 0.5], read: 0.28, late: [0.12, 0.3], turn: 3, pause: [0.85, 1.9], counter: 0.65, punish: 0.15, rash: 0.5, breaker: 0.25, stop: 0.3, fidget: 0.1, space: 0.3, strafe: 0.35, lunge: 0.1 },
  { name: 'Veteran', react: [0.25, 0.42], read: 0.42, late: [0.12, 0.28], turn: 4, pause: [0.7, 1.6], counter: 0.8, punish: 0.28, rash: 0.3, breaker: 0.45, stop: 0.5, fidget: 0.08, space: 0.5, strafe: 0.45, lunge: 0.15 },
  { name: 'Blademaster', react: [0.2, 0.34], read: 0.55, late: [0.12, 0.25], turn: 5, pause: [0.5, 1.3], counter: 0.92, punish: 0.45, rash: 0.15, breaker: 0.65, stop: 0.7, fidget: 0.05, space: 0.75, strafe: 0.55, lunge: 0.22 },
  { name: 'Warden', react: [0.17, 0.28], read: 0.7, late: [0.12, 0.22], turn: 6.5, pause: [0.35, 1], counter: 1, punish: 0.65, rash: 0.05, breaker: 0.85, stop: 0.85, fidget: 0.03, space: 1, strafe: 0.65, lunge: 0.3 },
];

export const DUEL_BOT = {
  // distances are relative to a unit's reach: its own to strike, the foe's to stay safe
  again: [0.02, 0.12],      // s after its own swing before the next one while the foe still stands staggered
  tempo: 1.2,               // s: a unit that swings faster than this also pauses less, in proportion
  hit: -0.7,                // walks in to this distance to swing
  close: 2.4,               // and no nearer than this (m)
  wait: 1,                  // where a careful one waits, out of the foe's reach
  inReach: [-0.65, -0.1],   // starts a swing within this (drawn anew for each)
  threat: 1.2,              // a swing started within this is worth answering
  aimed: 0.5,               // and it must face the foe this closely to swing
  runFrom: 8,               // sprints when further than this
  lunge: [6, 15],
  circle: [0.8, 2.4],       // between changes of circling direction
  hold: 0.1,                // a read swing stops its own attack from this long after it began
  dropAfter: 0.12,          // keeps the guard up this long after the blow
  fidget: [0.3, 1.8],       // how long a guard without a reason stays up (past the unit's `fresh` it is only good for breaking)
  heldFor: 0.45,            // a guard up this long counts as held
  retreat: 0.5,             // backs off this long after its own swing, x space
  gun: { stow: 4.6, draw: 8, keep: 14, rest: 16, strafe: 0.6 },   // a Deadeye: puts the gun away when the foe is this near, takes it out when this far, gives ground within `keep`, stands for Dead Rest beyond `rest`
};
