// Pure mapping of weapon id (and tier) to a gun model, its parts and sockets for the Q.8 gun kit. No three.js, no DOM, so
// tests import it directly. Data in weapon-models-data.js.

import { WEAPON_MODELS, MODEL_SOCKETS, TIER_LOOK, SIGHT_SCALE } from './weapon-models-data.js';

/** True when `?procgun` is in a query string (force the procedural guns). */
export function procGunRequested(search) { return /(^|[?&])procgun(=|&|$)/.test(search || ''); }

/** Tier clamped to 1..5 (anything else is tier 1). */
export function clampTier(tier) { const t = Math.floor(Number(tier)); return t >= 1 ? Math.min(5, t) : 1; }

/** The model name held for a weapon at a tier, or null (no kit model: keep the procedural gun). */
export function modelFor(weapon, tier = 1) {
  const w = WEAPON_MODELS[weapon];
  if (!w) return null;
  const t = clampTier(tier);
  let model = null;
  for (const e of w.models) if (e.minTier <= t) model = e.model;
  return model;
}

/**
 * Everything the builder needs: { weapon, tier, model, scale, grip, negGrip, offset, muzzle, eject, view, glow, parts[] }.
 * `parts` are extra models (sights and scopes by tier) as { name, at, scale } in model units. Null for weapons with no entry.
 */
export function gunSpec(weapon, tier = 1) {
  const w = WEAPON_MODELS[weapon];
  const model = modelFor(weapon, tier);
  if (!w || !model) return null;
  const t = clampTier(tier), sock = MODEL_SOCKETS[model], look = TIER_LOOK[t];
  if (!sock) return null;
  const parts = [];
  if (look.sight && sock.mount) parts.push({ name: look.sight, at: sock.mount.slice(), scale: SIGHT_SCALE });
  return {
    weapon, tier: t, model, scale: w.scale, grip: sock.grip.slice(), negGrip: sock.grip.map((v) => -v), offset: w.hold.slice(),
    muzzle: sock.muzzle.slice(), eject: sock.eject.slice(), view: w.view, glow: look.glow, parts,
  };
}

/** Every model name a weapon can show across all tiers (the build script and the tests check these exist in the kit). */
export function modelsOf(weapon) { return (WEAPON_MODELS[weapon]?.models || []).map((e) => e.model); }

/**
 * Gear tier shown on the gun in hand: the highest tier among the equipped weapon mods that fit `weapon`.
 * `items` = [{ base, tier }], `getBase(id)` = the item catalog lookup (shared/game/items.js); 1 when no mod fits.
 */
export function weaponTier(items, weapon, getBase) {
  let tier = 1;
  for (const it of items || []) {
    const b = it && getBase(it.base);
    if (b && b.kind === 'mod' && b.fits === weapon) tier = Math.max(tier, clampTier(it.tier));
  }
  return tier;
}
