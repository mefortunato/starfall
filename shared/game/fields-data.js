// Control Fields (DESIGN §8, roadmap Phase 3): every tunable number for the fields on the map (P3.1, shared/game/fields-map.js)
// and their capture windows (P3.2, shared/game/systems/fields.js). Client halves read the same data.
//
// A field is a 20 m capture zone around an indestructible Control Tower, with 3 building pads (outposts, P3.3). Fields
// come in mirrored pairs (a site and its point reflection through the centre) plus the centre field, so neither team gains:
// the centre field, a flank pair and, on a 5-field map, a home pair near the strongholds. Fields change hands only during
// windows: an opening window for every field at 3:00, then one field every 3 minutes, announced 30 s ahead.

export const FIELDS = {
  seedSalt: 0xf1e1d5,              // XOR-ed into the map seed for the layout stream (a stream of its own: wells, nests and outposts never move)
  fiveChance: 0.5,                 // chance a seeded map has 5 fields instead of 3 (match setting `fields` = 3 | 5 forces it)
  zoneRadius: 20,                  // m: the capture zone around the tower
  tower: { radius: 1.7, height: 13, nav: true }, // the solid base (m) and the beam column; the tower cannot be destroyed
  pads: { count: 3, ring: 12, radius: 3.6 },      // pad centres sit on a ring inside the zone; radius = footprint (P3.3 places buildings)
  // Clearing added to map.flats for each field (the zone and its pads stand on level ground).
  flat: { radius: 25, blend: 18, minAboveSea: 1.5, maxGround: 30 },
  // Layout points for team 0's half in the map's (u, v) frame (u < 0 is team 0's side); the mirror is the other team's.
  // The centre field has no mirror: it sits on the centre line (u = 0, equally far from both bases), on the side the seed picks.
  centre: { u: 0, v: 95 },
  flank: [-95, 105],
  home: [-195, -35],
  jitter: { u: 10, v: 10 },
  names: { centre: 'Zenith Reach', flank: ['Cairn Reach', 'Spire Reach'], home: ['Ember Reach', 'Tide Reach'] }, // flank/home: [team 0's, team 1's]
  types: ['flux', 'forward', 'salvage', 'hive', 'uplink'], // DESIGN §8.4; each pair shares one, the centre's is random (distinct while there are enough)
  // Placement limits (metres) to the centre of the field.
  place: {
    baseMin: 120,        // from a stronghold (territory is 75; the base's own clearing is 95 + 70 blend)
    wellMin: 50,
    nestMin: 65,
    supplyMin: 40,
    outpostMin: 62,      // from an abandoned outpost's centre (its clearing is 21 + 24 blend)
    fieldMin: 90,        // between fields
    edgeMargin: 80,      // from the arena edge
    maxSlope: 11,        // height spread over the zone
    step: 6, maxRadius: 100, axisRadius: 170, angles: 16,
  },
};

// Capture windows (DESIGN §8.2). Times in seconds of match time.
export const WINDOWS = {
  openingAt: 180,                  // the opening window: every field can be claimed
  openingSeconds: 90,
  every: 180,                      // then one field window this often (the first one `every` s after the opening window starts)
  centreEvery: 2,                  // every n-th field window opens the centre field, equally far from both bases (0: it waits its turn)
  announce: 30,                    // a field window is announced this many seconds before it opens
  openingAnnounce: 90,             // the opening window is announced this long before (the whole map is fresh and far from the bases)
  seconds: 90,                     // a field window's length
  extendMax: 30,                   // a contested field's window stays open up to this long past its end, while it stays contested
  // Capture time by soldiers of one team in the zone (index = min(n, length) - 1): more soldiers than the last entry do not speed it up.
  captureSeconds: [40, 28, 22],
  idleDecay: 1 / 120,              // progress lost per second while the zone is empty (a full bar empties in 120 s)
  holderBack: 1.5,                 // the holder standing alone in the zone undoes progress this many times as fast as it was made
  captureCredits: 120,             // credits to each soldier of the team in the zone when it flips a field
  tick: 0.25,                      // s between zone checks (progress integrates the real elapsed time)
};

