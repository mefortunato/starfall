// Tunable numbers of the inventory system (shared/game/systems/inventory.js): pickup and equip
// distances, crate lifetimes, and the parameters of the item effects it implements. The item
// catalog itself (bases, traits, effect values) lives in items-data.js.

export const INVENTORY = {
  // Pickup range in metres from the soldier to a crate (DESIGN §4: F within 3 m). The
  // pickupRadius item effect (Scavenger Chip) adds to it.
  pickupRange: 3,
  // Soldier slots can be changed while dead, or within this many metres of the edge of an own
  // complete spawn structure (stronghold or relay).
  equipRadius: 12,
  // Items up to this tier can be equipped, swapped or unequipped anywhere on the playfield; higher tiers only at an own
  // stronghold, relay or outpost structure (within equipRadius of its edge) or while dead (D.1 part 2, DESIGN §4).
  freeSwapMaxTier: 2,
  // Seconds a crate lies in the world before it despawns (null = until picked clean).
  crateTtl: 120,        // items dropped by hand
  backpackTtl: 60,     // a dead soldier's found items
  // Most crates in the world at once; past it the oldest despawns.
  maxCrates: 120,
  // Flat regeneration (hp/s) per +100% of the regen stat for races with no regeneration of their
  // own, so a Lumen Mantle or Self-Mending trait does something for every race. Starts, like
  // racial regeneration, regenDelay seconds after the last hit.
  flatRegen: 3,
  regenDelay: 2,
  // Most damage reduction pylonGuard and lastStand may add together (1 = immune).
  maxReduction: 0.6,
};
