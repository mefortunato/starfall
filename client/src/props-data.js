// Prop kit tunables (V.2e-b): loot crates, the flux well, outpost ruin materials, near-field flora and the paved
// base pad. Data only; per-preset reach and density (floraRadius, floraDensity, ...) live in quality.js PRESETS.
// Everything here is presentation: no rule in shared/ reads it. Palette follows artifacts/art-direction.md:
// weathered stone and rust for ruins (no faction colour), muted greens, small bright flower accents.

export const PROPS = Object.freeze({
  // ---- loot crates (items-view.js). Bodies are dark or light enough to read against the green ground; the glow trim
  // carries the kind's colour (and the beam the best item's tier colour).
  crates: Object.freeze({
    crate: Object.freeze({ body: '#3d4659', panel: '#5b6b86', trim: '#1f242e', glow: '#38f2ff' }),
    kill: Object.freeze({ body: '#4a2a30', panel: '#7a3a44', trim: '#221418', glow: '#ff5a4a' }),
    backpack: Object.freeze({ body: '#7b5d38', panel: '#a07c4a', trim: '#2e2418', glow: '#b6ff3c' }),
    supply: Object.freeze({ body: '#d8d2bc', panel: '#efe9d4', trim: '#4a4a52', glow: '#ffcf5a' }),
  }),
  crateScale: 1.3,          // overall size of the crate models (rewards must read at a glance)
  crateGlow: 2.1,           // emissive intensity of the trim (bloom picks it up)
  crateBeam: 0.3,           // beam opacity at the foot
  crateRing: Object.freeze({ inner: 0.62, outer: 0.98, opacity: 0.5 }),

  // ---- flux well (well-model.js)
  well: Object.freeze({
    rock: '#8a8780', rockDark: '#5e5c58', moss: '#5d7a3f',
    crystal: '#3fe8b8', crystalCore: '#c8fff0',
    pool: '#1d6a63', beamOpacity: 0.2, beamHeight: 40,
    shards: 11, rocks: 9,
  }),

  // ---- outpost ruins (systems/outposts-view.js): masonry shader and extra dressing
  ruin: Object.freeze({
    course: 0.5,            // m: masonry course height
    block: 1.15,            // m: block length
    mortar: 0.06,           // fraction of a block that is mortar groove
    grain: 0.14,            // brightness variation of the surface grain
    rustStreak: 0.35,       // strength of vertical rust streaks on the metal
    rubblePerWall: 2.2,     // fallen blocks / stones per wall segment (average)
    tuftsPerMetre: 0.9,     // grass tufts along the foot of the walls and on the crests
    scatter: 12,            // loose rocks inside and around the compound
    paverCount: 14,         // cracked paving slabs left in the clearing
    palette: Object.freeze({
      stone: ['#8d8a84', '#7f7c76', '#9a968c', '#85817a', '#a39e92'],
      stoneDark: '#5f5c57',
      rust: ['#8a4a2e', '#7a4a34', '#6b4030', '#94553a'],
      iron: '#3d3a37',
      wood: ['#7a6144', '#6d5640', '#85694a', '#5e4a36'],
      moss: '#5d7a3f',
      dirt: '#7a6446',
    }),
  }),

  // ---- pond edge (ponds.js)
  pondEdge: Object.freeze({
    reeds: 26,              // reed clumps per 100 m of shoreline at pondReeds = 1
    rocks: 7,               // rocks per 100 m of shoreline
    ring: [0.3, 3.2],       // m beyond the waterline where reeds stand (wet ground)
    reed: Object.freeze({ stem: '#6a8a3a', tip: '#a8b860', head: '#5a3a22', height: [1.1, 1.9] }),
    near: Object.freeze({ full: 14, end: 150, step: 5, slack: 7, capacity: 2600 }),   // m: full reeds, light reeds, none; refilled every `step`
    cell: 0.62,             // m between the places a scanned reed clump may stand ...
    bed: Object.freeze({ scale: 0.11, from: 0.48, chance: 0.75 }),   // ... in beds of this noise
    seedSalt: 0x4e3d,
  }),

  // ---- base pad (world.js): a paved pad with a grass-fringed edge on the stronghold flat
  pad: Object.freeze({
    radius: 88,             // m of paving at its centre line (the flat is 95 m)
    fringe: 6,              // m over which the paving breaks up into grass
    rings: 30, segments: 112,
    lift: 0.045,            // m above the terrain (the flat is level there)
    slab: 4.8,              // m: paving slab size
    joint: 0.02,            // fraction of a slab that is joint
    scanScale: 0.16,        // 1/m of the scanned concrete
    dashes: 72, ticks: 48, lamps: 60, lampPower: 3.2,   // painted ring dashes, hazard ticks, guide lights around the deck
    aurex: Object.freeze({ stone: '#8b8c8d', stoneDark: '#66696e', joint: '#2c2d30', trim: '#2a2e36', moss: '#5b6f3c', paint: '#d8b45c', lamp: '#58d8ff' }),
    unbound: Object.freeze({ stone: '#6a5c52', stoneDark: '#4a3f3a', joint: '#241e1b', trim: '#6e3c28', moss: '#5f6a3a', paint: '#b5482a', lamp: '#ff7a35' }),
    grass: '#6a9446',       // colour the terrain keeps under the pad edge (the terrain's own grass)
  }),
});
