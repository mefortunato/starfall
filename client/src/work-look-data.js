// How soldiers work with their hands (work-moves.js, systems/work.js): mining with a pick, building with an arc welder, mending with the Nano Mender. Data only.
//
// A key of a move: `t` s into the cycle and how it is reached (`ease`: 'smooth' | 'in' = speeding up into a blow | 'out' = thrown back);
//   pos   where the right hand holds the tool. `body`: the soldier's own axes from between the feet, metres of a 1.8 m body (x left, y up, z forward);
//         `view`: metres from the eye (x right, y up, z back)
//   aim   [up, turn, roll] of the tool in degrees: 0 points straight ahead, 90 straight up, more than 90 over the shoulder
//   lean  degrees the back bends forward; twist degrees the chest turns to the left; sink metres the hips go down   (body only)

export const WORK_MOVES = {
  mine: {
    tool: 'pick', cycle: 1.0, blow: 0.60,          // s: one blow a second, the point is in the ground at `blow`
    stride: 0.36, hips: -8,                        // the stance: m the left foot is ahead, degrees the hips turn
    body: [
      { t: 0.00, pos: [-0.06, 1.12, 0.38], aim: [58, 0, 0], lean: 10, twist: -4, sink: 0.05 },
      { t: 0.34, pos: [-0.20, 1.41, 0.25], aim: [120, 15, 0], lean: -6, twist: -14, sink: 0.01 },
      { t: 0.44, pos: [-0.21, 1.44, 0.22], aim: [128, 16, 0], lean: -8, twist: -16, sink: 0.00 },
      { t: 0.60, pos: [-0.04, 0.78, 0.52], aim: [-36, 0, 0], lean: 40, twist: 8, sink: 0.17, ease: 'in' },
      { t: 0.66, pos: [-0.04, 0.81, 0.51], aim: [-31, 0, 0], lean: 38, twist: 7, sink: 0.16, ease: 'out' },
      { t: 0.78, pos: [-0.05, 0.85, 0.49], aim: [-20, 0, 0], lean: 32, twist: 4, sink: 0.14 },
    ],
    view: [
      { t: 0.00, pos: [0.17, -0.22, -0.46], aim: [52, 16, -8] },
      { t: 0.34, pos: [0.20, -0.06, -0.40], aim: [80, 12, -14] },
      { t: 0.44, pos: [0.20, -0.04, -0.39], aim: [84, 12, -15] },
      { t: 0.60, pos: [0.10, -0.37, -0.52], aim: [0, 9, 0], ease: 'in' },
      { t: 0.66, pos: [0.10, -0.35, -0.51], aim: [5, 9, 0], ease: 'out' },
      { t: 0.78, pos: [0.11, -0.33, -0.50], aim: [13, 10, -2] },
    ],
  },
  build: {
    tool: 'welder', cycle: 2.6, arcs: [[0.10, 0.95], [1.42, 2.15]],   // s: two seams are laid, then a look at the work
    stride: 0.30, hips: -6, tremble: 0.0035,       // m the tool shakes while the arc burns
    body: [
      { t: 0.00, pos: [0.03, 1.27, 0.50], aim: [4, 11, 0], lean: 13, twist: 5, sink: 0.07 },
      { t: 0.95, pos: [-0.12, 1.23, 0.51], aim: [1, -11, 0], lean: 14, twist: -5, sink: 0.08 },
      { t: 1.18, pos: [-0.08, 1.26, 0.42], aim: [12, -3, 8], lean: 8, twist: -3, sink: 0.05 },
      { t: 1.42, pos: [0.03, 0.96, 0.52], aim: [-20, 11, 0], lean: 27, twist: 6, sink: 0.19 },
      { t: 2.15, pos: [-0.12, 0.94, 0.52], aim: [-22, -11, 0], lean: 28, twist: -6, sink: 0.20 },
      { t: 2.36, pos: [-0.08, 1.20, 0.40], aim: [20, 4, 14], lean: 6, twist: 0, sink: 0.05 },
    ],
    view: [
      { t: 0.00, pos: [0.04, -0.14, -0.46], aim: [3, 11, 0] },
      { t: 0.95, pos: [0.17, -0.14, -0.47], aim: [1, -5, 0] },
      { t: 1.18, pos: [0.14, -0.12, -0.42], aim: [10, 4, -8] },
      { t: 1.42, pos: [0.04, -0.21, -0.46], aim: [-6, 11, 0] },
      { t: 2.15, pos: [0.17, -0.21, -0.47], aim: [-7, -5, 0] },
      { t: 2.36, pos: [0.13, -0.13, -0.41], aim: [16, 6, -16] },
    ],
  },
  mend: {   // the Nano Mender stays in the hands and is worked along the damage
    same: true, cycle: 2.0, arcs: [[0, 2.0]],
    stride: 0.26, hips: -5, tremble: 0.0015,
    body: [
      { t: 0.0, pos: [0.02, 1.26, 0.50], aim: [4, 8, 0], lean: 8, twist: 4, sink: 0.04 },
      { t: 0.5, pos: [-0.04, 1.18, 0.52], aim: [-5, 0, 4], lean: 11, twist: 0, sink: 0.06 },
      { t: 1.0, pos: [-0.10, 1.25, 0.50], aim: [3, -8, 0], lean: 8, twist: -4, sink: 0.04 },
      { t: 1.5, pos: [-0.04, 1.31, 0.49], aim: [10, 0, -4], lean: 6, twist: 0, sink: 0.03 },
    ],
    view: [
      { t: 0.0, pos: [0.055, -0.135, -0.45], aim: [2, 8, 0] },
      { t: 0.5, pos: [0.090, -0.155, -0.47], aim: [-2, 3, 3] },
      { t: 1.0, pos: [0.125, -0.135, -0.45], aim: [2, -2, 0] },
      { t: 1.5, pos: [0.090, -0.115, -0.44], aim: [5, 3, -3] },
    ],
  },
};

