// What the forest kit is made of (build-forest.mjs, fetch-scans.mjs). Every source is a Poly Haven model (CC0). Data only.
//
// plants: name -> { asset, node (which mesh node, substring), leaf / twig (regex on material names: foliage baked to cards, thin wood
//   baked along with it), height (m in the game at scale 1), clusters [LOD0, LOD1, LOD2] (foliage clumps, two cards each at LOD0),
//   (feather wears the ash sprays: its own bake to near-solid blobs)
//   wood [LOD0, LOD1] (most triangles), exemplars (clumps baked to the atlas; shared by plants with the same `atlas`) }
export const PLANTS = {
  oliveA: { asset: 'island_tree_01', node: '', leaf: /leaves/, twig: /branches/, wood: /^island_tree_01$|branches/, height: 10.5, clusters: [560, 370, 34], woodTris: [2600, 420], atlas: 'olive' },
  oliveB: { asset: 'island_tree_02', node: '', leaf: /leaves/, twig: /branches/, wood: /^island_tree_02$|branches/, height: 8.2, clusters: [500, 330, 32], woodTris: [2400, 400], atlas: 'olive' },
  ash: { asset: 'tree_small_02', node: '', leaf: /leaves/, twig: /branches/, wood: /trunk|branches/, height: 12, clusters: [560, 370, 30], woodTris: [2200, 380], atlas: 'ash' },
  feather: { asset: 'jacaranda_tree', node: '', leaf: /leaves/, twig: /branches/, wood: /trunk|branches/, height: 13.5, clusters: [640, 420, 40], woodTris: [3400, 500], atlas: 'ash' },
  firA: { asset: 'fir_tree_01', node: '_a_', leaf: /twig/, twig: /^$/, wood: /trunk|bark|dead/, height: 17.5, clusters: [440, 290, 36], woodTris: [1600, 260], atlas: 'fir' },
  firB: { asset: 'fir_tree_01', node: '_b_', leaf: /twig/, twig: /^$/, wood: /trunk|bark|dead/, height: 14, clusters: [360, 240, 30], woodTris: [1500, 240], atlas: 'fir' },
  pineA: { asset: 'pine_tree_01', node: '_a_', leaf: /twig/, twig: /^$/, wood: /trunk|bark|dead/, height: 18, clusters: [440, 290, 36], woodTris: [1600, 260], atlas: 'pine' },
  pineC: { asset: 'pine_tree_01', node: '_c_', leaf: /twig/, twig: /^$/, wood: /trunk|bark|dead/, height: 15.5, clusters: [410, 270, 34], woodTris: [1600, 260], atlas: 'pine' },
  bushA: { asset: 'searsia_lucida', node: '_a_', leaf: /leaves/, twig: /./, wood: /^searsia_lucida$/, height: 2.1, clusters: [70, 24, 10], woodTris: [260, 60], atlas: 'bush', bush: true },
  bushB: { asset: 'searsia_burchellii', node: 'large', leaf: /leaves/, twig: /./, wood: /^searsia_burchellii$/, height: 2.0, clusters: [90, 30, 12], woodTris: [300, 60], atlas: 'scrub', bush: true },
  bushC: { asset: 'othonna_cerarioides', node: '_a', leaf: /leaves/, twig: /./, wood: /^othonna_cerarioides$/, height: 1.7, clusters: [70, 24, 10], woodTris: [160, 40], atlas: 'juniper', bush: true },
};
export const EXEMPLARS = 4;            // clumps per atlas set, each baked from above and from the side
export const BAKE_MARGIN = 1.12;       // half a tile in clump radii (forest-bake.html)
// Mean colour (sRGB) each atlas set is pulled towards: the scans come from different light, these from photographs of summer woodland.
export const TINT = { olive: [98, 110, 54], ash: [80, 106, 50], fir: [64, 80, 40], pine: [74, 88, 50], bush: [102, 114, 60], scrub: [108, 110, 68], juniper: [86, 106, 74] };
export const ATLAS_SETS = [...new Set(Object.values(PLANTS).map((p) => p.atlas))];
// Small plants and rocks, kept as real meshes with their own scanned texture: name -> { asset, nodes, tris, height (m, longest side) }
export const COVER = {
  fern: { asset: 'fern_02', nodes: ['_b', '_c', '_a', '_d'] },
};
export const SOURCES = ['island_tree_01', 'island_tree_02', 'jacaranda_tree', 'tree_small_02', 'fir_tree_01', 'pine_tree_01', 'searsia_lucida', 'searsia_burchellii', 'othonna_cerarioides', 'fern_02', 'weed_plant_02', 'nettle_plant', 'shrub_sorrel_01', 'dandelion_01', 'periwinkle_plant', 'rock_moss_set_01', 'rock_moss_set_02', 'grass_medium_01'];
export const TILES = { cols: 12, rows: 6, size: 341, width: 4096, height: 2048 };   // forest_leaf.webp
// Far LOD: every tree (not the bushes) from AZ directions around it at each elevation, one row of tiles per elevation.
export const IMPOSTOR = { az: 8, el: [0, 20, 45, 75], tile: 192, cols: 2, width: 3072, height: 3072 };
