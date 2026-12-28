// Tree tunables (V.2c): species shapes, grove placement and clearings. Data only. Per-preset reach and
// density live in quality.js PRESETS (treeRadius, treeLodDist, treeDensity, treeShadows).

export const TREES = Object.freeze({
  seedSalt: 0x7ee5,       // mixed into the map seed: the same trees for every player
  cell: 6.4,              // m: one candidate per cell, jittered
  groves: Object.freeze({
    scale: [0.011, 0.034],  // noise frequencies (1/m): big grove blobs and a finer breakup
    mix: 0.62,              // weight of the large-scale noise
    threshold: 0.52,        // below this the ground is open meadow
    soft: 0.16,             // grove edge softness
    peak: 0.8,              // chance of a tree in a cell at the heart of a grove
  }),
  maxGradient: 0.5,       // no trees on slopes steeper than this (rise over run)
  maxHeight: 24,          // treeline (m)
  edgeMargin: 70,         // m kept clear at the rim of an open map
  edgeBeyond: 34,         // m past the arena radius the woods of a lane map climb the outer rim
  laneEdge: 1.5,          // m kept clear at the foot of the cliffs
  builtInScale: 1.5,      // size of the built-in shapes (the scanned trees are taller)
  clearingMargin: 9,      // m beyond a flat's radius + blend (bases, wells, nests, outposts) kept free of trunks
  pondMargin: 3,          // m beyond the waterline kept free of trunks
  // Species mix. Meadow ground favours broadleaf, foothills conifer; snags are rare everywhere.
  species: Object.freeze({
    broadleaf: Object.freeze({ scale: [0.85, 1.35], trunk: '#6b4f33', crown: '#5f8f3f', crownTop: '#8ab653' }),
    conifer: Object.freeze({ scale: [0.9, 1.5], trunk: '#5a4430', crown: '#3f7038', crownTop: '#5f9148' }),
    snag: Object.freeze({ scale: [0.8, 1.2], trunk: '#7a6e60', crown: '#7a6e60', crownTop: '#8a8070' }),
  }),
  snagChance: 0.05,
  coniferBias: 0.55,      // chance of conifer in foothills groves (meadows get a quarter of this)
  tint: 0.14,             // per-tree brightness variation
  hueShift: 0.07,         // per-tree yellow-green to blue-green shift of the foliage
  sway: Object.freeze({ amount: 0.06, speed: 1.1 }), // wind sway of crowns: metres at the top per metre of height
});
