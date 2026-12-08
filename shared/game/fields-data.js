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