// Outposts on the pads (DESIGN §8.3, P3.3). The holder of a field builds on its 3 pads; the pad structures collapse when the field flips.
// A click within `snap` m of a pad's centre snaps onto it (pads are 3.6 m across); everything else inside a field's zone (grown by
// `keepOut`) refuses buildings. The Vault Uplink of §8.3 is the Vault (P4.1) and is listed here too.
export const OUTPOSTS = {
  types: ['sentry', 'cannon', 'wall', 'pylon', 'beacon', 'vault'], // Sentry Turret, Bastion Cannon, Barrier Wall, Shield Pylon, Field Relay (spawn), Vault (P4.1; one per team, rules.js `unique`)
  maxPerField: { beacon: 1, vault: 1 },      // a field takes at most one relay; each pad holds one structure
  snap: 6,                         // m from a pad centre
  keepOut: 6,                      // m beyond the zone ring where plain buildings are refused
  forwardRelaySeconds: 5,          // a relay on a Forward field builds in this long
  // When a field flips, each structure that collapses pays one capturer MATCH.structureKillCredits (they take turns).
  // The AI commander (commander.js buildOutpost): builds on the pads of fields its team holds, once its opening is under way.
  ai: {
    minStep: 8,                    // build-order steps done before it spends flux on pads
    reserve: 40,                   // flux kept back on top of the structure's cost
    order: ['sentry', 'beacon', 'cannon', 'sentry', 'pylon', 'wall'], // what goes on a field's pads, in turn (a type it cannot afford yet waits)
    perField: 3,
    every: 25,                     // s between two builds on one field (a field under attack does not eat the whole treasury)
    think: 2.4,                    // s between looks
    // P3.6: cap and rebuild rules, so a field under attack does not eat the treasury (one run saw 22 pad structures built by one team).
    maxLive: 6,                    // pad structures of the team standing on all its fields at once
    perHold: 4,                    // builds on one field while the team holds it (rebuilds count; a new hold starts afresh)
    rebuildDelay: 60,              // s after a pad structure of the team on that field was lost before it builds there again
    hitAge: 12,                    // s: no build on a field whose pad structures were hit this lately (it is under attack)
    foeNear: 45, foeAge: 12,       // m, s: nor while an enemy soldier was seen this near the field this lately
  },
  text: {
    notHeld: 'Hold this field to build on its pads',
    taken: 'This pad is taken',
    keepOut: 'Only the pads accept buildings at a field',
    type: 'Pads take turrets, walls, pylons and relays',
    limit: (n) => `A field takes ${n} of those`,
    collapsed: (name) => `${name}: your outpost collapsed.`,
  },
};

// Field-type bonuses while held (DESIGN §8.4) and holding several fields (§8.5). Each field's bonus is multiplied by the
// diminishing-returns weight of its place in the team's list of held fields (the field held longest first): 100%, 100%, 80%, 60%, 50%.
export const BONUSES = {
  returns: [1, 1, 0.8, 0.6, 0.5],
  flux: { perSecond: 1.2 },                 // team flux per second
  forward: { respawn: -2 },                 // seconds off the team's respawn delay (the match keeps at least 1 s)
  salvage: { lootChance: 0.15, cache: { items: 2, tierWeights: [0, 60, 40, 0, 0], ttl: 240 } }, // x(1 + this) kill-drop chance; a Tier 2-3 cache at capture
  hive: { alienXp: 0.4 },                   // alien XP x(1 + this); DESIGN's "nests within 60 m regrow slower" waits for nests on fields (they keep 65 m away)
  uplink: { reveal: 50, powerCooldown: -0.15 }, // enemies within `reveal` m of any held field are seen by the team; power cooldowns x(1 + this)
  tick: 0.25,                               // s between recomputations
};

// Bulwark (DESIGN §8.5): strongholds take less damage, and holding fields wears it down. `stages` multiply the reduction by how much of the map
// the enemy holds: a majority (3 of 5, 2 of 3) halves it, every field strips it. Stronghold hp is rebalanced by hpMul so a default
// match keeps its length. Fields off: no Bulwark and the old hp.
export const BULWARK = {
  reduction: 0.3,
  stages: { majority: 0.5, all: 0 },
  hpMul: 0.75,                              // stronghold max hp x this when fields are on (5500 -> 4125): a Bulwark stronghold lasts 1.07x as long as before, a stripped one 0.75x. Sim seeds 7 / 11: 21.4 / 24.4 min
};

