// Daylight look of K-7 (V.2c): lighting, fog and sky colours. Data only; render code reads these and
// the per-preset fields in quality.js (exposure, cloud detail, tree and pond ranges). A balance or
// art pass edits this file, not the logic.

export const LOOK = Object.freeze({
  // Clear mid-afternoon: warm white sun at about 45 degrees, sky-blue fill over green-brown bounce.
  sun: Object.freeze({ color: '#fff1d6', intensity: 3.1, dir: [0.55, 0.7, -0.45] }),
  hemisphere: Object.freeze({ sky: '#a9cdf0', ground: '#6f6a45', intensity: 1.35 }),
  // Aerial perspective: pale blue-grey haze so hills layer in depth (distances are for the 420 m reference).
  fog: Object.freeze({
    color: '#cddde9',
    soldier: Object.freeze({ near: 120, far: 420 }),
    commander: Object.freeze({ near: 260, far: 900 }),
  }),
  sky: Object.freeze({
    top: '#3f7fc6', mid: '#82b4e2', horizon: '#cddde9',
    sunColor: '#fff4dc', sunDisc: 5, sunGlow: 0.35,
    cloudColor: '#ffffff', cloudShade: '#aebfd2', cloudCover: 0.5, cloudSoftness: 0.22, cloudHeight: 0.6, cloudSpeed: 0.004,
    // K-7's gas giant, a pale ghost in the daytime sky.
    planet: Object.freeze({ position: [-420, 230, -520], opacity: 0.5, tint: '#dcd2f0' }),
  }),
});
