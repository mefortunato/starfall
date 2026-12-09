// Numbers, records and texts of hired workers (N.6b, DESIGN §17.7 proposal item 3). The commander spends flux to hire Haulers at
// the stronghold (a cap per team, no upkeep). A worker is a match entity ('h<n>') with a small state machine (WORKER_STATES):
// it gathers ore at a seam, walks it home, flees to the stronghold when hurt, and obeys the commander's orders. Build and repair
// (N6c) work construction sites and damaged structures (construction-data.js has the rates and ranges). Logic: systems/workers.js (match.workers); client half client/src/systems/workers.js;
// the AI commander's hiring is in commander.js (BOT_WORKERS here). Nothing random: the only rolls are seeded (mulberry32).

/** Match option `settings.workers` (default on). Workers also need `settings.economy` 'gathered' (they work seams). */
export const WORKERS_DEFAULT = true;

/** The state codes on the wire (snap.sys.workers rows carry the index) and in the AI. */
export const WORKER_STATES = ['idle', 'goto', 'gather', 'deliver', 'flee', 'build', 'repair'];
export const WS = Object.fromEntries(WORKER_STATES.map((s, i) => [s.toUpperCase(), i]));

/** The commander's orders (the `wcmd` message `k`). 'auto' clears any order: idle workers gather by themselves again. */
export const WORKER_ORDERS = ['auto', 'gather', 'goto', 'return', 'hold', 'follow', 'build', 'repair']; // build / repair (N.6c) take a structure id `sid`

export const WORKERS = {
  hauler: {
    name: 'Hauler', blurb: 'Hires on at the stronghold. Gathers ore on its own, carries it home, runs when hurt.',
    cost: 90,            // flux per hire (no upkeep)
    hp: 150, defense: 0,
    speed: 6.4,          // m/s on foot (a soldier jogs at 8.5, sprints 13: a hauler is never faster than the people who guard it)
    radius: 0.55, height: 1.5, step: 0.8,
    carry: 80,           // flux-worth of ore per trip
    gatherCast: 5,       // s at a seam per gather (a soldier needs 4)
    gatherRange: 4,      // m from the seam's centre
    buildRate: 1,        // N6c: progress per second per 1/buildTime of a site (1 = a structure's `time` seconds alone; construction-data.js)
    repairRate: 1,       // N6c: x CONSTRUCTION.repair.frac of a structure's max hp per second
  },
};
export const WORKER_KINDS = Object.keys(WORKERS);
export const DEFAULT_KIND = 'hauler';

export const WORKER_SYSTEM = {
  cap: 6,                // living workers per team
  hireCooldown: 2.5,     // s between two hires of one team
  spawnOffset: 3.5,      // m beyond the stronghold's edge where a hire appears (turned by its number so they do not stack)
  thinkEvery: 0.3,       // s between decisions of one worker (staggered)
  accel: 9, turn: 10,    // velocity and yaw smoothing (1/s)
  arenaMargin: 40,       // m kept from the arena edge
  arrive: 2.5,           // m: a goto order is done this close to its point
  directRange: 30,       // m: farther than this a worker follows a nav flow field, closer it steers straight
  navSnap: 20,           // m: flow-field goals snap to this grid (shared fields: every seam is one goal)
  stuckTime: 3.5,        // s without progress while moving before a worker re-plans (a second time it sidesteps)
  homeOffset: 4,         // m beyond the stronghold's edge a delivering worker walks to (inside ECONOMY.deliver.range)
  followDist: 5,         // m from the soldier a following worker keeps
  followCatchUp: 1.25,   // speed multiplier while a follower is far behind
  followCatchUpDist: 16,
  seamQueue: 3,          // workers on one seam at once (more pick the next seam)
  // The flee reflex: any hit from an enemy sends the worker to the stronghold at once, faster; it comes back when it has been
  // left alone for `calm` s with no enemy soldier or Vey within `safe` m. Its order is kept (auto-gather picks a seam that is safe).
  flee: { speedMul: 1.2, calm: 4, safe: 30, minTime: 3 },
  // Auto-gather: the nearest seam on the own side of the kinds listed that has `minStock` and no enemy within `safe` m.
  // maxDist: the loaded walk from the seam to the nearest drop-off (stronghold or depot, N6d); tripWeight: how much that walk counts
  // against the walk to the seam when choosing one (a depot beside a flank seam makes it the better pick).
  auto: { kinds: ['safe', 'flank'], safe: 38, minStock: 20, maxDist: 260, recheck: 2, tripWeight: 0.5 },
  // Aliens in reach of a worker hit it (the alien brain only knows soldiers and structures): a melee alien at its feet, a spitter at range.
  alien: { dmgMul: 0.8, spitRange: 18, contactEvery: 0.25, reach: 0.5 },
  snapshotRange: 240,    // m: enemy workers farther than this from a soldier are left out of its snapshot (commanders get all they see)
  hpEvery: 0.5,          // s between hp updates of one worker to its team
  hurtAnim: 0.3,
  killCredits: 15,       // credits to a soldier who kills an enemy worker (never to a commander)
};

/** The AI commander's hiring (shared/game/commander.js): before construction sites exist it keeps this many workers gathering. */
export const BOT_WORKERS = {
  target: 2,             // workers it keeps alive (gathering only)
  targetSites: 3,        // N6c: with construction sites on it keeps this many (they are its builders too)
  afterStep: 2,          // build-order steps done before the first hire (the first extractor and sentry come first)
  reserve: 30,           // flux it leaves after a hire
  minSeamStock: 80,      // an own seam with this much stock must exist
  think: 3,              // s between its hiring checks
  rehireDelay: 8,        // s after a loss before it hires a replacement
};

export const WORKER_TEXT = {
  off: 'Workers are not available in this match',
  noBase: 'Your stronghold is not standing',
  cap: (n) => `You already employ ${n} workers`,
  poor: (n) => `Not enough flux: a hire costs ${n}`,
  wait: 'The stronghold is still processing the last hire',
  unknown: 'Unknown order',
  noSeam: 'No ore seam there',
  noSite: 'Nothing to build or repair there',
  noSoldier: 'No soldier to follow',
  none: 'Select workers first',
  hired: (name) => `${name} hired`,
  lost: (name) => `A ${name} was killed`,
  states: ['Idle', 'Moving', 'Gathering', 'Delivering', 'Fleeing', 'Building', 'Repairing'],
  orders: { auto: 'Auto', gather: 'Gather', goto: 'Move', return: 'Return', hold: 'Hold', follow: 'Follow' },
};
