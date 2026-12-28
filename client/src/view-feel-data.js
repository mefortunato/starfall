// Numbers of the first-person view's weight (view-feel.js). Metres, radians, seconds, degrees for the field of view.

export const VIEW_MOTION_KEY = 'starfall.viewMotion';
/** The player's "Camera motion" setting: how much of it the view and the weapon show. */
export const VIEW_MOTION = { full: { view: 1, weapon: 1 }, reduced: { view: 0.35, weapon: 0.7 }, off: { view: 0, weapon: 0.3 } };
export const VIEW_MOTION_LABELS = { full: 'Full', reduced: 'Reduced', off: 'Off' };

export const VIEW_FEEL = {
  bob: { from: [0.8, 5], ease: 0.12, sync: 0.15, x: 0.014, y: 0.018, roll: 0.0022, sprint: 1.4 },   // speeds (m/s) between which it comes in; `sprint`: x as big
  runEase: 0.14,
  step: { slope: 0.8, ease: 0.07, most: 0.6 },                 // a change of height steeper than `slope` is a step: the eye takes `ease` s over it
  land: { from: 3, most: 24, perSpeed: 0.0135, freq: 14, damp: 0.75 },   // m/s of falling; a plain jump lands at about 11
  roll: 0.013, rollEase: 0.11,                                  // the lean into a full strafe
  fov: 6, fovEase: 0.16,                                        // added at a full sprint
  weapon: {
    freq: 15, damp: 0.62,                                       // of the springs: a touch of overshoot
    turn: 0.011, turnMost: 0.045, turnRoll: 0.5,                // rad the weapon trails per rad/s the view turns
    side: 0.010, sideTilt: 0.035, push: 0.010, air: 0.020,      // at a full strafe, run and fall
    bob: [0.007, 0.006], bobTurn: 0.006,
    land: 0.35, landTilt: -0.5,                                 // share of the landing dip it hangs behind the eye
    run: { x: 0, y: -0.022, rx: -0.10, ry: 0.10, rz: 0.07 },    // lowered and turned across the body at a sprint
  },
};
