// What the undergrowth kit is made of (build-undergrowth.mjs): small plants and rocks of Poly Haven scans (CC0), simplified. Data only.
//   plants: name -> { asset, node (substring of the mesh node), height (m in the game), tris [LOD0, LOD1] }
export const UNDER = {
  fernA: { asset: 'fern_02', node: '_b', height: 0.62, tris: [900, 130] },
  fernB: { asset: 'fern_02', node: '_c', height: 0.5, tris: [800, 130] },
  nettle: { asset: 'nettle_plant', node: 'medium_a', height: 0.62, tris: [900, 220] },
  weedA: { asset: 'weed_plant_02', node: '_a_', height: 0.2, tris: [700, 130] },
  weedB: { asset: 'weed_plant_02', node: '_b_', height: 0.24, tris: [600, 130] },
  dandelion: { asset: 'dandelion_01', node: '_c_', height: 0.24, tris: [800, 130] },
  periwinkleA: { asset: 'periwinkle_plant', node: '_03_', height: 0.5, tris: [1200, 130] },
  periwinkleB: { asset: 'periwinkle_plant', node: '_05_', height: 0.38, tris: [900, 130] },
  sedgeA: { asset: 'grass_medium_01', node: 'tall_a', height: 0.8, tris: [290, 130] },
  sedgeB: { asset: 'grass_medium_01', node: 'mid_a', height: 0.55, tris: [800, 130] },
  reedA: { asset: 'grass_medium_01', node: 'tall_a', height: 1.55, tris: [290, 130] },
  reedB: { asset: 'grass_medium_01', node: 'tall_b', height: 1.35, tris: [310, 130] },
  reedC: { asset: 'grass_medium_01', node: 'tall_c', height: 1.2, tris: [340, 130] },
};
// Tiles of undergrowth.webp (2048 x 1024, 512 px each) and the mean colour (sRGB) each is graded to.
export const SHEET = { width: 2048, height: 1024, tile: 512, order: ['fern_02', 'nettle_plant', 'weed_plant_02', 'dandelion_01', 'periwinkle_plant', 'grass_medium_01'],
  mean: { fern_02: [86, 112, 46], nettle_plant: [76, 100, 48], weed_plant_02: [92, 108, 56], dandelion_01: [98, 118, 56], periwinkle_plant: [96, 112, 70], grass_medium_01: [112, 118, 66] } };
// Rocks: size = longest side in metres at scale 1; the two scan sets sit side by side in rocks.webp.
export const ROCKS = {
  rockA: { asset: 'rock_moss_set_01', node: 'rock01', size: 2.2, tris: [1400, 340] }, rockB: { asset: 'rock_moss_set_01', node: 'rock02', size: 2.2, tris: [1400, 340] },
  rockC: { asset: 'rock_moss_set_01', node: 'rock04', size: 1.8, tris: [1400, 340] }, rockD: { asset: 'rock_moss_set_02', node: 'rock10', size: 1.8, tris: [1200, 320] },
  rockE: { asset: 'rock_moss_set_02', node: 'rock12', size: 1.6, tris: [1200, 320] }, stoneA: { asset: 'rock_moss_set_02', node: 'rock08', size: 0.4, tris: [220, 80] },
  stoneB: { asset: 'rock_moss_set_02', node: 'rock09', size: 0.4, tris: [220, 80] },
};
export const ROCK_SETS = ['rock_moss_set_01', 'rock_moss_set_02'];
