// Daylight look of K-7 (V.2c): lighting, fog and sky colours. Data only; render code reads these and
// the per-preset fields in quality.js (exposure, cloud detail, tree and pond ranges). A balance or
// art pass edits this file, not the logic.

export const LOOK = Object.freeze({
  // Late golden hour: a low amber sun rakes across the land so every rock, wall and soldier throws a long shadow, against
  // cool blue sky fill. Elevation is about 27 degrees: lower would put the sunken keeps in shade.
  sun: Object.freeze({ color: '#ffdab2', intensity: 4.6, dir: [0.74, 0.47, -0.52] }),
  hemisphere: Object.freeze({ sky: '#93b4e0', ground: '#6e5a44', intensity: 1.35 }),
  // Aerial perspective: the haze colour away from the sun; towards it the haze takes sky.sunHazeColor (atmosphere.js).
  fog: Object.freeze({
    color: '#aebfd0',
    soldier: Object.freeze({ near: 60, far: 470 }),
    commander: Object.freeze({ near: 260, far: 950 }),
    maxFar: 0.94,           // the far fog never fully hides a ridge: silhouettes keep a trace of their own tone
    mist: Object.freeze({ density: 0.0021, falloff: 0.075, base: 4, max: 0.42 }), // ground mist: thick in hollows, thin on the heights
  }),
  sky: Object.freeze({
    top: '#48709c', mid: '#83a3c0', horizon: '#aebfd0',
    sunColor: '#ffe2b4', sunDisc: 26, sunGlow: 0.22,
    sunHazeColor: '#ffbe7d', sunHazeStrength: 0.92,
    groundColor: '#4d4436',
    // Clouds: a photographed layer (tools/sky/build-clouds.py) relit by this sun. `sunU` is where the photo's sun stood; the
    // layer is turned so that it meets ours. It sways by `drift` rad over `period` s: slow enough to keep the light right.
    clouds: Object.freeze({
      map: '/textures/sky_clouds.webp', mapFull: '/textures/sky_clouds_hd.webp', sunU: 0.5951, pow: 0.75,
      lit: '#fff1de', litSun: '#ffdcae', shade: '#8794ad', gain: 1.16, drift: 0.16, period: 900,
      cut: [0.16, 0.97],    // coverage read as clear sky .. solid cloud (the photo leaves a faint outline below the first)
      depth: 1.7,           // contrast between lit tops and shaded bases
      haze: [0.03, 0.3],    // elevation over which clouds sink into the haze
      lining: 0.45,          // bright rims of thin cloud near the sun
    }),
    // Mountain silhouettes on the horizon, far beyond the map: [elevation, noise frequency, haze 0..1] per range, far to near.
    ridges: Object.freeze([Object.freeze([0.085, 5.2, 0.88]), Object.freeze([0.05, 8.5, 0.78])]),
    ridgeColor: '#4d5f7c',
    // K-7's ringed gas giant, lit by the same sun and fading into the haze.
    planet: Object.freeze({
      position: [-430, 265, -470], radius: 92, opacity: 0.72, bands: ['#8f7fb2', '#d9c8e4', '#f3e6ea'], ring: '#d9d3dc', ringRange: [1.38, 2.15], ringShadow: 0.68,
    }),
  }),
  // Exposure under trees: up to 1 + gain where the canopy is closed, for eyes lower than `height` m (none above the second).
  adapt: Object.freeze({ gain: 0.55, height: [4, 9], seconds: 0.9 }),
  lighting: Object.freeze({
    ibl: Object.freeze({
      intensity: 0.85,       // environment map strength when preset.ibl is true
      hemiScaleWithIbl: 1, // trim hemisphere fill when IBL supplies sky/ground bounce
      sunGlow: 6.0,          // HDR sun lobe intensity baked into the PMREM cubemap
      sunPower: 256,         // sharpness of the HDR sun lobe for metallic speculars
    }),
    csm: Object.freeze({
      maxFarSoldier: 210,    // m: farthest shadow cascade in soldier view
      maxFarCommander: 380,  // m: farthest shadow cascade in commander top-down view
      lightMargin: 160,      // m: extra depth behind the frustum for tall casters (the low sun needs more)
      mode: 'practical',     // 'practical' | 'uniform' | 'logarithmic'
      fade: true,
      bias: -0.0004,
      normalBias: 0.05,
    }),
  }),
});
