// Numbers of the AI under the fog of war (B.3, DESIGN §17.13): the team memory the AI commander and the bots plan from,
// the commander's scouting, and the bots' Scout Beacon play (where to plant, buying, hunting enemy beacons). Rules:
// ai-vision.js; system: systems/ai-vision.js. Everything the AI knows of the enemy comes from its team's vision (the same
// match.vision the people's fog uses) or from this memory of past sightings; the map shape (strongholds, wells, camp and
// nest sites, outposts) is known only once discovered (U.4: the team's discovered set, match.vision.knows).

export const AI_VISION = {
  // ---------------------------------------------------------------- the team memory (one per team)
  memory: {
    refresh: 0.5,              // s between two looks at what the team sees
    // s after the last sighting until the confidence in a memory is 0 (it falls linearly). Soldiers and beacons are
    // forgotten then; a structure stays as a ghost until its spot is seen again (it cannot walk away), only less trusted.
    decay: { soldier: 20, structure: 240, beacon: 45, camp: 240 },
    campMobs: 6,               // mobs a camp never seen is assumed to hold
    look: 10,                  // m: a remembered spot counts as looked at when this much around it is in vision
  },

  // ---------------------------------------------------------------- the AI commander
  commander: {
    targetConf: 0.05,          // a remembered outpost is a wave target down to this confidence (the stronghold always)
    strikeConf: 0.55,          // orbital strikes only on information at least this fresh (a turret seen < ~1.8 min ago)
    scoutAge: 70,              // s: a wave target not seen for this long gets a scout sent ahead of the wave
    scoutTime: 30, scoutPace: 4.5, // a scouting trip lasts at most scoutTime s plus its length at scoutPace m/s (then the wave looks)
    scoutCooldown: 25,         // s between two scouting trips
    scoutStand: 45,            // m short of the target (toward its own base) the scout goes to: inside its 80 m sight
    // Scout Beacons: one bot per flank is asked to carry beacons and plant them on its flank.
    flankScouts: 1,            // per flank (left and right of the line between the strongholds)
    flankAt: 0.48,             // the flank point: this share of the way from the own stronghold to the enemy's...
    flankSide: 0.3,            // ...and this share of the base-to-base distance off to the side
    scoutThink: 8,             // s between two looks at the flank scouts
    // U.4: until the enemy stronghold is discovered the wave and the bots with no orders search for it: they walk to these
    // shares of the way from the own stronghold to the far side of the map (the map's direction is known, like the minimap's
    // orientation; the enemy base itself is not), the next one when the team has looked at the last (`look` m of vision).
    // Lane maps (§8.7) pull each point down onto the nearest lane and end in the far keep (its cliffs hide the stronghold
    // from the lanes outside): laneShares.
    search: { shares: [0.5, 0.7, 0.88], laneShares: [0.5, 0.7, 0.88, 1], look: 60 },
  },

  // ---------------------------------------------------------------- bots and the Scout Beacon
  bot: {
    think: 1.5,                // s between two beacon thoughts of a bot
    laneMargin: 4,             // lane maps: purpose points are pulled onto the lanes, and spots kept, this far from the cliff foot
    reserve: 250,              // credits a bot keeps after buying a charge at spawn (a flank scout: scoutReserve)
    scoutReserve: 60,
    buy: 1, scoutBuy: 2,       // charges bought at spawn
    teamCap: 6,                // the team stops buying when its planted + carried beacons reach this (SCOUT.perTeam is 8)
    zone: 60,                  // m: a bot considers a beacon for a purpose point this close to it
    covered: 50,               // m: a purpose point with an own beacon this close needs none
    samples: 12,               // candidate spots scored per plan
    sampleR: 24,               // m around the purpose point
    reach: 2.5,                // m: close enough to the chosen spot to plant at its feet
    planTime: 40,              // s a plan lasts before the bot gives up on it
    detour: 90,                // m: the farthest a bot leaves its way for a plan
    retry: 40,                 // s before a bot tries again a purpose point it found no spot for
    minScore: -4,              // spots scoring below this are not worth a charge
    quality: { good: 5, fair: 2 }, // score buckets for the sim report (below fair: poor)
    // Purpose points, as [share along, share aside] of the own-stronghold-to-enemy-stronghold line (the flanks come from
    // commander.flank*): the approaches to the own base, a little off the lane itself.
    approach: [[0.26, -0.08], [0.36, 0.08]],
    // Hunting found enemy beacons: they stay targets like a structure; cheap (no threat around) ones are preferred.
    hunt: { range: 55, bonus: 14, detour: 50, conf: 0.25 },
    campStand: 45,             // m short of an own-half camp (toward the own base) its purpose point lies
    campContest: 45,           // m: an enemy soldier seen this close to a Brood camp lately marks it as taken
  },

  // Placement scoring (higher is better). Trees and shrubs are client-side decoration (no shared data), so cover is low
  // ground, solids (rocks, ruins, outposts) next to the spot and distance from the lanes and the enemy's eyes.
  score: {
    ring: 12,                  // m: the ring sampled for the lie of the land
    low: 1.4, lowMax: 7,       // per m the spot lies below the ring's mean height (a hollow), capped
    high: 0.8,                 // per m above it (a crest is seen from afar), subtracted
    solid: 2.5, solidMax: 5,   // per solid next to it (sampled at solidR m, 8 directions), capped
    solidR: 2.5,
    lane: 35, lanePer: 0.14,   // m from the base-to-base line it should keep; per m inside it, subtracted
    turret: 12, turretPer: 0.4, // margin past a remembered enemy turret's range; per m inside, subtracted
    enemy: 34, enemyPen: 9,    // m: an enemy soldier seen (or remembered) this close, the penalty (they would find it)
    camp: 38, campPen: 8,      // m: a Brood camp this close, the penalty (its mobs pull the planter into a fight)
    fresh: 7,                  // weight of new vision: share of 8 points at 60 m around it the team does not see now
    freshR: 60,
    purpose: 0.06,             // per m from the purpose point, subtracted
    spread: 45, spreadPen: 4,  // m from another own beacon below which it scores less (the hard limit is SCOUT.spacing)
  },
};
