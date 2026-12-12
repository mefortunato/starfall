// Props kit tunables (Q.10): which Quaternius Sci-Fi Essentials Kit models (CC0) dress the outposts and cities and stand in
// for loot crates, deployed mines, grenades in flight and the stim / repair flashes; how each is sized; how the offline build
// (tools/props/build-essentials-kit.mjs) shrinks them. Data only. Presentation only: hit boxes, colliders and rules are
// untouched (outpost crates are scaled to fit their existing box, city crates keep their `b.solid`). Every slot below maps to a
// model name or to null, which means "keep the procedural prop"; the same happens for every slot when the file fails to
// load or `?procprops` is in the URL. Names follow the pack's own (Prop_*), which are plain object names.

const m = (name, ratio = 1, sloppy = false) => Object.freeze({ name, ratio, sloppy });

/**
 * Every model baked into client/public/models/props-kit.glb. `ratio` = share of triangles kept by the build (1 = untouched);
 * `sloppy` lets the build fall back to meshopt's grid mode when the UV seams stop the normal one (plain boxes only: it smears textures).
 */
export const KIT_MODELS = Object.freeze([
  m('Prop_Crate', 0.2, true), m('Prop_Crate_Large', 0.25, true), m('Prop_Crate_Tarp', 0.6), m('Prop_Crate_Tarp_Large', 0.5),
  m('Prop_Barrel1', 0.35), m('Prop_Barrel2_Closed', 0.2), m('Prop_Barrel2_Open', 0.2),
  m('Prop_Chest', 0.5), m('Prop_Ammo_Closed', 0.8),
  m('Prop_Locker'), m('Prop_Shelves_WideShort', 0.35), m('Prop_Shelves_WideTall', 0.25), m('Prop_Desk_Medium'), m('Prop_Chair'),
  m('Prop_SatelliteDish', 0.5),
  m('Prop_Mine', 0.8), m('Prop_Grenade'), m('Prop_HealthPack', 0.7), m('Prop_Syringe'), m('Prop_KeyCard'),
]);

