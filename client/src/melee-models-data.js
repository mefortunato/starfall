// Melee weapon models (Q.9): which Quaternius "Medieval Weapons" model (CC0) is held for each melee weapon id, how it is sized
// and placed in the hand and in the first-person view, and how the faction palette and the tier change it. Data only;
// presentation only (stats, swings and hit boxes live in shared/game/ and action-anim-data.js and are untouched).
// Model space (the pack's): the blade or haft points along +Y, the grip is near the origin, the flat of a blade faces +-Z and its
// edge runs along X; one unit is about 0.15 m for swords. `meleeModel` (melee-models.js) turns it into the game's convention
// (the blade along -Z, edge up and down, hand at the origin). Sockets are in model units, before the scale. If the kit file
// fails to load, or `?procmelee` is in the URL, the procedural melee models in viewmodel.js are used instead.

export const MELEE_KIT = Object.freeze({
  url: '/models/melee-kit.glb',
  metalCap: 0.55, roughnessMin: 0.35,
});

/**
 * Faction palette by role. Every pack material is mapped to a role per weapon (WEAPON_MODELS.mats); `glow` roles are emissive
 * in the faction trim, stronger with tier. `steel` and `edge` are the plain blade metal, `dark` the guard and fittings,
 * `grip` the hilt and haft wrapping, `trim` the faction accent.
 */
export const MELEE_PALETTE = Object.freeze({
  aurex: { steel: '#c9d2dd', edge: '#eef3f8', dark: '#2a3040', grip: '#3a4458', trim: '#38e1ff', core: '#f4ffff' },
  unbound: { steel: '#a59a8c', edge: '#cfc4b4', dark: '#2a2420', grip: '#5a4636', trim: '#ff7a3a', core: '#fff0e0' },
});

/** How strongly each role glows: emissive intensity = base + tierGlow * perGlow (0 = not emissive). */
export const ROLE_GLOW = Object.freeze({
  steel: { base: 0, perGlow: 0 }, edge: { base: 0, perGlow: 0.12 }, dark: { base: 0, perGlow: 0 }, grip: { base: 0, perGlow: 0 },
  trim: { base: 0.5, perGlow: 1 }, core: { base: 2.2, perGlow: 0.6 },
  blade: { base: 0.8, perGlow: 0.45 },   // an energy blade body (the faction trim colour)
});

const SWORD_MATS = { Steel: 'steel', LightSteel: 'edge', DarkSteel: 'dark', DarkWood: 'grip', LightWood: 'grip', Gold: 'trim', LightGold: 'trim' };

/**
 * Per model (pack model space, units): `grip` = the point that sits in the hand, `tip` = the far end of the blade or head,
 * `mats` = which role each pack material plays.
 */
export const MODEL_SOCKETS = Object.freeze({
  Sword: { grip: [0, 0, 0], tip: [0, 4.6, 0], mats: SWORD_MATS },
  Sword_Golden: { grip: [0, 0, 0], tip: [0, 5.3, 0], mats: SWORD_MATS },
  Sword_2: { grip: [0, 0, 0], tip: [0, 4.5, 0], mats: { ...SWORD_MATS, Steel: 'blade', LightSteel: 'core' } },
  Sword_Big: { grip: [0, 0.5, 0], tip: [0, 6.1, 0], mats: { ...SWORD_MATS, Steel: 'blade', LightSteel: 'core' } },
  Hammer_Small: { grip: [0, 0, 0], tip: [0, 3.1, 0], mats: { ...SWORD_MATS, LightSteel: 'trim' } },
  Hammer_Double: { grip: [0, 0, 0], tip: [0, 3.2, 0], mats: { ...SWORD_MATS, LightSteel: 'trim' } },
});

/**
 * Per weapon id: `scale` (metres per model unit), `hold` (metres, a fine offset in the hand), `tilt` (radians about X, the
 * blade rises a little as the procedural model's does), `view` (first-person placement on top of the shared view-model root:
 * `pos` metres, `rot` radians, `scale`), and `models` = [{ minTier, model, scale? }] (the last entry whose minTier is not above
 * the tier is held: tier upgrades swap the model; `scale` multiplies the weapon scale for that entry).
 */
export const WEAPON_MODELS = Object.freeze({
  blade: { scale: 0.15, hold: [0, 0, 0], tilt: 0.35, view: { pos: [0.1, -0.02, -0.1], rot: [0, 0, 0], scale: 1.2 }, models: [{ minTier: 1, model: 'Sword' }, { minTier: 4, model: 'Sword_Golden' }] },
  arcblade: { scale: 0.15, hold: [0, 0, 0], tilt: 0.35, view: { pos: [0.1, -0.02, -0.1], rot: [0, 0, 0], scale: 1.2 }, models: [{ minTier: 1, model: 'Sword_2' }, { minTier: 4, model: 'Sword_Big', scale: 0.85 }] },
  breaker: { scale: 0.2, hold: [0, 0, 0], tilt: 0.5, view: { pos: [0.1, -0.02, -0.1], rot: [0, 0, 0], scale: 1 }, models: [{ minTier: 1, model: 'Hammer_Small' }, { minTier: 4, model: 'Hammer_Double' }] },
  // The Breach Ram: a bigger hammer held lower than the Breaker, so it reads as a heavy siege ram; the double head at tier 4.
  ram: { scale: 0.26, hold: [0, -0.02, 0], tilt: 0.25, view: { pos: [0.12, -0.06, -0.08], rot: [0, 0, 0], scale: 1.05 }, models: [{ minTier: 1, model: 'Hammer_Small', scale: 1.25 }, { minTier: 4, model: 'Hammer_Double', scale: 1.1 }] },
});

/** Tier look (tier 1 to 5, as items-data.js TIERS): `glow` = strength of the faction-trim glow. */
export const MELEE_TIER_LOOK = Object.freeze({
  1: { glow: 0 }, 2: { glow: 0.25 }, 3: { glow: 0.5 }, 4: { glow: 0.8 }, 5: { glow: 1.2 },
});

/** Every glTF node baked into client/public/models/melee-kit.glb (tools/melee/build-melee-kit.mjs reads this). */
export const MELEE_KIT_MODELS = Object.freeze([...new Set(Object.values(WEAPON_MODELS).flatMap((w) => w.models.map((e) => e.model)))]);
