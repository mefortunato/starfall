// Numbers, records and texts of construction sites (N.6c, DESIGN §17.7 proposal item 4). Placing a
// structure spends its flux up front and creates a *site*: an unfinished structure (progress < 1) that only advances while builders
// work on it. Workers build (their `buildRate` in workers-data.js), a soldier holding the Build action builds at half rate, more
// builders are faster with diminishing returns past `full`. Workers also repair damaged structures. A stalled site (no builder) shows
// in the client and the commander may cancel it for a 50% refund. Logic: systems/construction.js (match.construction) and
// construction.js (pure rules); the workers' build/repair states are in systems/workers.js; the AI commander's planner is in
// commander.js (BOT_SITES below); bots help in bot-build.js (BOT_BUILD below). Nothing random.
//
// One construction mode (C.1, owner decision): structures are always sites; the stronghold and the outposts the map spawns are
// never sites. No option selects instant building.

export const CONSTRUCTION = {
  // ---- Builders. A builder works on a site while within `range` m of the structure's edge. A site's speed is `sum of builder
  // rates / buildTime` (progress per second): one worker (rate 1) takes a structure's `time` seconds, as the automatic build did.
  rate: { worker: 'buildRate', soldier: 0.5, mender: 0.5 }, // worker: read from workers-data.js (WORKERS[kind].buildRate); soldier: a flat rate
  // N6d: a Nano Mender beam (or a mending action) on a site makes its holder a builder at rate.mender for `window` s after each hit, so it
  // counts with the other builders (diminishing returns) instead of adding progress on its own.
  mender: { window: 1.2 },
  range: 5,                // m from the structure's edge a builder may be (workers walk to `standAt` m)
  standAt: 2.6,            // m from the edge a worker walks to
  diminish: { full: 3, extra: 0.55, max: 6 }, // the first `full` builders count fully, each further one `extra`, at most `max` count at all
  // ---- Repair: hp per second = repairFrac x maxHp x (diminished sum of builders' repairRate).
  // A soldier holding the Repair action works like one worker (`soldier`), at the same price.
  repair: { frac: 0.012, below: 0.995, fluxPerHp: 0.02, soldier: 1 }, // N6d: repairs cost the team fluxPerHp flux per hp restored (1000 hp = 20 flux); no flux, no repair
  // ---- Sites.
  refund: 0.5,             // share of the price paid back when a site is cancelled (demolish message)
  startHp: 0.3,            // share of its max hp a new site starts with (it rises to full with the progress; the automatic build starts at 10%)
  stallAfter: 3,           // s with no builder before a site counts as stalled ("needs a builder")
  sync: { every: 0.5 },    // s between `site` updates of one site to its team (only when its builder count or stalled flag changed)
  // ---- The opening base is pre-built (complete, paid for) so a match starts playable: the AI's first two build steps are these.
  opening: ['extractor', 'sentry'],
  // ---- Workers helping by themselves (workers.js): an idle worker walks to the nearest own site that needs builders.
  auto: { maxDist: 220, safe: 30, maxBuilders: 4, recheck: 1.5, repair: true, repairBelow: 0.85, repairWorkers: 1 }, // repair: idle workers also repair structures below repairBelow of their hp, one worker each
  // ---- The Build action (a soldier holds use at a site: cast again while the key stays down).
  action: { cast: 2.5, castBreak: 'both', range: 5 },   // the Repair action, beside a damaged finished structure, is held the same way
  credit: 1,               // s between a soldier's repair reports (contribution, feats, perk XP: the same as the Nano Mender's)
  tap: 0.25,               // s: where E also opens something (the stronghold's services, a relay's map), a shorter press opens it and a longer one repairs
  fx: { color: '#ffcf5a', stalled: '#ff8a5a', barWidth: 5.5 },
};

export const BUILD_ID = 'item.build', REPAIR_ID = 'item.repair';

