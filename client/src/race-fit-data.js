// M.3f: per-race model fitting (client visuals only; hitboxes and speeds stay in shared/races.js).
// The race GLBs are built once with Blender/MPFB; these numbers re-proportion them at load (race-fit.js) without a rebuild.
//   scale:  extra uniform scale on top of MODEL_SCALE (humanmodel.js), so the model's height sits next to the hitbox
//   thighK / shinK: vertical stretch of the thigh and of everything below the knee (the sum of both is kept about equal so the
//           hip stays where it was; the thigh/shin ratio comes down from about 1.2 to about 1.0, a human's, so the knees stop
//           pointing forward in a run)
//   cutBelowHip: Lumen only, metres (model units) under the hip joint below which the sculpted robe is removed (the procedural
//           coat of coat-data.js replaces its skirt)
export const RACE_FIT = {
  // Lumen: the model was 2.58 m against a 2.1 m hitbox; now about 2.2 m. Thigh 0.71 / shin 0.58 -> about 0.64 / 0.64.
  lumen: { scale: 0.86, thighK: 0.9, shinK: 1.12, cutBelowHip: 0.04 },
  // Graven: heavy and wide stays, only the legs change (thigh 0.74 / shin 0.63 -> 0.68 / 0.68).
  graven: { scale: 1, thighK: 0.92, shinK: 1.1 },
};
