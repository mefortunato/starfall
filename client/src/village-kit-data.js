// Village kit tunables (Q.11): which Quaternius Medieval Village MegaKit models (CC0, free Standard version) the abandoned
// outposts are built from, how the offline build (tools/village/build-village-kit.mjs) shrinks them, and the weathered
// frontier palette the kit is retinted to. Data only. Presentation only: the outposts' solids come from shared/game/outposts-data.js
// (the layout is piece kinds there); this file only says how a drawn module looks. If the glb fails to load, or `?procvillage`
// is in the URL, the outposts keep the procedural look of today.

const m = (name, ratio = 1, sloppy = false) => Object.freeze({ name, ratio, sloppy });

/** Every model baked into client/public/models/village-kit.glb. `ratio` = share of triangles kept by the build. */
export const VILLAGE_MODELS = Object.freeze([
  // building walls (2 m modules, 3.1 m tall): plaster with brick base, timber grid, uneven brick; doors and windows
  m('Wall_Plaster_Straight'), m('Wall_Plaster_Straight_Base'), m('Wall_Plaster_WoodGrid', 0.6),
  m('Wall_Plaster_Window_Wide_Flat'), m('Wall_Plaster_Window_Wide_Round'), m('Wall_Plaster_Window_Thin_Round', 0.8),
  m('Wall_Plaster_Door_Round'), m('Wall_Plaster_Door_Flat'),
  m('Wall_UnevenBrick_Straight'), m('Wall_UnevenBrick_Window_Wide_Flat'), m('Wall_UnevenBrick_Window_Wide_Round'),
  m('Wall_UnevenBrick_Door_Round'), m('Wall_UnevenBrick_Door_Flat'),
  m('Corner_Exterior_Wood'),
  // roofs (ridge along z), floors, steps, borders, fences, props
  m('Roof_RoundTiles_4x4', 0.35), m('Roof_RoundTiles_4x6', 0.3), m('Roof_RoundTiles_4x8', 0.25), m('Roof_RoundTiles_6x6', 0.25),
  m('Roof_RoundTiles_6x8', 0.22), m('Roof_RoundTiles_8x8', 0.18),
  m('Floor_WoodDark'), m('Floor_UnevenBrick'),
  m('Prop_ExteriorBorder_Straight1'),
  m('Prop_WoodenFence_Single'), m('Prop_WoodenFence_Extension1'), m('Prop_Wagon', 0.5), m('Prop_Brick1'), m('Prop_Brick2'), m('Prop_Brick3'),
]);