export const PROPKIT = Object.freeze({
  url: '/models/props-kit.glb',
  metalCap: 0.1,             // the kit's metal reads black without an environment map: cap the glTF metalness at this
  trimGain: 1.9,             // brightness multiplier on the dark trim-sheet materials (lockers, shelves, desks) so they read outdoors
  roughnessMin: 0.55,        // and keep it from looking wet

  lootGlow: 0.75,            // self-light of a loot crate model in its kind's colour (the old crates glowed; rewards must read at a glance)

  // Loot crates (items-view.js crateModel): crate kind -> model and the longest side it is drawn at (metres). null = procedural.
  // The ground ring and the tier-coloured beam stay, so the kind and best tier still read; the old glow trim is dropped with the box.
  loot: Object.freeze({
    crate: Object.freeze({ model: 'Prop_Ammo_Closed', size: 1.15 }),
    kill: Object.freeze({ model: 'Prop_Chest', size: 1.25 }),
    supply: Object.freeze({ model: 'Prop_Crate_Tarp', size: 1.0 }),
    backpack: null,          // no matching model in the pack: keep the procedural pack
  }),

  // Outposts (systems/outposts-view.js). A crate piece (a box of hx x hz x h in the ruin data) is drawn as one of these, scaled
  // uniformly to fit inside that box; long pieces (one side > 1.45 x the other) take the large models.
  outpostCrate: Object.freeze({
    square: Object.freeze([Object.freeze({ name: 'Prop_Crate', weight: 4 }), Object.freeze({ name: 'Prop_Crate_Tarp', weight: 1.5 })]),
    long: Object.freeze([Object.freeze({ name: 'Prop_Crate_Large', weight: 3 }), Object.freeze({ name: 'Prop_Crate_Tarp_Large', weight: 1.5 })]),
    longRatio: 1.45,
    fit: 1.0,                // fraction of the box the model fills
  }),
  // The two rusted drums of the clearing and the extra dressing placed with a separate seeded stream (so the old placement
  // is unchanged). `size` = height in metres.
  outpostDrums: Object.freeze([
    Object.freeze({ name: 'Prop_Barrel1', weight: 2, size: 0.95 }), Object.freeze({ name: 'Prop_Barrel2_Closed', weight: 2, size: 0.8 }),
    Object.freeze({ name: 'Prop_Barrel2_Open', weight: 1, size: 1.0 }),
  ]),
  outpostExtras: Object.freeze({
    seedSalt: 0x5a1d,
    count: [2, 4],           // pieces of dressing per outpost (inclusive range)
    radius: 16,              // m from the outpost centre
    pad: 1.2,                // m kept clear of every wall / crate footprint
    tilt: 0.06,              // rad of random lean (they have sat there a while)
    list: Object.freeze([
      Object.freeze({ name: 'Prop_Locker', weight: 2, size: 2.0, lean: 0.35 }),
      Object.freeze({ name: 'Prop_Shelves_WideShort', weight: 1.5, size: 1.2, lean: 0.2 }),
      Object.freeze({ name: 'Prop_Crate_Tarp', weight: 1, size: 1.2, lean: 0.1 }),
      Object.freeze({ name: 'Prop_Chest', weight: 1, size: 0.9, lean: 0.1 }),
      Object.freeze({ name: 'Prop_Chair', weight: 0.7, size: 1.0, lean: 0.4 }),
    ]),
  }),

  // Cities (cities/unbound.js crate() and barrel(); cities/*.js dressing). size = height of a crate (the city crate()
  // call passes its edge length `s`) or of a barrel.
  cityCrate: Object.freeze([Object.freeze({ name: 'Prop_Crate', weight: 4 }), Object.freeze({ name: 'Prop_Crate_Tarp', weight: 1 })]),
  cityBarrel: Object.freeze({ list: Object.freeze([Object.freeze({ name: 'Prop_Barrel1', weight: 2 }), Object.freeze({ name: 'Prop_Barrel2_Closed', weight: 2 }), Object.freeze({ name: 'Prop_Barrel2_Open', weight: 1 })]), size: 1.15 }),
  cityDish: Object.freeze({ model: 'Prop_SatelliteDish', size: 1.9 }),   // the Unbound's roof dishes (cities/unbound.js miniDish)
  // Extra dressing at the Aurex gates and the Cinderhold market, in each city's local frame, drawn by the city builders.
  cityDressing: Object.freeze({
    clusters: Object.freeze({
      aurexGate: Object.freeze([
        Object.freeze({ name: 'Prop_Locker', size: 2.1, x: -3.2, z: 0, ry: 0 }), Object.freeze({ name: 'Prop_Locker', size: 2.1, x: -1.9, z: 0.1, ry: 0.06 }),
        Object.freeze({ name: 'Prop_Desk_Medium', size: 0.9, x: 2.6, z: 0.4, ry: Math.PI }), Object.freeze({ name: 'Prop_Chair', size: 1.0, x: 2.6, z: -0.7, ry: 0.3 }),
      ]),
      aurexPad: Object.freeze([
        Object.freeze({ name: 'Prop_Crate_Large', size: 1.1, x: 0, z: 0, ry: 0.2 }), Object.freeze({ name: 'Prop_Crate', size: 1.0, x: 2.1, z: 0.4, ry: -0.3 }),
        Object.freeze({ name: 'Prop_Barrel2_Closed', size: 0.8, x: -1.6, z: 0.9, ry: 0 }),
      ]),
      cinderhold: Object.freeze([
        Object.freeze({ name: 'Prop_Shelves_WideTall', size: 2.4, x: 0, z: -2.7, ry: Math.PI }), Object.freeze({ name: 'Prop_Chest', size: 0.9, x: -3.1, z: -1.8, ry: 0.5 }),
      ]),
    }),
  }),

  // Effects (items-view.js AbilityFx, effects.js projectiles): the model drawn for each deployed item / flash. size = longest side.
  effects: Object.freeze({
    'utility.mine': Object.freeze({ model: 'Prop_Mine', size: 0.55, ground: true }),      // armed mine sitting on the ground
    'utility.stim': Object.freeze({ model: 'Prop_Syringe', size: 0.55, ground: false }),   // a syringe that hovers while the ring expands
    'utility.repair': Object.freeze({ model: 'Prop_HealthPack', size: 0.55, ground: false }),
    grenade: Object.freeze({ model: 'Prop_Grenade', size: 0.32, ground: false }),         // the grenade in flight
  }),
  // Pickups the match has no item or visual for yet; the model is ready for when it does (key cards for locked vaults).
  reserved: Object.freeze({ keycard: 'Prop_KeyCard' }),
});

/** Names of every model the data points at (for the build and the tests). */
export function referencedModels() {
  const s = new Set();
  const add = (n) => { if (n) s.add(n); };
  for (const v of Object.values(PROPKIT.loot)) add(v?.model);
  for (const list of [PROPKIT.outpostCrate.square, PROPKIT.outpostCrate.long, PROPKIT.outpostDrums, PROPKIT.outpostExtras.list, PROPKIT.cityCrate, PROPKIT.cityBarrel.list]) for (const e of list) add(e.name);
  for (const c of Object.values(PROPKIT.cityDressing.clusters)) for (const e of c) add(e.name);
  add(PROPKIT.cityDish.model);
  for (const v of Object.values(PROPKIT.effects)) add(v.model);
  for (const n of Object.values(PROPKIT.reserved)) add(n);
  return [...s];
}
