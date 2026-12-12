// Character readability look (V.4): faction armour tint, accent trim, rim light, hit flash, death dissolve and the ground
// contact blob. Data only; actor-look.js reads it and the per-preset fields in quality.js (rimLight, contactShadow).
// Palette follows artifacts/art-direction.md "Palette per faction": team colour appears on emissive trim only, large
// surfaces stay desaturated, and gold and ember never share an object.

export const FACTION_LOOK = Object.freeze({
  // Aurex Consortium (team 0): pale poured plates with graphite trim and gold accent bands and a cyan energy band on the chest (accent2).
  aurex: Object.freeze({
    plate: '#d2ccc0', trim: '#2b2f38', accent: '#ffcf5a', accent2: '#37e8ff', accentGlow: 1.7, rimTint: '#fff1d6',
    plateMix: 0.72,   // how far the armour texture is pulled to the plate colour (the texture still shades it)
    trimBelow: 0.06,   // texture luminance under which the armour reads as trim
  }),
  // The Unbound (team 1): dark scrap with rust, ember accent.
  unbound: Object.freeze({
    plate: '#51443e', trim: '#8a4a2e', accent: '#ff6a3d', accentGlow: 1.9, rimTint: '#ffb49a',
    plateMix: 0.72,
    trimBelow: 0.05,
  }),
});

// Hues (0..1) that tell the factions apart from a player colour (shared TEAM_SHADES are gold 0.07-0.13, ember 0.01-0.05).
export const FACTION_HUE = Object.freeze({ unboundMax: 0.06, aurexMax: 0.2 });

export const ACTOR_LOOK = Object.freeze({
  rimColor: '#cfe4ff',          // cold sky light on the silhouette edge (separates from grass and sunlit ground)
  rimPower: 2.6,                // fresnel falloff: higher = thinner rim
  rimFactionShare: 0.35,        // share of the faction tint mixed into the rim colour
  // Accent trim: bands in the model's bind pose, as fractions of its height (y) and half width (x).
  accent: Object.freeze({
    belt: [0.585, 0.605],        // waist band
    chest: [0.715, 0.735],       // chest band
    shoulder: [0.31, 0.5],       // |x| range (fraction of height) of the shoulder cap / upper arm
    shoulderY: [0.69, 0.76],
  }),
  hitFlash: 0.16,               // s (0.1-0.2)
  hitFlashStrength: 0.85,
  deathDelay: 0.3,              // s after the death message before the dissolve starts (the fall plays first)
  deathFade: 1.0,               // s the dissolve takes (0.8-1.2)
  deathEdge: 0.07,              // width of the glowing dissolve edge
  // Ground contact blob (Low): radius as a share of the race radius, strength and fade-out distance.
  blob: Object.freeze({ radiusScale: 1.25, opacity: 0.55, lift: 0.12, maxDist: 70 }),
});