/** Between weapon and tool: seconds the change takes and the share of it in which the weapon goes away; where both are put on the way (as a key, see above). */
export const WORK_SWAP = {
  time: 0.34, back: 0.26, away: 0.45,
  body: { pos: [-0.24, 0.92, 0.16], aim: [-55, -10, 0] },
  view: { pos: [0.26, -0.62, -0.34], aim: [-30, 10, 0] },
};

/** Size of the tools in the first-person view (as arsenal-data.js VIEW). */
export const WORK_VIEW_SCALE = { pick: 0.85, welder: 0.95 };

/** Paint of the tools per faction. */
export const TOOL_PAINT = {
  aurex: { body: '#c9cfd6', dark: '#2b3542', steel: '#a9b2bb', trim: '#c1933f', grip: '#17191c', glow: '#38c8ff' },
  unbound: { body: '#54645a', dark: '#2c2825', steel: '#93887c', trim: '#7c3f22', grip: '#2a1c14', glow: '#ff7a3a' },
};

/** What the work throws off (systems/work.js). */
export const WORK_FX = {
  far: 90,                                         // m from the camera: beyond it the body still moves, but nothing flies
  grace: 250,                                      // ms the work goes on without word of it: from one cast to the next
  mendHold: 900,                                   // ms after a tick of the mender (combat-data.js: one every 0.6 s)
  face: 0.9,                                       // m: closer to the middle of a seam than this the body does not turn to it
  chips: { max: 28, n: [2, 4], size: [0.05, 0.12], time: [0.45, 0.75], rise: 1.1, to: 1.0, shrink: 0.3,
    own: { rise: 0.35, to: 0.1, shrink: 0.6, short: 0.9 } },   // to: m over the ground where they end; own: those to the own hands in first person, `short` m ahead of the eye
  crack: { delay: 0.07, width: 0.05, sparks: 9, speed: 3.2 },
  ground: { sparks: 7, dust: 3, speed: 2.6, spark: '#ffd9a0', dustColor: '#8d8272' },
  arc: {
    every: 0.045, sound: 0.13, width: 0.022, life: 0.07, sparks: 1.2, speed: 2.4, reach: 7.5,
    build: { beam: '#9fd8ff', hot: '#e8f6ff', spark: '#ffc46a' }, mend: { beam: '#7dffb0', hot: '#d8ffe8', spark: '#9dffc8' },
  },
  punch: [0.012, 0, 0.004],                        // the jolt of the picture at a blow in first person (systems/guard.js punch)
};
