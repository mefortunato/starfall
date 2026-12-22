// Tier materials and default sets of the worn armour. Pure data (no three.js) so shared and test code can import it.
// The armour models are per family in client/public/models/soldier (tools/characters/soldiers/families.py); soldier-data.js has their paint.

import { ARMOR_PIECES } from '../../shared/game/items-data.js';

export { ARMOR_PIECES };

/**
 * Q.5: Tier visual progression (1 Standard .. 5 Relic).
 * Changes trim colour/metalness/emissive and glow/visor emissive intensity.
 *   trimTint: optional hex color override or blend toward brighter metallic/energy trim
 *   trimMetal: metalness delta (clamped 0..1)
 *   trimRough: roughness delta (clamped 0.05..1)
 *   trimEmissive: emissive intensity on trim (0 at tier 1-2, subtle at 3, brighter at 4-5)
 *   glowScale: multiplier on faction glow emissiveIntensity
 *   visorScale: multiplier on faction visor emissiveIntensity
 */
export const TIER_VISUALS = Object.freeze({
  1: { name: 'Standard', trimMetal: -0.15, trimRough: 0.15, trimEmissive: 0, glowScale: 0.25, visorScale: 0.7 },
  2: { name: 'Refined', trimMetal: 0.0, trimRough: 0.0, trimEmissive: 0.05, glowScale: 0.65, visorScale: 0.9 },
  3: { name: 'Superior', trimMetal: 0.1, trimRough: -0.08, trimEmissive: 0.22, glowScale: 1.1, visorScale: 1.15 },
  4: { name: 'Prototype', trimMetal: 0.15, trimRough: -0.14, trimEmissive: 0.45, glowScale: 1.55, visorScale: 1.4 },
  5: { name: 'Relic', trimMetal: 0.2, trimRough: -0.2, trimEmissive: 0.8, glowScale: 2.1, visorScale: 1.75 },
});

/** Default full-set family for a race when previewing outside a match (e.g. race picker). */
export const RACE_DEFAULT_FAMILY = Object.freeze({
  terran: 'weave',
  graven: 'graven',
  lumen: 'lumen',
  kestrel: 'kestrel',
});

/** Build a full-set `worn` map `{ head: { f, t }, ... }` for previews and sheets. */
export function fullSetWorn(family = 'weave', tier = 1) {
  const out = {};
  for (const piece of ARMOR_PIECES) out[piece] = { f: family, t: tier };
  return out;
}
