// Forest tunables: which scanned plants stand where (forest-plan.js) and how they are drawn (forest-kit.js, trees.js).
// The meshes and textures are built offline by tools/vegetation/build-forest.mjs from CC0 scans. Data only; per-preset
// range and detail live in quality.js PRESETS (treeRadius, treeLodDist, treeDensity, treeShadows, forestTexture).
export const FOREST = Object.freeze({
  files: Object.freeze({
    model: '/models/forest.bin', leaf: '/textures/forest_leaf.webp', leafHalf: '/textures/forest_leaf_md.webp', leafMip: '/textures/forest_leaf_mip.webp', farMip: '/textures/forest_far_mip.webp', leafNormal: '/textures/forest_leaf_n.webp',
    far: '/textures/forest_far.webp', farNormal: '/textures/forest_far_n.webp', farHalf: '/textures/forest_far_md.webp', farNormalHalf: '/textures/forest_far_n_md.webp', bark: '/textures/bark.webp',
    under: '/models/undergrowth.bin', underLeaf: '/textures/undergrowth.webp', rock: '/textures/rocks.webp', rockNormal: '/textures/rocks_n.webp',
  }),
  // Species mixes: plant names of forest.bin with weights. The far sheet holds the trees in the order of `sheet`.
  sheet: Object.freeze(['oliveA', 'oliveB', 'ash', 'feather', 'firA', 'firB', 'pineA', 'pineC']),
  sheetSet: Object.freeze([0, 0, 1, 1, 2, 2, 3, 3]),   // ... and the leaf set each wears (ATLAS_SETS of forest-recipe.mjs)
  mix: Object.freeze({
    broadleaf: Object.freeze([{ name: 'ash', weight: 3.4 }, { name: 'feather', weight: 2.2 }, { name: 'oliveA', weight: 2.2 }, { name: 'oliveB', weight: 1.4 }]),
    conifer: Object.freeze([{ name: 'firA', weight: 2.2 }, { name: 'firB', weight: 1.8 }, { name: 'pineA', weight: 1.6 }, { name: 'pineC', weight: 1.6 }]),
    snag: Object.freeze([{ name: 'ash', weight: 1 }, { name: 'oliveA', weight: 0.7 }]),
  }),
  // Shrubs grow at the edge of the woods and here and there in the open: [chance in open ground, chance at a wood's edge] per cell.
  bushes: Object.freeze({
    tint: Object.freeze([0.8, 0.95, 0.66]),
    list: Object.freeze([{ name: 'bushA', weight: 3 }, { name: 'bushB', weight: 2.4 }]),
    cell: 3.4, open: 0.004, edge: 0.34, rim: [0.35, 0.95], foot: 0.3, thicket: Object.freeze({ scale: 0.028, from: 0.7, chance: 0.55 }), scale: [0.6, 1.35], near: 20, clearing: 3, maxGradient: 0.95, seed: 0xb05,
  }),
  // Small plants of flora.js: what grows in the open, under trees and in flower patches.
  under: Object.freeze({
    open: Object.freeze([{ name: 'sedgeB', weight: 4 }, { name: 'weedA', weight: 1.6 }, { name: 'weedB', weight: 1.4 }, { name: 'dandelion', weight: 0.9 }, { name: 'nettle', weight: 0.7 }]),
    shade: Object.freeze([{ name: 'fernA', weight: 3 }, { name: 'fernB', weight: 3 }, { name: 'nettle', weight: 1.4 }, { name: 'weedB', weight: 1 }, { name: 'periwinkleB', weight: 0.7 }]),
    flowers: Object.freeze([{ name: 'periwinkleA', weight: 1 }, { name: 'dandelion', weight: 1 }, { name: 'periwinkleB', weight: 1 }]),
    reeds: Object.freeze([{ name: 'reedA', weight: 1 }, { name: 'reedB', weight: 1 }, { name: 'reedC', weight: 1 }]),
    boulders: Object.freeze([{ name: 'rockA', weight: 1 }, { name: 'rockB', weight: 1 }, { name: 'rockC', weight: 1 }, { name: 'rockD', weight: 1 }, { name: 'rockE', weight: 1 }]),
    pebbles: Object.freeze([{ name: 'stoneA', weight: 1 }, { name: 'stoneB', weight: 1 }]),
    shadeFrom: 0.3,             // canopy cover where the plants of the wood take over
    near: 9,                    // m: full detail up to here
    capacity: 2600,
    gain: 1.15,
  }),
  farSheet: Object.freeze({ az: 8, rows: 4, tile: 256, w: 4096, h: 4096, blockW: 2048, blockH: 1024 }),   // IMPOSTOR of tools/vegetation/forest-recipe.mjs
  sink: Object.freeze({ firA: 0.75, firB: 0.62, pineA: 0.7, pineC: 0.6, default: 0.16 }),   // m a trunk stands in the ground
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
    sheen: 0.3, farSheen: 0.05, sheenView: [-0.1, 0.55],   // mirrored light left on leaves and far crowns against the sun, and the cosine to it over which it falls
    seep: 0.09,                    // sky and sun light that seeps through leaves everywhere
    farSharp: 0.6, farAlpha: 0.5, farGrain: 0.3, farThrough: 0.28,   // far cards: mip sharpening, cut-out, ragged outline, light through
    // Leaf sprays laid over far cards seen large: m across, tiles per set and layout of forest_leaf.webp, mean brightness, light in the gaps, bite into the outline.
    farSpray: Object.freeze({ size: 1.5, tiles: 8, cols: 12, tile: 341, w: 4096, h: 2048, mean: 0.11, gap: 0.42, bite: 1.3 }),
    nearSharp: -0.8, nearGrain: 0.2,   // near leaves: mip bias, and how ragged small clumps get
    wood: 1.7,                     // brightness of trunks and branches
    atEye: [0.6, 1.3],             // m from the eye: leaves are gone .. whole
    woodAtEye: 0.35,               // m from the eye at which wood is cut open
    duck: [0.7, 2.4],              // m from the eye over which a reed clump rises to its height
    edge: [0.2, 0.62],             // how far a card must turn to the eye before its leaves appear .. are whole
    sunlit: [0.8, 0.96, 0.7], throughTint: [0.95, 1.03, 0.6],   // tint of leaves facing the sun, and of light that came through them
    dissolve: 0.4,                 // s a plant takes to dissolve from one level of detail to the next
    alpha: 0.42,                // leaf cut-off
    barkScale: 0.55,            // 1/m of the bark scan
    aoFloor: 0.45,              // darkest occlusion inside a crown (also baked into the far sheet)
    through: 0.62,              // sunlight let through leaves seen against the sun
    wrap: 0.3,                  // soft light on the shaded side of a crown
    crowd: 0.28,                // how dark the lower trunks of closed woodland get
    gain: 1.5,                // brightness of the foliage
    rockColor: 0.45,            // how much of the scans' orange stays
    rock: [0.98, 0.94, 0.88],   // tint of the scanned rocks
    snag: [0.62, 0.6, 0.58],    // weathered grey of dead wood
  }),
  wind: Object.freeze({ sway: 0.34, speed: 0.9, flutter: 0.05, flutterSpeed: 5.2, gust: 0.021 }),
  near: Object.freeze({ step: 5, slack: 7, capacity: 420, bushes: 1400 }),   // the near lists are refilled every `step` m; `slack` m of overlap
});