// Dominance, bounties and caches (DESIGN §8.5, §8.6).
export const DOMINANCE = {
  every: 10,                                // each held field adds 1 dominance this often (seconds per point)
  cacheEvery: 30,                           // a supply cache per this much dominance, on one of the team's held fields
  cache: { items: 2, tierWeights: [40, 40, 20, 0, 0], ttl: 240, offset: 6, note: (name) => `A supply cache dropped at ${name}.` },
  bounty: { creditsMul: 0.5, alienXp: 200 }, // a flip of a field held by the team ahead in dominance: +50% capture credits, +200 alien XP
};

// The AI commander's planning around Control Fields (P3.6, ../commander-fields.js). It works under the fog: what it knows of the enemy near a
// field is what its team saw (ai-vision.js intelOf) plus what everyone is told (owners, windows, the zone counts of open windows).
export const FIELD_PLAN = {
  think: 2,                        // s between looks
  // What a field is worth to take or keep, by type (the bonus of DESIGN §8.4 as the AI sees it).
  value: { flux: 1, forward: 0.85, uplink: 0.7, salvage: 0.6, hive: 0.45 },
  majority: 0.8,                   // taking it gives the team a majority (an extra perk card, the enemy's Bulwark halved)
  all: 1.2,                        // taking it gives the team every field (strips the enemy's Bulwark)
  breakMajority: 0.5,              // taking it from the enemy ends the enemy's majority
  bounty: 0.3,                     // its holder is ahead in dominance (the flip pays a bounty)
  keep: 0.7,                       // defending it: losing it would cost the team its majority (x2 for all fields)
  none: 0.4,                       // the team holds no field yet (any first field is worth more)
  distPer: 0.0015,                 // per m from the own stronghold, subtracted
  near: 45,                        // m from the field's centre where remembered enemy soldiers and turrets count
  foeAge: 15,                      // s: an enemy soldier seen this lately counts (the memory keeps them 20 s)
  foePer: 0.15,                    // attack: per enemy soldier remembered near it, subtracted; defend: per one, added (it is under threat)
  turretPer: 0.25,                 // attack: per remembered enemy turret on its pads, subtracted
  defendCalm: 0.5,                 // defend with no enemy seen near or in the zone: the score is this share (a quiet hold needs few)
  commit: 0.9,                     // the main wave goes to a window that scores at least this (below: only the bot share)...
  commitHold: 0.3,                 // ...and stays committed while it scores at least commit - this (one enemy seen does not call it off)
  boost: 0.2,                      // the chosen window's share of the team's bots grows by this (bot-fields.js planFields)...
  boostMin: 0.3,                   // ...when it scores at least this
  commitShare: 0.8,                // a committed wave's window, once open: this share of the team's bots hold spots in the zone (spread out)
  prepare: 100,                    // s before a window opens the AI starts planning for it (it predicts the field before the announcement)
  pace: 4.2,                       // m/s: the wave's travel estimate
  lead: 12,                        // s: the wave aims to stand at the staging point this long before the window opens
  stage: 38,                       // m short of the field (toward the own stronghold) the wave stages before the window opens
  lateGame: false,                 // plan around fields in the late game (Hive Surge) too (false: no ops, guards or boosts then)
  maxCommitShare: 0.45,            // the main wave goes to fields at most this share of the match time since the opening window
  // Orbital strikes and Nano Surges on a contested field (a window the wave is committed to).
  strike: { minFoes: 2, turret: true, reserve: 120, reach: 12 }, // enemy soldiers seen within the strike radius of one spot, or a seen enemy pad turret; flux kept; m past the zone
  surge: { minAllies: 2, hurt: 0.6, reserve: 80 },              // own soldiers in the zone below this hp share
  // A small guard for a held field outside its window (pad structures under attack, or enemy soldiers seen at it).
  // Sent when a pad structure there was hit within hitAge s, or minFoes enemy soldiers were seen at it; ends after calm s without either.
  guard: { size: 2, sizeMax: 3, minPads: 1, minFoes: 2, hitAge: 10, calm: 20, max: 90, maxDist: 420 },
};
