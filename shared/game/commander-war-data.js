// How the AI commander uses production, the Warband, starfalls, assaults and the late powers (commander-war.js, DESIGN §17.21). Numbers only.

export const WAR = {
  think: 2,               // s between decisions
  reserve: 40,            // flux it keeps after paying for a job
  saveMax: 40,            // s it holds the build order back for one job at most, then lets it build again (a plan entry's `save` overrides it)
  saveRest: 30,           // s before it may hold it back for the next one
  // The job plan, in order. step: build-order steps done; time: match seconds; n: how many units of the kind to keep alive.
  plan: [
    { job: 'train.skimmer', step: 5, n: 1 },
    // Stronghold II and III come before what follows them in the plan: the commander saves for them (longer than for a unit).
    { job: 'tech.hold2', step: 5, time: 240, save: 120 },
    { job: 'tech.hold3', step: 11, time: 600, save: 120 },
    { job: 'tech.cargo', step: 6 },
    { job: 'mk2', type: 'extractor', step: 8, n: 1 },
    { job: 'train.warden', step: 9, n: 1 },
    { job: 'tech.deepbore', step: 11 },
    { job: 'tech.command', step: 13, time: 420 },
    { job: 'mk2', type: 'beacon', step: 13, n: 1 },
    { job: 'doctrine', step: 14 },
    { job: 'train.crawler', step: 14, time: 480, n: 1 },
    { job: 'tech.plating', step: 16 },
    { job: 'train.warden', step: 16, n: 2 },
    { job: 'mk2', type: 'extractor', step: 18, n: 3 },
    { job: 'tech.blackout', step: 18, time: 600 },
    { job: 'train.crawler', step: 18, time: 600, n: 2 },
    { job: 'tech.charges', step: 20, time: 660 },
    { job: 'tech.drills', step: 20 },
    { job: 'train.skimmer', step: 20, n: 2 },
    { job: 'tech.nanites', step: 22 },
    { job: 'tech.optics', step: 22 },
    { job: 'mk2', type: 'sentry', step: 22, n: 2 },
  ],
  doctrines: ['vanguard', 'breach', 'industry'],   // picked by the seed, one per match
  unitLossDelay: 45,      // s after a unit was lost before it trains the next
  hurt: 0.35,             // health share at which a skimmer or warden goes home
  healed: 0.8,
  hunt: 130,              // m: a skimmer goes for a visible enemy Hauler this near
  huntGuard: 62,          // m: it leaves Haulers alone this near a remembered enemy turret or the stronghold
  shy: 30,                // m: an enemy soldier this near sends a skimmer away
  shyStep: 45,            // m it runs
  scoutStand: 72,         // m short of a remembered enemy structure a skimmer looks from: outside cannon range
  repath: 6,              // s between two orders to one unit for the same thing
  homeGuard: 45,          // m in front of the stronghold where idle wardens and crawlers wait
  haulerFar: 70,          // m from home: a Hauler out there gets a warden
  muster: { near: 32, share: 0.5, minGoal: 80, reserve: 40 }, // share of the wave at the outpost before it calls the assault; m from the goal
  blackout: { turrets: 1, near: 95 },   // enemy turrets in the zone it wants, and how close its people must be
  scanEvery: 20,
  starfall: { haulers: 2, keep: 1, lead: 20, maxDist: 330, threat: 34 }, // Haulers sent to a fall, builders it keeps back, s ahead they leave, m from a drop-off, m: enemies this near call it off
};