export const VILLAGE = Object.freeze({
  url: '/models/village-kit.glb',
  // Build: colour textures 512 px WebP, roughness / ORM 128 px, normal maps dropped (outposts are small on screen).
  build: Object.freeze({ colorPx: 512, dataPx: 128, quality: 76 }),
  // Budget per outpost (merged per material), the Q.10 numbers plus the houses: checked by tests/village.test.js on the built glb.
  budget: Object.freeze({ meshesPerOutpost: 14, trianglesPerOutpost: 40000 }),
  metalCap: 0.1,
  roughnessMin: 0.7,
  modelOverhang: 0.5,            // m a roof reaches past the walls on every side
  // Retint: per kit material (source name) a colour multiplied onto its texture, then per building a tone picked from these lists.
  tint: Object.freeze({
    plaster: Object.freeze(['#c9b896', '#b9a98c', '#a99c84', '#c2ab88']),    // weathered sand and ash plaster
    brick: Object.freeze(['#9a7a62', '#8c7260', '#a08068']),                // dull clay
    timber: Object.freeze(['#7a6a58', '#6c5f50', '#837060']),               // grey, sun-bleached wood
    tiles: Object.freeze(['#7a6252', '#6f5d50', '#66594d', '#7c6448']),     // faded, soot-dulled terracotta and bleached timber-brown     // faded terracotta and rust, moss-dulled
    stone: Object.freeze(['#8d8a84', '#7f7c76', '#9a968c']),                // borders, floors, rubble
    wood: '#6f6252',                                                        // fences, supports, wagon
  }),
  // The textures are mid-brightness and the tints multiply them: a gain per palette (on the linear colour) brings them back up outdoors.
  gain: Object.freeze({ plaster: 2.5, brick: 3.0, timber: 3.2, tiles: 1.8, stone: 2.7, wood: 3.2 }),
  shade: Object.freeze({ lo: 0.86, hi: 1.08 }),   // per-module brightness spread
  broken: Object.freeze({ tileHoles: 0 }),
  fence: 'Prop_WoodenFence_Single',
  border: 'Prop_ExteriorBorder_Straight1',
  floor: Object.freeze({ wood: 'Floor_WoodDark', brick: 'Floor_UnevenBrick', lift: 0.03 }),
  // Wall module names per style: straight, windows, doors (the first of each list is the plain one).
  walls: Object.freeze({
    plaster: Object.freeze({ plain: ['Wall_Plaster_Straight', 'Wall_Plaster_Straight_Base'], window: ['Wall_Plaster_Window_Wide_Flat', 'Wall_Plaster_Window_Wide_Round', 'Wall_Plaster_Window_Thin_Round'], door: ['Wall_Plaster_Door_Round', 'Wall_Plaster_Door_Flat'] }),
    brick: Object.freeze({ plain: ['Wall_UnevenBrick_Straight'], window: ['Wall_UnevenBrick_Window_Wide_Flat', 'Wall_UnevenBrick_Window_Wide_Round'], door: ['Wall_UnevenBrick_Door_Round', 'Wall_UnevenBrick_Door_Flat'] }),
    timber: Object.freeze({ plain: ['Wall_Plaster_WoodGrid'], window: ['Wall_Plaster_Window_Wide_Flat'], door: ['Wall_Plaster_Door_Flat', 'Wall_Plaster_Door_Round'] }),
  }),
  // Roof model by footprint (short side x long side, metres); anything else is scaled from the nearest.
  roofs: Object.freeze({ '4x4': 'Roof_RoundTiles_4x4', '4x6': 'Roof_RoundTiles_4x6', '4x8': 'Roof_RoundTiles_4x8', '6x6': 'Roof_RoundTiles_6x6', '6x8': 'Roof_RoundTiles_6x8', '8x8': 'Roof_RoundTiles_8x8' }),
  ring: Object.freeze({ wall: 'Wall_UnevenBrick_Straight', rubble: ['Prop_Brick1', 'Prop_Brick2', 'Prop_Brick3'], rubblePerStub: 3 }),
  wagon: 'Prop_Wagon',
});

// How the layout's pieces are drawn from the kit (client/src/village-kit-logic.js). Presentation only.
export const VILLAGE_LOOK = Object.freeze({
  // Source material name -> palette list of VILLAGE.tint.
  materialTint: Object.freeze({ MI_Plaster: 'plaster', MI_Brick: 'brick', MI_UnevenBrick: 'brick', MI_RockTrim: 'stone', MI_WoodTrim: 'timber', MI_WoodTrim_Wear: 'timber', MI_RoundTiles: 'tiles', MI_MetalOrnaments: 'stone', MI_WindowGlass: 'stone' }),
  moduleWidth: 2,              // m: the kit's wall module (x from -1 to 1)
  moduleHeight: 3.1,           // m: its height
  moduleDepth: 0.4,            // m: its thickness (z from -0.3 to 0.1)
  moduleMidZ: -0.1,            // z of the middle of a wall module's thickness
  outward: 1,                  // +1: a wall module's front (+z) is its outer face; -1: turn it round
  ringDepthScale: 2.4,         // the ring wall is 1 m thick: the module is stretched in depth (front faces keep their texture)
  roofY: 3.0,                  // m: roof model origin above the floor
  roofTilt: Object.freeze([0.8, 1.2]),   // clamp on the roof's height scale
  brokenShare: 0.5,            // a broken roof covers this share of the ridge length
  brokenDrop: 0.9,             // its height scale factor
  cornerPost: 'Corner_Exterior_Wood',
  borderChance: 0.65,          // a solid module has a stone border at its foot
  dishChance: 0.35,            // a roofed building carries a satellite dish (props kit)
  dish: Object.freeze({ model: 'Prop_SatelliteDish', size: 1.3 }),
  rubble: Object.freeze({ scale: 2.6, perStub: 3, perWall: 1 }),
  fenceVariants: Object.freeze(['Prop_WoodenFence_Single', 'Prop_WoodenFence_Single', 'Prop_WoodenFence_Extension1']),
  wagonShift: 1.15,            // the wagon model's middle lies this far behind its origin (z)
});
