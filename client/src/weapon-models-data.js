// Weapon models (Q.8): which Quaternius Sci-Fi Modular Gun Pack model (CC0) is held for each weapon id, how it is sized and
// placed in the hand and in the first-person view, where the muzzle and the ejection port are, and how the faction palette and
// the tier change it. Data only; presentation only (stats, recoil and hit boxes live in shared/game/data.js and are untouched).
// Model space (the pack's): barrel along +X, up +Y, one unit is about 0.55 m of gun. `gunModel` (viewmodel.js) turns it into the
// game's convention (barrel along -Z, hand at the origin). Sockets are in model units, before the scale. If the file fails to
// load, or `?procgun` is in the URL, the procedural guns in viewmodel.js are used instead.

export const GUN_KIT = Object.freeze({
  url: '/models/gun-kit.glb',
  metalCap: 0.15, roughnessMin: 0.5,
});

/**
 * Faction palette. In the pack the "White" material is the light armour panelling and "Main" the orange accent stripes: `body`
 * replaces White, `trim` replaces Main and glows (stronger with tier), `glass` tints the sights' lenses.
 */
export const GUN_PALETTE = Object.freeze({
  aurex: { body: '#d9dfe8', trim: '#38e1ff', glass: '#38e1ff' },
  unbound: { body: '#8d7860', trim: '#ff7a3a', glass: '#ff7a3a' },
});

/**
 * Per model (pack model space, units): `grip` = the point that sits in the hand (pistol grip), `muzzle` = barrel tip,
 * `eject` = ejection port (right side of the receiver), `mount` = top rail where a sight or scope goes (null: none).
 */
export const MODEL_SOCKETS = Object.freeze({
  Pistol_1: { grip: [0.05, -0.04, 0], muzzle: [0.84, 0.33, 0], eject: [0.35, 0.36, 0.09], mount: null },
  Pistol_2: { grip: [0.05, -0.04, 0], muzzle: [0.84, 0.15, 0], eject: [0.3, 0.2, 0.06], mount: [0.3, 0.24, 0] },
  Pistol_3: { grip: [0.0, -0.12, 0], muzzle: [0.61, 0.17, 0], eject: [0.2, 0.2, 0.06], mount: [0.2, 0.29, 0] },
  AR_4: { grip: [0.0, -0.12, 0], muzzle: [0.91, 0.22, 0], eject: [0.25, 0.3, 0.07], mount: [0.15, 0.39, 0] },
  AR_3: { grip: [0.0, -0.12, 0], muzzle: [0.85, 0.28, 0], eject: [0.25, 0.3, 0.07], mount: [0.15, 0.43, 0] },
  Grenade_1: { grip: [0.0, -0.12, 0], muzzle: [0.77, 0.25, 0], eject: [0.2, 0.3, 0.07], mount: [0.1, 0.39, 0] },
  Grenade_2: { grip: [0.0, -0.12, 0], muzzle: [1.27, 0.34, 0], eject: [0.2, 0.4, 0.09], mount: [0.1, 0.53, 0] },
  Grenade_3: { grip: [0.0, -0.12, 0], muzzle: [0.59, 0.34, 0], eject: [0.0, 0.4, 0.07], mount: [0.0, 0.47, 0] },
  Sniper_2: { grip: [0.0, -0.12, 0], muzzle: [1.65, 0.29, 0], eject: [0.3, 0.35, 0.09], mount: [0.3, 0.47, 0] },
  Sniper_3: { grip: [0.0, -0.12, 0], muzzle: [1.53, 0.18, 0], eject: [0.3, 0.25, 0.05], mount: [0.3, 0.34, 0] },
  Grenade: { grip: [0, 0, 0], muzzle: [0.1, 0, 0], eject: [0, 0.16, 0], mount: null },
});

/**
 * Per weapon id: `scale` (metres per model unit), `hold` (metres, a fine offset of the gun in the hand), `view` (first-person
 * extra placement on top of the shared view-model root: `pos` metres, `rot` radians, `scale`), and `models` = [{ minTier, model }]
 * (the last entry whose minTier is not above the tier is held: tier upgrades swap the model).
 */
export const WEAPON_MODELS = Object.freeze({
  pistol: { scale: 0.3, hold: [0, 0, 0], view: { pos: [0.08, -0.03, -0.12], rot: [0.05, 0.1, 0], scale: 1.8 }, models: [{ minTier: 1, model: 'Pistol_2' }, { minTier: 4, model: 'Pistol_3' }] },
  carbine: { scale: 0.38, hold: [0, -0.05, -0.24], view: { pos: [0.1, -0.08, -0.15], rot: [0.05, 0.12, 0], scale: 1.5 }, models: [{ minTier: 1, model: 'AR_4' }, { minTier: 4, model: 'AR_3' }] },
  scatter: { scale: 0.36, hold: [0, -0.05, -0.24], view: { pos: [0.1, -0.08, -0.15], rot: [0.05, 0.12, 0], scale: 1.5 }, models: [{ minTier: 1, model: 'Grenade_1' }] },
  rail: { scale: 0.31, hold: [0, -0.05, -0.24], view: { pos: [0.1, -0.08, -0.15], rot: [0.05, 0.12, 0], scale: 1.5 }, models: [{ minTier: 1, model: 'Sniper_2' }, { minTier: 4, model: 'Sniper_3' }] },
  launcher: { scale: 0.4, hold: [0, -0.05, -0.24], view: { pos: [0.1, -0.08, -0.15], rot: [0.05, 0.12, 0], scale: 1.5 }, models: [{ minTier: 1, model: 'Grenade_3' }, { minTier: 4, model: 'Grenade_2' }] },
  mender: { scale: 0.28, hold: [0, 0, 0], view: { pos: [0.08, -0.03, -0.12], rot: [0.05, 0.1, 0], scale: 1.8 }, models: [{ minTier: 1, model: 'Pistol_1' }] },
  grenade: { scale: 0.5, hold: [0, 0, 0], view: { pos: [0.1, -0.08, -0.15], rot: [0.05, 0.12, 0], scale: 1.5 }, models: [{ minTier: 1, model: 'Grenade' }] },
});

/** Tier look (tier 1 to 5, as items-data.js TIERS): `glow` = strength of the faction-trim glow, `sight` = part on the top rail (or null). */
export const TIER_LOOK = Object.freeze({
  1: { glow: 0, sight: null },
  2: { glow: 0.25, sight: null },
  3: { glow: 0.5, sight: 'Sight_1' },
  4: { glow: 0.8, sight: 'Scope_1' },
  5: { glow: 1.2, sight: 'Scope_2' },
});
/** Size of a sight part relative to the gun model (the parts are modelled at gun scale). */
export const SIGHT_SCALE = 0.8;

/** Every glTF node baked into client/public/models/gun-kit.glb (the build script, tools/guns/build-gun-kit.mjs, reads this): the weapon models and the sights. */
export const KIT_MODELS = Object.freeze([...new Set([
  ...Object.values(WEAPON_MODELS).flatMap((w) => w.models.map((e) => e.model)),
  ...Object.values(TIER_LOOK).map((l) => l.sight).filter(Boolean),
])]);
