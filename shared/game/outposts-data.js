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
  // Q.11: the settlement. Small buildings inside the compound, built from 2 m wall modules (the Medieval Village MegaKit's
  // grid): every side is a row of modules, a door module is a walk-through gap flanked by two jambs, the rest is one solid
  // run. No interiors (the floor is only drawn). A building's roof is drawn only (no collider): `roof` says whole, broken or gone.
  // Pieces: bwall (a solid run of modules, `mods` names them), jamb (a door's side posts; the first carries the door module).
  buildings: {
    count: [2, 4],               // per outpost (fewer when they do not fit)
    module: 2,                   // m: the wall module's length
    sides: [2, 3],               // modules along the short side (inclusive), and the long side below
    longSides: [2, 4],           // modules along the long side (the short side is never longer)
    wallHeight: 3.1,             // m: the kit's wall module
    wallThickness: 0.5,
    doorGap: 1.3,                // m clear between the door's jambs (the kit's door opening is 1.3 m; a soldier is 0.9 m wide)
    secondDoorChance: 0.45,      // a door on the opposite side as well (walk through)
    windowChance: 0.35,          // a plain module is a window
    styles: [['plaster', 0.5], ['brick', 0.25], ['timber', 0.25]],   // [style, weight]
    roofs: [['full', 0.55], ['broken', 0.3], ['none', 0.15]],
    wallGap: 2.6,                // m kept free between two buildings
    edgeGap: 2.0,                // m kept free between a building and the compound wall
    towerGap: 1.2,               // m kept free around the watch platform and its ramp
    tries: 120,                  // placement attempts per building
  },
  // Fences (low, hop-able) and a broken wagon: more cover and clutter inside the walls.
  fences: { count: [1, 2], modules: [2, 3], module: 2, thickness: 0.2, height: 0.8, gap: 1.6, edgeGap: 2.0 },
  wagon: { chance: 0.55, hx: 1.0, hz: 2.05, height: 1.3, gap: 1.6 },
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
    bwall: { nav: true, look: 'stone' },     // a run of building wall modules
    jamb: { nav: false, look: 'stone' },     // a doorway's side post: 0.35 m wide, never steers the 5 m nav grid
    fence: { nav: false, look: 'wood' },
    wagon: { nav: false, look: 'wood' },
  },
  // Bot routing: a building's walls steer the nav grid only when they leave the open ground of the compound connected (the 5 m grid
  // cannot route through the 2.6 m gaps between buildings; sealed pockets would strand bots). checkRadius: the ground examined round
  // the centre; startOut: how far beyond it the flood starts.
  nav: { margin: 0.35, checkRadius: 19, startOut: 8 },         // margin: m kept clear of a blocking solid when routing bots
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
