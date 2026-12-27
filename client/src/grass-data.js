// GPU grass field tunables (grass-field.js). Data only; which rings a preset draws is PRESETS.grassRings in quality.js.
export const GRASS = Object.freeze({
  mapSize: 128,             // texels of the ground window that follows the camera (1 texel = 1 m; must exceed twice the largest ring)
  moveStep: 3,              // m the camera moves before the window scrolls
  height: [0.2, 0.52],      // m, blade length range
  width: 0.0125,             // m, half width of a blade at its root ...
  widthPerMetre: 0.00072,   // ... and at least this much per metre of distance: about a pixel, so far grass neither flickers nor turns into tusks
  tuftRadius: 0.2,          // m, spread of the blades of a tuft (rings scale it)
  lean: 0.55,               // how far tips hang over
  tussock: Object.freeze({ scale: 1.6, height: [0.55, 1.45] }),   // 1/m, and how much shorter and taller the blades of a tussock are
  comb: Object.freeze({ scale: 0.33, amount: 0.66 }),             // 1/m, and how far whole patches lie over
  straw: Object.freeze({ share: 0.13, color: [1.75, 1.3, 0.72] }),   // dead blades among the green ones, colour times brightness
  clump: 0.8,               // length variation over a few metres
  maxSlope: [0.42, 0.72],   // grass thins out between these gradients (rise over run)
  shaded: 0.62,             // how much thinner and shorter grass grows under closed trees
  fade: 0.62,               // fraction of a ring's radius where its blades start shrinking away
  wind: Object.freeze({ gust: 0.34, flutter: 0.06, speed: 1.15, scale: 0.055 }),
  push: Object.freeze({ radius: 1.15, amount: 0.6 }),  // blades part around the camera
  root: 0.34,               // brightness at the foot (self-shadowing) ...
  farRoot: 0.78,            // ... of the wide far blades, which must not read as dark spikes
  farTip: 1.08,
  tip: 1.42,                // ... and at the tip
  glow: 0.55,               // sunlight through the blades when looking towards the sun
});
