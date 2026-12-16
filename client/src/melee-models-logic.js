// Pure mapping of a melee weapon id (and tier) to a pack model and its sockets for the Q.9 melee kit. No three.js, no DOM, so
// tests import it directly. Data in melee-models-data.js. Tier clamping and the `?proc` switch follow weapon-models-logic.js.

import { WEAPON_MODELS, MODEL_SOCKETS, MELEE_TIER_LOOK, ROLE_GLOW } from './melee-models-data.js';
import { clampTier } from './weapon-models-logic.js';

/** True when `?procmelee` is in a query string (force the procedural melee weapons). */
export function procMeleeRequested(search) { return /(^|[?&])procmelee(=|&|$)/.test(search || ''); }

/** The entry ({ minTier, model, scale? }) held for a melee weapon at a tier, or null (no kit model: keep the procedural weapon). */
export function entryFor(weapon, tier = 1) {
  const w = WEAPON_MODELS[weapon];
  if (!w) return null;
  const t = clampTier(tier);
  let found = null;
  for (const e of w.models) if (e.minTier <= t) found = e;
  return found;
}

/** The model name held for a melee weapon at a tier, or null. */
export function meleeModelFor(weapon, tier = 1) { return entryFor(weapon, tier)?.model ?? null; }

/**
 * Everything the builder needs: { weapon, tier, model, scale, grip, negGrip, tip, tilt, offset, view, glow, mats }.
 * Null for weapons with no entry (guns, the mender, the grenade).
 */
export function meleeSpec(weapon, tier = 1) {
  const w = WEAPON_MODELS[weapon], e = entryFor(weapon, tier);
  if (!w || !e) return null;
  const sock = MODEL_SOCKETS[e.model];
  if (!sock) return null;
  const t = clampTier(tier);
  return {
    weapon, tier: t, model: e.model, scale: w.scale * (e.scale ?? 1), grip: sock.grip.slice(), negGrip: sock.grip.map((v) => -v),
    tip: sock.tip.slice(), tilt: w.tilt, offset: w.hold.slice(), view: w.view, glow: MELEE_TIER_LOOK[t].glow, mats: sock.mats,
  };
}

/** Every model name a melee weapon can show across all tiers. */
export function meleeModelsOf(weapon) { return (WEAPON_MODELS[weapon]?.models || []).map((e) => e.model); }

/** Emissive intensity of a palette role at a tier glow. */
export function roleIntensity(role, glow = 0) {
  const g = ROLE_GLOW[role];
  return g ? g.base + glow * g.perGlow : 0;
}