/** The Build and Repair action records (the action bar reads ACTION_LIST). kind 'perk' = only through the system's provider (near an own site or a damaged own structure). */
export const ACTION_LIST = [{
  id: BUILD_ID, name: 'Build', kind: 'perk', icon: 'build', target: 'self', gcd: false, cooldown: 0,
  cast: CONSTRUCTION.action.cast, castBreak: CONSTRUCTION.action.castBreak,
  desc: `Stand at your team's unfinished structure and hold the key to help build it. A soldier builds at ${Math.round(CONSTRUCTION.rate.soldier * 100)}% of a worker's rate; being hit or moving stops it.`,
}, {
  id: REPAIR_ID, name: 'Repair', kind: 'perk', icon: 'repair', target: 'self', gcd: false, cooldown: 0,
  cast: CONSTRUCTION.action.cast, castBreak: CONSTRUCTION.action.castBreak,
  desc: `Stand at your team's damaged building and hold the key to repair it, as fast as a Hauler: ${+(CONSTRUCTION.repair.frac * CONSTRUCTION.repair.soldier * 100).toFixed(1)}% of its health a second. Costs the team 1 flux per ${Math.round(1 / CONSTRUCTION.repair.fluxPerHp)} health; being hit or moving stops it.`,
}];

/** The AI commander's planner for sites (commander.js). */
export const BOT_SITES = {
  think: 2,                // s between its builder assignments
  perWorker: 1,            // open sites it allows per living worker (it waits on its builders before queueing more) ...
  openMin: 1, openMax: 4,  // ... within these bounds (with no worker alive nothing new is queued until a hire)
  buildersPerSite: 2,      // workers it orders to one site (diminishing returns past 3)
  repairBelow: 0.7,        // hp share below which it sends a worker to repair a finished structure
  repairWorkers: 1,
  cancelAfter: 120,        // s a site has had no builder, with no worker alive and no flux to hire one, before it cancels it
  keepGather: 1,           // workers it keeps gathering (an explicit gather order, so they do not auto-help) while it has at least ...
  gatherMinWorkers: 3,     // ... this many alive and the team's flux is below ...
  gatherBelowFlux: 500,    // ... this much (a rich team puts everyone on its sites)
  avoidFor: 150,           // s it stays away from the spot of a site that was destroyed before it was finished
  avoidRadius: 30,         // m
  stallBoost: 40,          // s a site has stood stalled: the planner stops queueing anything else until it is staffed
};

/** Bots helping to build (bot-build.js): who volunteers is a fixed roll on the bot id against these weights (like gathering). */
export const BOT_BUILD = {
  minTime: 45,             // s of match time before any bot helps
  maxPerTeam: 2,           // bots on a build job at once
  maxPerSite: 2,
  roleWeight: { support: 0.3, healer: 0.15, pet: 0.15, damage: 0.05, tank: 0.12 },
  styleWeight: { sapper: 0.35, medic: 0.1, marksman: 0.04, rifleman: 0.03, breacher: 0.06 },
  needStall: 12,           // s a site must have stood with no worker before bots help (workers come first)
  repairBelow: 0.7,        // hp share under which a finished structure nobody repairs is a job too (sites come first) ...
  repairFlux: 60,          // ... while the team has at least this much flux
  maxDist: 150,            // m: the site may not be farther than this from the bot
  safe: 38,                // m: no enemy within this of the site
  minHp: 0.5,              // hp share to start a job
  cooldown: 30,            // s between a bot's jobs
  checkEvery: 3,           // s between a bot's start checks
  giveUp: 60,              // s a job may last
  stand: 3,                // m from the structure's edge a bot walks to
};

export const CONSTRUCTION_TEXT = {
  off: 'Construction sites are not used in this match',
  far: 'Move to an unfinished structure of your team to build',
  over: 'The match is over',
  site: (name) => `${name}: site started, it needs a builder`,
  stalled: 'Needs a builder',
  building: (n) => (n === 1 ? '1 builder' : `${n} builders`),
  cancelled: (name, n) => `${name} cancelled: ${n} flux refunded`,
  noSite: 'No unfinished structure of yours there',
  noRepair: 'That structure is not damaged',
  noRepairFlux: 'Repairs need flux',
  noWorkers: 'This site needs a builder: hire a worker (B) or build it yourself as a soldier (hold E)',
  prompt: 'Build',
  repair: 'Repair',
  repairCost: (n) => `${n} flux`,
  cancelHint: 'Delete cancels a site (50% refund)',
  breaks: { damage: 'Building interrupted: you were hit', move: 'Building interrupted: you moved', cancel: 'Building stopped', dead: '', weapon: 'Building interrupted' },
};
