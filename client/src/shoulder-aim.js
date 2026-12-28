// Where the crosshair points when the camera stands behind and beside the soldier (camera-rig.js). Attacks leave the soldier's
// eye, not the camera, so the ray that goes to the match is turned to meet the crosshair's line at the first thing on it. Pure.

import { rayCylinder } from '../../shared/game/ray.js';

/**
 * The first point on the crosshair's line, [x, y, z]. The line starts level with the soldier's eye, so nothing between the camera
 * and the soldier's back counts. `trace(o, d, range)` → { t } knows walls and soldiers, `bodies` are the creatures and pets
 * ({ x, y, z (feet), radius, h }). Never closer than `min` m: nearer, the two lines would cross at a silly angle.
 */
export function crosshairPoint({ eye, cam, fwd, trace, bodies = [], range, min = 0 }) {
  const skip = Math.max(0, (eye[0] - cam[0]) * fwd[0] + (eye[1] - cam[1]) * fwd[1] + (eye[2] - cam[2]) * fwd[2]);
  const from = cam.map((v, i) => v + fwd[i] * skip);
  let t = trace(from, fwd, range).t;
  for (const b of bodies) {
    const at = rayCylinder(from, fwd, b, b.radius, b.h, t);
    if (at !== null && at < t) t = at;
  }
  t = Math.max(min, t);
  return from.map((v, i) => v + fwd[i] * t);
}

/** Unit vector from the eye to a point. */
export function dirTo(eye, at) {
  const v = at.map((x, i) => x - eye[i]), l = Math.hypot(...v) || 1;
  return v.map((x) => x / l);
}
