// Abandoned outposts (art-direction "Abandoned outposts"): every tunable number for the ruined compounds
// scattered across the map. shared/game/outposts.js holds only logic; the client draws the same pieces.
//
// Sites are laid out in the map's own (u, v) frame like wells and nests (u < 0 is team 0's side) and come in
// mirrored pairs: the second outpost is the first rotated 180 degrees about the centre, so neither team gains.
// Layouts are drawn from a stream seeded by the map seed, so the server and every client build the same pieces.
//
// Pieces live in an outpost-local frame (x right, z forward, metres, centre = the outpost's flat) and are
// described by `kind`; PIECES says how a kind collides and how it is drawn.

export const OUTPOSTS = {
  // Layout points for team 0's half (u, v); each is mirrored to the other team. Order = outpost ids o0, o1, ...
  sites: [[-165, 4], [-105, 55], [-125, -95]],
  jitter: { u: 14, v: 14 },        // random offset per site (the pair shares it)
  seedSalt: 0x0a7905,              // XOR-ed into the map seed for the layout streams
  // Clearing added to map.flats for each outpost.
  flat: { radius: 21, blend: 24, minAboveSea: 1.5, maxGround: 30 },
  radius: 18,                      // m: the compound's own extent (fights within this count as "at the outpost")
  // Placement limits (metres).
  place: {
    baseMin: 150,        // from a stronghold (its flat ends 165 out; territory is 75)
    wellMin: 75,         // clear of a well's clearing and its blend (so neither flattens the other)
    nestMin: 85,
    supplyMin: 40,
    outpostMin: 70,      // between outposts of different pairs
    pairMin: 120,        // between the two halves of a pair
    edgeMargin: 70,      // from the arena edge
    maxSlope: 12,        // height spread over the clearing
    minAboveSea: 1.5,
    step: 6, maxRadius: 200, angles: 24,
  },
  // Compound: a square ring of wall segments around the centre.
  compound: {
    half: [10, 12.5],             // half size of the square (m), rolled per outpost
    gapsPerSide: [1, 2],         // openings per side (inclusive)
    gapWidth: [8.5, 11],        // m: wide enough for the 5 m nav grid to route through
    sideGone: 0.22,              // chance a side is almost gone (two stubs, one big opening)
    wallThickness: 1.0,
    wallHeight: [2.4, 3.2],
    stubHeight: [1.0, 1.7],      // broken segments
    stubChance: 0.3,             // chance a segment is broken down to a stub
    minSegment: 1.8,             // shorter pieces are dropped
    stubLength: [2.5, 4],        // the stubs of a side that is gone
  },
  tower: {
    half: 2.3,                   // half size of the watch platform's footprint
    height: 4.0,                 // platform top above the ground
    cornerInset: 3.2,            // distance of its centre from the corner, inside the walls
    ramp: { length: 8, width: 2.8, overlap: 0.15 }, // rises `height` over `length`; walkable
    parapet: { height: 1.0, thickness: 0.5, count: 2 }, // low walls on the platform's outer edges
  },
  barricades: { count: [3, 5], half: [1.3, 2.1], thickness: 0.7, height: [1.0, 1.25], gapOffset: 5.2, inside: 0.6 },
  crates: { count: [3, 6], size: [0.8, 1.05], stackChance: 0.3, spread: 0.7 },
  // Per kind (every kind has a collider): nav = blocks bot routes; look = palette key in OUTPOSTS_LOOK.
  // (Parapets sit on the platform, and barricades and crates are low enough for a bot to hop (its unstick jump), so
  // none of those steer the nav grid. The ramp's flanks are walls to a bot.)
  PIECES: {
    wall: { nav: true, look: 'stone' },
    stub: { nav: true, look: 'stone' },
    tower: { nav: true, look: 'stone' },
    ramp: { nav: true, look: 'stone' },
    parapet: { nav: false, look: 'stone' },
    barricade: { nav: false, look: 'rust' },
    crate: { nav: false, look: 'crate' },
  },
  nav: { margin: 0.35 },         // m kept clear of a blocking solid when routing bots
  below: 1.5,                    // m a solid extends under the flat (so it never floats)
};

// How the pieces are drawn (client/src/systems/outposts-view.js): weathered stone and rust, overgrown at the foot,
// no faction colour so neither side owns an outpost. Presentation only; nothing in the simulation reads this.
export const OUTPOSTS_LOOK = {
  stone: ['#8d8a84', '#7f7c76', '#9a968c', '#85817a'],   // per-piece variation
  rust: ['#8a4a2e', '#7a4a34', '#6b4030'],
  crate: ['#7a6144', '#6d5640', '#85694a'],
  moss: '#5d7a3f',                 // grass creeping up the foot of a piece
  mossHeight: 0.9,                 // m up the piece the moss reaches (it fades out)
  topLight: 1.12,                  // colour multiplier at the crest (sun-bleached)
  segmentLength: 1.0,              // m: a wall is cut into pieces this long so its crest can break unevenly
  crestBreak: 0.55,                // m a broken crest may drop below the nominal top
  rubbleDepth: 0.04,               // m of surface noise on the side faces
  roughness: 0.92,
};
