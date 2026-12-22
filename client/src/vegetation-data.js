// Vegetation kit tunables (Q.6, Q.6b): which Quaternius models (CC0) stand in for the generated trees, bushes, rocks and
// ground cover, how each is scaled and weighted, how the offline build shrinks them (LOD ratios and caps, texture sizes)
// and how the wind moves them. Q.6b: the models come from the Ultimate Stylized Nature Pack (OBJ/MTL); the few
// Stylized Nature MegaKit models still worth keeping (pebbles, a fern) are listed in `megakit`. Data only. Placement
// (where things stand, how dense) stays in trees-data.js, flora-data.js and world.js; per-preset reach, density and LOD
// distance stay in quality.js PRESETS (treeRadius, treeLodDist, treeDensity, treeShadows, floraRadius, floraDensity).
// Presentation only: nothing in shared/ reads this. If the model file fails to load, trees.js and flora.js keep their
// procedural meshes.

import { TREES } from './trees-data.js';
import { FLORA } from './flora-data.js';

const v = (name, scale = 1, weight = 1) => Object.freeze({ name, scale, weight });

export const VEGETATION = Object.freeze({
  url: '/models/nature-kit.glb',    // built by tools/vegetation/build-nature-kit.mjs (fetch-nature-kit.mjs gets the source)
  // Trees: variant lists per species of trees-data.js (placement picks the variant from a seeded hash). Meadow and forest
  // broadleaf mixes Normal, Birch and (rarely, they are autumn red) Maple; conifers are Pine (foothills and cold ground);
  // snags are Dead trees (dry or ruined spots). Palms suit no biome of this map, so none are used.
  species: Object.freeze({
    broadleaf: Object.freeze([v('NormalTree_1', 1.4, 2), v('NormalTree_3', 1.4, 2), v('BirchTree_1', 1.45, 1.5), v('BirchTree_4', 1.5, 1), v('MapleTree_4', 1.6, 0.6)]),
    conifer: Object.freeze([v('PineTree_1', 1.6), v('PineTree_2', 1.35), v('PineTree_4', 1.6)]),
    snag: Object.freeze([v('DeadTree_1', 1.3), v('DeadTree_4', 1.3)]),
  }),
  // Ground cover standing where the old procedural tufts stood (same cells, same chance); each cell picks a variant.
  // cover[0] also sits under every flower patch, so it stays a plain grass.
  cover: Object.freeze([
    v('Grass_Large_Extruded', 2.1, 4), v('Grass_Small', 2.4, 3), v('Plant_2', 1.5, 1.2), v('Fern_1', 0.8, 1), v('Plant_1', 1.3, 0.8),
  ]),
  bushes: Object.freeze([v('Bush_Flowers', 1.3, 2), v('Bush', 1.3, 2), v('Bush_Large', 1.1, 1), v('Bush_Small_Flowers', 1.3, 1)]),
  bushShare: 0.035,                  // share of cover cells that grow a bush instead (the rest follow cover weights)
  flowers: Object.freeze([v('Flower_3_Clump', 1.05), v('Flower_4_Clump', 1.05), v('Flower_5_Clump', 1.05), v('Flower_2_Clump', 1.05), v('Flower_1_Clump', 0.9)]),
  boulders: Object.freeze([v('Rock_1', 1.5), v('Rock_3', 1.4), v('Rock_5', 1.2)]),
  pebbles: Object.freeze([v('Pebble_Round_1', 1.5), v('Pebble_Round_3', 1.5), v('Pebble_Square_1', 1.4), v('Pebble_Square_3', 1.6)]),
  // Chunk-scattered rocks of world.js (stretched per instance as before): the same boulder models.
  propRocks: Object.freeze([v('Rock_2', 2), v('Rock_4', 1.6), v('Rock_3', 2)]),
  // Models that still come from the Stylized Nature MegaKit (fetch-nature-kit.mjs); every other name is read from the
  // Ultimate Stylized Nature Pack's OBJ/MTL files (assets-src/ultimate-nature/).
  megakit: Object.freeze(['Fern_1', 'Pebble_Round_1', 'Pebble_Round_3', 'Pebble_Square_1', 'Pebble_Square_3']),
  capacity: Object.freeze({ tree: 1100, flora: 2600 }),   // instances per variant mesh (hard cap)
  // Wind: the sway of the old meshes (trees-data / flora-data) so kit and fallback move alike; cover bends more.
  wind: Object.freeze({
    tree: TREES.sway,
    cover: Object.freeze({ amount: FLORA.sway.amount * 1.1, speed: FLORA.sway.speed }),
  }),
  lodScale: 0.6,                     // kit trees switch to LOD1 at treeLodDist * this (the kit's LOD0 is denser than the old meshes)
  lodStep: 2.4,                      // each further LOD starts at this multiple of the previous switch distance
  alphaCut: 0.5,                     // leaf card cut-out threshold
  // Grade of the pack's flat cartoon greens towards natural foliage, and light through leaves facing the sun.
  leaf: Object.freeze({
    saturation: 0.62, cool: [0.5, 0.62, 0.42], warm: [0.78, 0.72, 0.4], inner: 0.45, glow: 0.3, gain: 1.05,
    flower: Object.freeze({ saturation: 0.7, cool: [0.8, 0.8, 0.8], warm: [0.95, 0.9, 0.85], inner: 0.6, glow: 0.3 }),
  }),
  rock: Object.freeze({ scale: 0.28, tint: '#8f8a80', moss: 0.55 }),   // boulders wear the cliff scan (surface-detail.js)
  leafGain: 1.0,                     // brightness multiplier on leaf-card materials (flat-colour textures can read dark under the sun)
  gain: Object.freeze({ Grass: 1.5, Rock: 1.8 }),   // the same by exact material name (the pack's blade gradient and rock texture read dark)
  // ---- offline build (tools/vegetation/build-nature-kit.mjs)
  lods: Object.freeze({ tree: 3, bush: 1, cover: 1, flower: 1, rock: 1 }),
  build: Object.freeze({
    webpQuality: 78,
    // Ultimate pack OBJ materials that name a texture other than their own (Textures/<name>.png).
    materialTexture: Object.freeze({ Rock: 'Rocks', None: 'Grass' }),
    // Longest side in px by texture base name (the pack's bark PNGs are 2048 px and 20 MB each).
    textureSize: Object.freeze({
      default: 256, NormalTree_Leaves: 512, BirchTree_Leaves: 512, MapleTree_Leaves: 512, PineTree_Leaves: 512, Bush_Leaves: 512,
      Flowers: 512, Grass: 512, Rocks: 512,
      Bark_NormalTree: 512, Bark_DeadTree: 512, Leaves_NormalTree_C: 512, Leaf_Pine_C: 256, Leaves: 512, Rocks_Diffuse: 512,   // MegaKit
    }),
    error: 0.2,                      // meshopt target error (fraction of the mesh extent): high, so the triangle ratio decides
    leafError: 1,                   // same for leaf cards (they are thin, so the error test would stop them early)
    // Most triangles a model may keep per LOD level (all parts together): the pack's trees have 1.2k to 9k triangles, so a
    // share of the source alone would leave the big ones too heavy. Applied after the ratios below, scaling every part down.
    cap: Object.freeze({ tree: [1500, 600, 280], bush: [260], cover: [260], flower: [180], rock: [400] }),
    ratio: Object.freeze({
      tree: Object.freeze({ solid: [0.3, 0.1, 0.04], leaf: [0.6, 0.35, 0.15] }),
      cover: Object.freeze({ solid: [0.8], leaf: [0.8] }),     // blades and leaf cards
      flower: Object.freeze({ solid: [0.8], leaf: [0.8] }),
      default: Object.freeze({ solid: [1], leaf: [1] }),
    }),
  }),
});

/** Every distinct model name the kit needs (the build and the loader both read this). */
export function kitModels() {
  const lists = [...Object.values(VEGETATION.species), VEGETATION.cover, VEGETATION.bushes, VEGETATION.flowers, VEGETATION.boulders, VEGETATION.pebbles, VEGETATION.propRocks];
  return [...new Set(lists.flat().map((e) => e.name))];
}

/** Where a model's source comes from: 'megakit' (glTF from the Stylized Nature MegaKit) or 'ultimate' (OBJ/MTL of the Ultimate pack). */
export function kitSource(name) { return VEGETATION.megakit.includes(name) ? 'megakit' : 'ultimate'; }

/** Which class a model belongs to ('tree' | 'bush' | 'cover' | 'flower' | 'rock'), used for LOD counts and ratios. */
export function kitKind(name) {
  const has = (list) => list.some((e) => e.name === name);
  if (Object.values(VEGETATION.species).some(has)) return 'tree';
  if (has(VEGETATION.bushes)) return 'bush';
  if (has(VEGETATION.flowers)) return 'flower';
  if (has(VEGETATION.boulders) || has(VEGETATION.pebbles) || has(VEGETATION.propRocks)) return 'rock';
  return 'cover';
}
