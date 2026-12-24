// The Warband (DESIGN §17.21): the few combat units a commander trains at the Machine Works and controls directly. Soldiers stay the
// main force: a supply cap keeps the band small, and no unit takes ground or finishes a base alone. Each has one job:
//   skimmer  fast and frail: scouting, hunting enemy Haulers, spotting for crawlers
//   warden   the escort: guards Haulers, outposts and crawlers, and soaks hits
//   crawler  slow artillery: outranges every turret but hits only structures its team can see, and is helpless up close
// Logic: systems/warband.js (match.warband). Nothing random.

export const WARBAND = {
  skimmer: {
    names: ['Skimmer', 'Scrap Hornet'], cost: 70, time: 10, supply: 1, hp: 140, defense: 0, speed: 12.5, radius: 0.7, height: 1.4, step: 0.9,
    sight: 78, range: 17, dmg: 5, every: 0.6, workerMul: 1.4, structMul: 0.15,
    blurb: 'Fast scout. Sees far, hunts enemy Haulers, spots for crawlers. Dies to anything that hits it.',
  },
  warden: {
    names: ['Warden', 'Junk Brute'], cost: 130, time: 16, supply: 2, hp: 620, defense: 0, speed: 7, radius: 1.0, height: 2.4, step: 0.9,
    sight: 42, range: 20, dmg: 12, every: 0.8, workerMul: 1, structMul: 0.4,
    blurb: 'Escort. Guards Haulers, outposts and crawlers and draws fire.',
  },
  crawler: {
    names: ['Siege Crawler', 'Wreck Crawler'], cost: 280, time: 28, supply: 3, req: ['siege'], hp: 950, defense: 0, speed: 3.8, radius: 1.7, height: 2.6, step: 0.9,
    sight: 34, range: 78, minRange: 20, dmg: 120, every: 5, flight: 1.6, structuresOnly: true, structMul: 1, workerMul: 0,
    blurb: 'Artillery. 78 m reach, structures only, and only what your team can see. Escort it.',
  },
};
export const WARBAND_KINDS = Object.keys(WARBAND);
export const WARBAND_STATES = ['idle', 'moving', 'fighting', 'waiting'];
export const BS = { IDLE: 0, MOVING: 1, FIGHTING: 2, WAITING: 3 };
/** The commander's orders (`wbc` message `k`). advance: go there and fight on the way; move: go there, whatever happens. */
export const WARBAND_ORDERS = ['advance', 'move', 'attack', 'escort', 'hold'];

/** Supply: what the band may hold. Outposts are the main source, so holding ground makes the army. */
export const SUPPLY = {
  base: 2, works: 2, worksMax: 2,   // from Machine Works count up to worksMax of them
  relay: 1,                          // per finished relay (a Forward Base adds UPGRADES.beacon.fx.supply)
  field: 1,                          // per Control Field held
  cap: 16,
};

export const WARBAND_SYSTEM = {
  thinkEvery: 0.3, accel: 8, turn: 8, arenaMargin: 40, arrive: 3, directRange: 28, lineStep: 4, navSnap: 20, stuckTime: 3, worldGap: 0.4,
  spawnOffset: 3,        // m beyond the works' edge
  aggro: 1.25,           // x its range: enemies this near are fought by an idle, holding or advancing unit
  leash: 26,             // m from where an idle or escorting unit stands guard before it turns back
  escortDist: 6, escortCatchUp: 1.3, escortCatchUpDist: 18,
  spread: 3.2,           // m between units sent to one point (rings around it)
  separate: 0.6,         // how hard units push each other apart
  retarget: 0.6,         // s between target choices of one unit
  alien: { dmgMul: 0.8, contactEvery: 0.25, reach: 0.6, spitRange: 18 },
  alienDamage: 1,
  snapshotRange: 260, hpEvery: 0.4,
  killCredits: 25,       // to a soldier who destroys a unit
  killFlux: 8,           // to the team whose unit kills a soldier
  alertEvery: 12,        // s between "under attack" alerts to a commander
};

export const WARBAND_TEXT = {
  off: 'Warband units are not available in this match',
  none: 'Select units first',
  unknown: 'Unknown order',
  noTarget: 'Nothing to attack there',
  structuresOnly: 'Siege Crawlers can only shell structures',
  hit: (name) => `${name} under attack`,
  lost: (name) => `${name} destroyed`,
  states: ['Holding', 'Moving', 'Fighting', 'Waiting for sight'],
};
