// Vegetation kit tunables (Q.6): which Quaternius Stylized Nature MegaKit models (CC0) stand in for the generated trees,
// bushes, rocks and ground cover, how each is scaled and weighted, how the offline build shrinks them (LOD ratios, texture
// sizes) and how the wind moves them. Data only. Placement (where things stand, how dense) stays in trees-data.js,
// flora-data.js and world.js; per-preset reach, density and LOD distance stay in quality.js PRESETS (treeRadius,
// treeLodDist, treeDensity, treeShadows, floraRadius, floraDensity). Presentation only: nothing in shared/ reads this.
// If the model file fails to load, trees.js and flora.js keep their procedural meshes.

import { TREES } from './trees-data.js';
import { FLORA } from './flora-data.js';

const v = (name, scale = 1, weight = 1) => Object.freeze({ name, scale, weight });

export const VEGETATION = Object.freeze({
  url: '/models/nature-kit.glb',    // built by tools/vegetation/build-nature-kit.mjs (fetch-nature-kit.mjs gets the source)
  // Trees: variant lists per species of trees-data.js (placement picks the variant from a seeded hash).
  species: Object.freeze({
    broadleaf: Object.freeze([v('CommonTree_1'), v('CommonTree_3'), v('CommonTree_5')]),
    conifer: Object.freeze([v('Pine_1'), v('Pine_4'), v('Pine_5')]),
    snag: Object.freeze([v('DeadTree_1'), v('DeadTree_3')]),
  }),
  // Ground cover standing where the old procedural tufts stood (same cells, same chance); each cell picks a variant.
  cover: Object.freeze([
    v('Grass_Common_Short', 1, 4), v('Grass_Common_Tall', 0.9, 3), v('Grass_Wispy_Short', 1, 3),
    v('Clover_1', 1, 1.5), v('Fern_1', 0.8, 1), v('Plant_7', 1.2, 0.7),
  ]),
  bushes: Object.freeze([v('Bush_Common_Flowers', 0.8, 2), v('Plant_1_Big', 1.1)]),
  bushShare: 0.035,                  // share of cover cells that grow a bush instead (the rest follow cover weights)
  flowers: Object.freeze([v('Flower_3_Group', 0.45), v('Flower_4_Group', 0.4)]),
  boulders: Object.freeze([v('Rock_Medium_1', 0.5), v('Rock_Medium_2', 0.55), v('Rock_Medium_3', 0.5)]),
  pebbles: Object.freeze([v('Pebble_Round_1', 1.5), v('Pebble_Round_3', 1.5), v('Pebble_Square_1', 1.4), v('Pebble_Square_3', 1.6)]),
  // Chunk-scattered rocks of world.js (stretched per instance as before): the same boulder models.
  propRocks: Object.freeze([v('Rock_Medium_1', 0.7), v('Rock_Medium_2', 0.75), v('Rock_Medium_3', 0.7)]),
  capacity: Object.freeze({ tree: 1100, flora: 2600 }),   // instances per variant mesh (hard cap)
  // Wind: the sway of the old meshes (trees-data / flora-data) so kit and fallback move alike; cover bends more.
  wind: Object.freeze({
    tree: TREES.sway,
    cover: Object.freeze({ amount: FLORA.sway.amount * 1.1, speed: FLORA.sway.speed }),
  }),
  lodScale: 0.6,                     // kit trees switch to LOD1 at treeLodDist * this (the kit's LOD0 is denser than the old meshes)
  lodStep: 2.4,                      // each further LOD starts at this multiple of the previous switch distance
  alphaCut: 0.5,
  leafGain: 2.2,                     // brightness multiplier on leaf-card materials (their flat-colour textures read dark under the sun)                     // leaf card cut-out threshold
  // ---- offline build (tools/vegetation/build-nature-kit.mjs)
  lods: Object.freeze({ tree: 3, bush: 1, cover: 1, flower: 1, rock: 1 }),
  build: Object.freeze({
    webpQuality: 78,
    textureSize: Object.freeze({ default: 256, Bark_NormalTree: 512, Bark_DeadTree: 512, Leaves_NormalTree_C: 512, Leaf_Pine_C: 256, Leaves: 512, Rocks_Diffuse: 512, Flowers: 512 }),
    error: 0.2,                      // meshopt target error (fraction of the mesh extent): high, so the triangle ratio decides
    leafError: 1,                   // same for leaf cards (they are thin, so the error test would stop them early)
    // Triangles kept as [LOD0, LOD1, ...] share of the source, for solid parts (trunks, rocks) and alpha-cut leaf cards.
    ratio: Object.freeze({
      tree: Object.freeze({ solid: [0.22, 0.06, 0.02], leaf: [0.55, 0.3, 0.12] }),
      cover: Object.freeze({ solid: [0.5], leaf: [0.5] }),     // blades and leaf cards
      flower: Object.freeze({ solid: [0.4], leaf: [0.4] }),
      default: Object.freeze({ solid: [1], leaf: [1] }),
    }),
  }),
});

/** Every distinct model name the kit needs (the build and the loader both read this). */
export function kitModels() {
  const lists = [...Object.values(VEGETATION.species), VEGETATION.cover, VEGETATION.bushes, VEGETATION.flowers, VEGETATION.boulders, VEGETATION.pebbles, VEGETATION.propRocks];
  return [...new Set(lists.flat().map((e) => e.name))];
}

/** Which class a model belongs to ('tree' | 'bush' | 'cover' | 'flower' | 'rock'), used for LOD counts and ratios. */
export function kitKind(name) {
  const has = (list) => list.some((e) => e.name === name);
  if (Object.values(VEGETATION.species).some(has)) return 'tree';
  if (has(VEGETATION.bushes)) return 'bush';
  if (has(VEGETATION.flowers)) return 'flower';
  if (has(VEGETATION.boulders) || has(VEGETATION.pebbles) || has(VEGETATION.propRocks)) return 'rock';
  return 'cover';
}
