// Numbers and texts of vision and the fog of war (B.1, DESIGN §17.13; pure rules: vision.js, system: systems/vision.js).
// Every tunable lives here: what each kind of source reveals, the Scout Beacon item (price, carry, channel, hp, limits,
// expiry, how the enemy finds one), how long a fight reveals its fighters, and the bots' trivial default use.

export const VISION = {
  enabled: true,               // the data flag: false = everyone sees everything (as before B.1). A match may also pass settings.vision
  sandbox: true,               // THE ONE SWITCH for solo vs AI (settings.sandbox): true = the fog is on there too (U.4); false = a fully
                               // visible solo map (tests and tools that need one). settings.vision (true / false) overrides it for one match
  refresh: 0.25,               // s between the system's reveal passes (known structures and aliens, deferred events, beacon detection)

  // What a team sees without any beacon: radii in metres around each living source (flat distance).
  radius: {
    soldier: 80,               // each living soldier of the team (about a carbine's reach plus a margin)
    pet: 40,                   // each living pet of the team
    structure: 50,             // any own structure (placed, building or complete) not listed below
    turretMargin: 15,          // a turret sees its range plus this
    stronghold: 140,           // the stronghold sees well past its territory (75 m), so the base is never blind
    relay: 70,                 // the Field Relay (structure type `beacon`, a forward spawn)
  },
  // A structure counts as seen when the edge of its placement radius is in vision (pad = its radius).
  structurePad: true,

  // Fighting gives you away: an attacker (soldier, pet or turret) is revealed to its victim's team, and the victim to the
  // attacker's team, for this long after each attack (hit or miss), wherever they are.
  revealOnAttack: 3,

  // U.4 Exploration: what a team knows of the map. A location (a Brood camp, an alien nest, a Control Field, an abandoned
  // outpost, an ore seam, a flux well, an enemy structure or the enemy stronghold) is DISCOVERED the first time the team has it
  // in vision (the radii above; location centre within the source radius plus the location's pad) and then stays a remembered
  // mark: dimmed, with no live state (no hp, holder, alive or cleared, no moving dots). The live layer shows only inside
  // current vision. Own structures and the own base area are known from the first pass (the stronghold sees 140 m).
  discover: {
    enabled: true,             // false = every location is known from the start (as before U.4)
    knownEnemyStronghold: false, // true = the enemy stronghold is on the map from the start (the old behaviour)
    // m added to a location's own radius (nest, field zone, outpost: from the map) when asking whether it is in vision.
    pad: { well: 6, seam: 6, camp: 10, nest: 0, field: 0, outpost: 0 },
    // The explored shade: the map is cut into square cells of this many metres; a cell is explored once its centre has been in
    // the team's vision. The server sends the explored cells (welcome: one hex string; later: new cell numbers in `disc`).
    cell: 30,
  },
};

/** The Scout Beacon: a small, hard-to-see spike a soldier plants to give the team vision. */
export const SCOUT = {
  // Buying: at the stronghold services (at once) or by ticking it in the loadout window (bought at the next spawn).
  cost: 35,                    // credits per charge
  carry: 2,                    // charges carried at most; carried charges are lost on death (placed beacons stay)
  req: [],                     // tech the team needs: none, vision is basic

  // Planting (the action item.scout): a short channel, broken by damage (a cancelled channel keeps the charge).
  channel: 1.2,                // s
  placeRange: 3,               // m: a ground point must be this close to the soldier (none = at their feet)
  moveSlack: 2,                // m: at the end of the channel the soldier may have drifted this far from a chosen point
  spacing: 18,                 // m: no closer than this to another beacon of the same team
  edge: 30,                    // m: not within this of the arena's edge
  cooldown: 2,                 // s between two plantings

  // The beacon in the world.
  hp: 60,                      // a few hits from any weapon; splash hurts it too
  killCredits: 15,             // credits to the soldier who destroys an enemy beacon
  radius: 0.35, height: 0.9,   // its body (the target cylinder)
  reveal: 90,                  // m of vision it gives its team
  life: 300,                   // s until it burns out (0 = never)
  perSoldier: 2,               // planted beacons per soldier: planting another replaces that soldier's oldest
  perTeam: 8,                  // planted beacons per team: planting past it is refused
  keepOnLeave: false,          // false: a leaver's beacons go with them

  // How the enemy finds it (low signature): any living enemy soldier within `near` m sees it; within `sight` m it needs a
  // clear line from the eye to the beacon's top (terrain, structures and other solids hide it); an enemy turret within its
  // range with a clear line sees it too. Once seen it stays known to that team for `hold` s after the last sighting.
  detect: { near: 14, sight: 32, turrets: true, hold: 4, eye: 1.6 },

  // Bots' trivial default (B.1; the real plan is B.3): buy charges at spawn with spare credits, plant one when out in the
  // field between `min` and `max` m from the own stronghold on the way to the enemy, if no own beacon is within `spacing`.
  bot: { reserve: 250, buy: 1, min: 110, max: 260, think: 1.5, hunt: 40 },  // hunt: m within which a bot shoots a found enemy beacon
};

export const SCOUT_ID = 'item.scout';

/** The action record (shared with the client action bar). kind 'perk' = available only through a provider (while a charge is carried). */
export const ACTION_LIST = [{
  id: SCOUT_ID, name: 'Scout Beacon', kind: 'perk', icon: 'scout', target: 'ground', targetOptional: true, range: SCOUT.placeRange,
  gcd: false, cooldown: SCOUT.cooldown, cast: SCOUT.channel, castBreak: 'damage',
  desc: `Plant a hidden beacon (${SCOUT.channel} s) that shows your team everything within ${SCOUT.reveal} m. Enemies find it only up close or in plain sight, and can destroy it.`,
}];

export const SCOUT_TEXT = {
  none: 'You are not carrying a Scout Beacon',
  over: 'The match is over',
  dead: 'Only living soldiers can plant a beacon',
  water: 'Cannot plant a beacon in water',
  blocked: 'No room for a beacon there',
  edge: 'Too close to the edge of the map',
  far: 'Too far from where you started planting',
  spacing: 'Another of your team\'s beacons is too close',
  team: `Your team already has ${SCOUT.perTeam} beacons`,
  owned: `You already carry ${SCOUT.carry} Scout Beacons`,
  credits: (c) => `Not enough credits: a Scout Beacon costs ¤ ${c}`,
  tech: 'Your team cannot build Scout Beacons yet',
  services: 'Buy Scout Beacons at your stronghold',
  lost: { destroyed: 'Your Scout Beacon was destroyed', expired: 'Your Scout Beacon burned out', replaced: '' },
};
