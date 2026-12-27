// Forest tunables: which scanned plants stand where (forest-plan.js) and how they are drawn (forest-kit.js, trees.js).
// The meshes and textures are built offline by tools/vegetation/build-forest.mjs from CC0 scans. Data only; per-preset
// range and detail live in quality.js PRESETS (treeRadius, treeLodDist, treeDensity, treeShadows, forestTexture).
export const FOREST = Object.freeze({
  files: Object.freeze({
    model: '/models/forest.bin', leaf: '/textures/forest_leaf.webp', leafHalf: '/textures/forest_leaf_md.webp', leafNormal: '/textures/forest_leaf_n.webp',
    far: '/textures/forest_far.webp', farNormal: '/textures/forest_far_n.webp', bark: '/textures/bark.webp',
  }),
  // Species mixes: plant names of forest.bin with weights. The far sheet holds the trees in the order of `sheet`.
  sheet: Object.freeze(['oliveA', 'oliveB', 'feather', 'ash', 'firA', 'firB', 'pineA', 'pineC']),
  mix: Object.freeze({
    broadleaf: Object.freeze([{ name: 'ash', weight: 3.4 }, { name: 'feather', weight: 2.2 }, { name: 'oliveA', weight: 2.2 }, { name: 'oliveB', weight: 1.4 }]),
    conifer: Object.freeze([{ name: 'firA', weight: 2.2 }, { name: 'firB', weight: 1.8 }, { name: 'pineA', weight: 1.6 }, { name: 'pineC', weight: 1.6 }]),
    snag: Object.freeze([{ name: 'ash', weight: 1 }, { name: 'oliveA', weight: 0.7 }]),
  }),
  farSheet: Object.freeze({ az: 8, rows: 4, tile: 192, w: 3072, h: 3072, blockW: 1536, blockH: 768 }),   // IMPOSTOR of tools/vegetation/forest-recipe.mjs
  sink: Object.freeze({ firA: 0.35, firB: 0.35, pineA: 0.35, pineC: 0.3, default: 0.12 }),   // m a trunk stands in the ground
  // Lane maps: the highland behind the cliffs is woodland; the lanes keep the open groves of trees-data.js.
  highland: Object.freeze({
    from: 7,                    // m past the edge of the walkable ground where trunks start
    clearing: [0.017, -0.42, 0.22],   // noise frequency (1/m), threshold and softness of the glades
    density: 0.74,              // chance of a tree in a cell of closed woodland
    maxGradient: 0.95,
    treeline: [66, 92],         // m of height over which the wood thins out on the outer rim
    scale: [0.82, 1.22],
  }),
  coniferHeight: [24, 60],      // m of height over which conifers take over
  look: Object.freeze({
    fade: 0.09,                 // half width of the dithered LOD cross-fade, share of the switch distance
    lod1: 2.3,                  // the far sheet takes over at treeLodDist x this
    alpha: 0.42,                // leaf cut-off
    barkScale: 0.55,            // 1/m of the bark scan
    aoFloor: 0.35,              // darkest occlusion inside a crown (also baked into the far sheet)
    through: 0.62,              // sunlight let through leaves seen against the sun
    wrap: 0.2,                  // soft light on the shaded side of a crown
    crowd: 0.35,                // how dark the lower trunks of closed woodland get
    gain: 1.25,               // brightness of the foliage
    snag: [0.62, 0.6, 0.58],    // weathered grey of dead wood
  }),
  wind: Object.freeze({ sway: 0.34, speed: 0.9, flutter: 0.05, flutterSpeed: 5.2, gust: 0.021 }),
  near: Object.freeze({ step: 5, slack: 7, capacity: 420 }),   // the near lists are refilled every `step` m; `slack` m of overlap
});
