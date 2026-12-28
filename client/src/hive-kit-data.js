// The Vey hive model (V.11): numbers for client/public/models/vey-hive.glb, built by tools/creatures/build-hive.mjs from the
// source art in art/vey-hive/. Data only, presentation only: nest radii, packs and rules stay in shared/game/nests.js.

export const HIVE_URL = '/models/vey-hive.glb';

export const HIVE = Object.freeze({
  // look (metres are fractions of the drawn radius, VIEW.nestRadius in aliens-view.js)
  reach: 1.08,          // the roots end this far out
  squash: 0.85,         // height against the generated model, which came out taller than the concept art
  sink: 0.05,           // how deep the foot sits in the ground, so slopes show no gap
  eggRing: 1.16,        // the loose eggs stand just outside the roots
  roughness: 0.62,
  tint: '#ffffff', gain: 1.55,    // brightness of the painted colours: the light is low and warm, and the chitin is dark
  glow: 1.1,            // strength of the lime sacs and the mouth
  pulse: 0.22, pulseSpeed: 1.7,   // they beat slowly: share of the glow, radians per second
  dead: Object.freeze({ tint: '#8f8880', gain: 1.5, roughness: 0.95 }),   // a cleared hive: a dull husk with no glow
  // The Broodmother stands in its mouth: her feet this far up and her size, both against the drawn radius (her model is CREATURE_MODELS.broodmother.height tall).
  brood: Object.freeze({ rise: 0.42, size: 1 / 4.5 }),
  farAt: 9,             // the thin model takes over this many radii away
});

/** What tools/creatures/build-hive.mjs makes. */
export const HIVE_BUILD = Object.freeze({
  triangles: [9000, 3000],   // near and far model
  texture: 1024, quality: 86,
  fill: 0.16,                // share of the painted colour in the glow map, so the shaded side is not a black silhouette
  // Which texels are lime (they get the glow): bright, and yellow-green rather than bark, bone or chitin. The generator painted
  // them too yellow; redGain pulls them back to the lime of the concept art.
  lime: Object.freeze({ min: 80, blueMax: 0.68, redMin: 0.86, redMax: 1.14, redGain: 0.82 }),
});
