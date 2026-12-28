// Near-field flora tunables (V.2e-b): grass tufts, flowers, pebbles and boulders scattered around the camera. Data
// only. Per-preset reach and density (floraRadius, floraDensity, floraCommanderRadius) live in quality.js PRESETS.
// Placement is seeded from the map seed (hash2 / mulberry32), so every client sees the same meadow; nothing in
// shared/ reads it and nothing collides with it.

export const FLORA = Object.freeze({
  seedSalt: 0xf10a,
  cell: 1.6,              // m: one candidate per cell (jittered)
  rebuildMove: 5,         // m the camera moves before the instance lists are rebuilt
  capacity: 6000,         // hard cap on instances per mesh
  cacheChunks: 60,        // chunk lists kept (farthest dropped)
  rimMargin: 22,          // m kept bare at the arena rim (cliffs)
  maxGradient: 0.8,       // no flora on steeper ground (rise over run)
  patch: Object.freeze({ scale: [0.06, 0.17], mix: 0.6 }),   // noise frequencies (1/m) of the grass density patches
  grass: Object.freeze({
    base: 0.5, patchGain: 0.55,    // chance of a tuft in a cell: base + patchGain * (patch noise - 0.5), clamped
    drySteppe: 0.55,               // tufts thin out by this much on dry steppe
    height: [0.4, 0.8],            // scale range
    blades: 14, radius: 0.26, width: 0.045,
    dryTint: [1.18, 1.02, 0.62],   // instance colour multiplier on dry steppe
  }),
  flowers: Object.freeze({
    chance: 0.3,                   // chance in a cell inside a flower patch
    patchScale: 0.05, patchThreshold: 0.54,
    colors: ['#f7f3e3', '#ffe36e', '#c9a6ff', '#ff9ec7', '#9ed4ff', '#ffb27a'],
  }),
  rocks: Object.freeze({ chance: 0.012, highGain: 0.05, boulderShare: 0.4, scale: [0.7, 1.7], boulderRadius: 0.8 }),
  pebbles: Object.freeze({ chance: 0.03, scale: [0.7, 1.4] }),
  fadeStart: 0.72,        // fraction of floraRadius where instances start shrinking away (no popping at the edge)
  tint: 0.16,             // per-instance brightness variation
  sway: Object.freeze({ amount: 0.22, speed: 1.6 }),
  padEdge: Object.freeze({ inner: -2, outer: 12, boost: 2.4 }),  // m from a base flat's radius: denser tufts fringing the pad
  // Keep-out beyond a flat's radius (m), by the flat's id prefix. A negative number lets flora grow inside the flat
  // (the pad fringe), a positive one keeps a margin around the clearing.
  clear: Object.freeze({ base: -9, well: 2.5, nest: -4, outpost: -3, default: 0 }),
  colors: Object.freeze({ root: '#3a6a2c', mid: '#6a9a40', tip: '#b8d276' }),
});
