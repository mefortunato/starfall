// How a soldier fights with a blade: guard stance, cuts, guard break, Lunge, guard and stagger, as authored poses (played by blade-moves.js).
// Looks only: when a blow falls is decided by shared/game/guard-data.js, and every move is timed to it.
//
// BLADE_SETS holds one set per fighting style. Each unit has its own (units-data.js `look`, DESIGN §17.19 C): `light`, `steady`, `heavy`.
//
// A set has two views of the same moves: `body` (seen from outside; x left, y up, z forward, metres from the chest of a 1.8 m body) and
// `view` (first person; x right, y up, z back, metres from the eye). A pose:
//   pos, dir      where the grip is and where the blade points
//   up            the side of the blade the wrist is on (the edge is opposite). Left out in a move: worked out so that the edge leads
//   yaw, lean     body: the chest's turn (left +) and lean (forward +), rad; `hips` the pelvis' turn; `tilt` sideways lean (left +)
// A set may say `carry` (0..1, how much of the hold stays in a run) and `hold` (which OFF_HOLDS its 'grip' and 'brace' mean).
//   off           the left hand: a place like `pos`, or a hold on the weapon: 'grip' (second hand on the handle), 'brace' (palm behind the blade)
//   fore          view: where the right forearm points, elbow to wrist (the left one mirrors it)
//   elbow         body: 0..1, how far the right elbow is held in front of the chest instead of out to the side
//   foot          body: [sink, forward shift, stride left foot ahead of right] in metres
// A move is a list of poses with `t`: 0..1 is the windup (1 = the blow falls), above 1 are seconds after it. `ease` is how the pose is reached.

const L_FREE = [0.17, -0.03, 0.34], V_FREE = null;

export const BLADE_SETS = {
  light: {
    chain: ['cutA', 'cutB'],      // quick swings alternate while they follow each other within `chainFor` s
    chainFor: 1.9,
    body: {
      ready: { pos: [-0.21, -0.16, 0.30], dir: [0.30, 0.74, 0.60], up: [-0.55, 0.45, -0.70], yaw: -0.38, lean: 0.10, hips: -0.30, off: L_FREE, foot: [0.055, 0.02, 0.34] },
      guard: { pos: [-0.22, 0.02, 0.36], dir: [0.86, 0.50, 0.10], up: [-0.30, 0.62, -0.72], yaw: -0.10, lean: -0.04, hips: -0.22, off: 'brace', foot: [0.10, -0.05, 0.44] },
      stagger: { pos: [-0.46, -0.10, -0.02], dir: [-0.72, 0.10, -0.40], up: [0.2, 0.95, 0], yaw: -0.65, lean: -0.34, tilt: -0.12, hips: -0.25, off: [0.42, 0.14, 0.20], foot: [0.09, -0.16, 0.30] },
      moves: {
        // forehand: from over the right shoulder down across to the left hip
        cutA: [
          { t: 0.42, ease: 'out', pos: [-0.40, 0.32, 0.02], dir: [-0.40, 0.84, -0.36], yaw: -0.85, lean: -0.08, hips: -0.50, off: [0.20, -0.02, 0.36], foot: [0.10, -0.07, 0.34] },
          { t: 0.78, ease: 'smooth', pos: [-0.42, 0.36, -0.05], dir: [-0.46, 0.66, -0.58], yaw: -1.00, lean: -0.11, hips: -0.58, off: [0.20, 0.00, 0.38], foot: [0.12, -0.09, 0.34] },
          { t: 1.00, ease: 'in', pos: [-0.02, 0.04, 0.50], dir: [0.12, 0.10, 0.98], yaw: 0.22, lean: 0.20, hips: 0.10, off: [0.30, -0.20, 0.02], foot: [0.15, 0.14, 0.50] },
          { t: 1.09, ease: 'out', pos: [0.26, -0.14, 0.34], dir: [0.88, -0.32, 0.34], yaw: 0.70, lean: 0.26, hips: 0.30, off: [0.34, -0.22, -0.10], foot: [0.16, 0.17, 0.52] },
          { t: 1.20, ease: 'out', pos: [0.28, -0.20, 0.24], dir: [0.93, -0.36, 0.04], yaw: 0.76, lean: 0.24, hips: 0.32, off: [0.34, -0.22, -0.12], foot: [0.15, 0.15, 0.50] },
        ],
        // backhand: gathered at the left shoulder, out flat to the right
        cutB: [
          { t: 0.42, ease: 'out', pos: [0.20, 0.17, 0.24], dir: [0.66, 0.62, -0.42], yaw: 0.62, lean: 0.02, hips: 0.26, off: [0.26, -0.12, 0.20], foot: [0.11, -0.03, 0.42] },
          { t: 0.78, ease: 'smooth', pos: [0.22, 0.19, 0.19], dir: [0.66, 0.50, -0.56], elbow: 0.4, yaw: 0.78, lean: 0.00, hips: 0.34, off: [0.24, -0.12, 0.18], foot: [0.13, -0.05, 0.42] },
          { t: 1.00, ease: 'in', pos: [-0.34, 0.04, 0.44], dir: [0.26, 0.26, 0.93], elbow: 1, yaw: -0.20, lean: 0.18, hips: -0.12, off: [0.36, -0.10, 0.08], foot: [0.15, 0.12, 0.40] },
          { t: 1.09, ease: 'out', pos: [-0.54, 0.02, 0.32], dir: [-0.60, 0.04, 0.80], elbow: 1, yaw: -0.68, lean: 0.20, hips: -0.36, off: [0.42, -0.02, 0.02], foot: [0.15, 0.14, 0.40] },
          { t: 1.20, ease: 'out', pos: [-0.60, 0.00, 0.22], dir: [-0.82, 0.00, 0.57], elbow: 0.8, yaw: -0.78, lean: 0.17, hips: -0.42, off: [0.42, -0.02, -0.02], foot: [0.13, 0.12, 0.38] },
        ],
        // guard break: both hands, straight up and down through the guard
        heavy: [
          { t: 0.40, ease: 'out', pos: [-0.10, 0.42, 0.18], dir: [0.10, 0.90, -0.30], yaw: -0.24, lean: -0.14, hips: -0.18, off: 'grip', foot: [0.02, -0.06, 0.30] },
          { t: 0.84, ease: 'smooth', pos: [-0.09, 0.50, 0.08], dir: [0.10, 0.36, -0.92], yaw: -0.30, lean: -0.26, hips: -0.22, off: 'grip', foot: [0.00, -0.12, 0.30] },
          { t: 1.00, ease: 'in', pos: [-0.02, 0.02, 0.50], dir: [0.02, 0.38, 0.92], yaw: 0.06, lean: 0.34, hips: 0.02, off: 'grip', foot: [0.20, 0.18, 0.56] },
          { t: 1.10, ease: 'out', pos: [0.00, -0.24, 0.42], dir: [0.05, -0.22, 0.97], yaw: 0.12, lean: 0.52, hips: 0.06, off: 'grip', foot: [0.25, 0.20, 0.58] },
          { t: 1.30, ease: 'out', pos: [0.00, -0.26, 0.40], dir: [0.05, -0.30, 0.95], yaw: 0.12, lean: 0.50, hips: 0.06, off: 'grip', foot: [0.24, 0.18, 0.56] },
        ],
        // Lunge: drawn back at the hip, then the whole body behind the point
        lunge: [
          { t: 0.40, ease: 'out', pos: [-0.34, -0.06, 0.00], dir: [0.12, 0.10, 0.98], up: [-0.45, 0.88, 0], yaw: -0.85, lean: 0.10, hips: -0.50, off: [0.14, 0.02, 0.44], foot: [0.16, -0.08, 0.42] },
          { t: 0.80, ease: 'smooth', pos: [-0.36, -0.06, -0.06], dir: [0.12, 0.08, 0.98], up: [-0.45, 0.88, 0], yaw: -0.98, lean: 0.12, hips: -0.56, off: [0.14, 0.04, 0.46], foot: [0.19, -0.10, 0.42] },
          { t: 1.00, ease: 'in', pos: [-0.10, 0.08, 0.60], dir: [0.02, 0.04, 1.00], up: [-0.55, 0.83, 0], yaw: 0.42, lean: 0.30, hips: 0.22, off: [0.36, -0.14, -0.16], foot: [0.24, 0.24, 0.78] },
          { t: 1.16, ease: 'out', pos: [-0.10, 0.07, 0.58], dir: [0.02, 0.02, 1.00], up: [-0.55, 0.83, 0], yaw: 0.44, lean: 0.31, hips: 0.22, off: [0.36, -0.14, -0.16], foot: [0.24, 0.22, 0.76] },
        ],
      },
    },
    view: {
      ready: { pos: [0.235, -0.265, -0.500], dir: [-0.30, 0.80, -0.52], up: [0.62, 0.45, 0.60], fore: [-0.07, 0.52, -0.85], off: V_FREE },
      guard: { pos: [0.260, -0.285, -0.480], dir: [-0.94, 0.33, -0.10], up: [0.25, 0.60, 0.75], fore: [-0.10, 0.55, -0.83], off: 'brace' },
      stagger: { pos: [0.400, -0.280, -0.360], dir: [0.62, 0.66, -0.30], up: [0.2, 0.3, 0.93], fore: [0.05, 0.60, -0.80], off: V_FREE },
      moves: {
        cutA: [
          { t: 0.42, ease: 'out', pos: [0.310, -0.110, -0.470], dir: [0.26, 0.95, 0.02], fore: [0.00, 0.68, -0.73], off: V_FREE },
          { t: 0.78, ease: 'smooth', pos: [0.335, -0.070, -0.450], dir: [0.38, 0.88, 0.24], fore: [0.02, 0.72, -0.70], off: V_FREE },
          { t: 1.00, ease: 'in', pos: [0.080, -0.110, -0.580], dir: [-0.10, 0.34, -0.93], fore: [-0.66, 0.24, -0.71], off: V_FREE },
          { t: 1.07, ease: 'linear', pos: [-0.050, -0.180, -0.540], dir: [-0.80, -0.08, -0.60], fore: [-0.95, 0.12, -0.28], off: V_FREE },
          { t: 1.18, ease: 'out', pos: [-0.110, -0.220, -0.500], dir: [-0.92, -0.20, -0.36], fore: [-0.98, 0.04, -0.05], off: V_FREE },
        ],
        cutB: [
          { t: 0.42, ease: 'out', pos: [-0.100, -0.130, -0.450], dir: [-0.82, 0.56, -0.06], fore: [-0.52, 0.66, -0.54], off: V_FREE },
          { t: 0.78, ease: 'smooth', pos: [-0.140, -0.120, -0.420], dir: [-0.88, 0.42, 0.22], fore: [-0.52, 0.66, -0.54], off: V_FREE },
          { t: 1.00, ease: 'in', pos: [0.090, -0.190, -0.560], dir: [-0.05, 0.36, -0.93], fore: [0.12, 0.30, -0.95], off: V_FREE },
          { t: 1.07, ease: 'linear', pos: [0.260, -0.200, -0.530], dir: [0.60, 0.18, -0.78], fore: [0.60, 0.26, -0.75], off: V_FREE },
          { t: 1.18, ease: 'out', pos: [0.330, -0.230, -0.470], dir: [0.76, 0.12, -0.64], fore: [0.70, 0.24, -0.67], off: V_FREE },
        ],
        heavy: [
          { t: 0.40, ease: 'out', pos: [0.110, 0.020, -0.460], dir: [-0.06, 0.98, -0.12], fore: [-0.28, 0.78, -0.56], off: 'grip' },
          { t: 0.84, ease: 'smooth', pos: [0.090, 0.090, -0.400], dir: [-0.04, 0.72, 0.69], fore: [-0.30, 0.82, -0.48], off: 'grip' },
          { t: 1.00, ease: 'in', pos: [0.050, -0.170, -0.560], dir: [-0.02, 0.42, -0.91], fore: [-0.32, 0.12, -0.94], off: 'grip' },
          { t: 1.09, ease: 'linear', pos: [0.040, -0.250, -0.540], dir: [-0.05, 0.06, -1.00], fore: [-0.34, -0.06, -0.94], off: 'grip' },
          { t: 1.30, ease: 'out', pos: [0.040, -0.260, -0.530], dir: [-0.05, 0.00, -1.00], fore: [-0.34, -0.08, -0.94], off: 'grip' },
        ],
        lunge: [
          { t: 0.40, ease: 'out', pos: [0.290, -0.230, -0.330], dir: [-0.10, 0.12, -0.98], up: [0.25, 0.97, 0], fore: [-0.12, -0.30, -0.94], off: V_FREE },
          { t: 0.80, ease: 'smooth', pos: [0.300, -0.235, -0.270], dir: [-0.11, 0.12, -0.98], up: [0.25, 0.97, 0], fore: [-0.12, -0.36, -0.92], off: V_FREE },
          { t: 1.00, ease: 'in', pos: [0.110, -0.150, -0.640], dir: [-0.10, 0.16, -0.98], up: [0.45, 0.89, 0], fore: [-0.40, -0.02, -0.92], off: V_FREE },
          { t: 1.16, ease: 'out', pos: [0.115, -0.155, -0.620], dir: [-0.10, 0.15, -0.98], up: [0.45, 0.89, 0], fore: [-0.40, -0.02, -0.92], off: V_FREE },
        ],
      },
    },
  },
};

// ---- units 2 and 3

// the second unit: point forward, side-on; a rising cut from the hip, then a cleave back down from the other shoulder
BLADE_SETS.steady = {
    chain: ['riseA', 'cleaveB'],
    chainFor: 2.4,
    body: {
      ready: { pos: [-0.24, -0.09, 0.29], dir: [0.16, 0.34, 0.93], up: [-0.50, 0.85, -0.20], yaw: -0.55, lean: 0.06, hips: -0.42, off: [0.20, 0.02, 0.30], foot: [0.07, 0.00, 0.42] },
      guard: { pos: [-0.25, 0.10, 0.38], dir: [0.84, 0.52, 0.16], up: [-0.30, 0.55, -0.75], yaw: -0.12, lean: -0.02, hips: -0.30, off: 'brace', foot: [0.13, -0.04, 0.52] },
      stagger: { pos: [-0.46, -0.02, -0.02], dir: [-0.70, 0.28, -0.40], up: [0.30, 0.92, 0.10], yaw: -0.70, lean: -0.32, tilt: -0.12, hips: -0.28, off: [0.42, 0.14, 0.20], foot: [0.09, -0.16, 0.30] },
      moves: {
        heavy: BLADE_SETS.light.body.moves.heavy,
        lunge: BLADE_SETS.light.body.moves.lunge,
        riseA: [
          { t: 0.42, ease: 'out', pos: [-0.42, -0.22, 0.04], dir: [-0.60, -0.10, -0.10], yaw: -0.80, lean: 0.10, hips: -0.50, off: [0.22, 0.00, 0.34], foot: [0.14, -0.06, 0.40] },
          { t: 0.78, ease: 'smooth', pos: [-0.44, -0.26, -0.03], dir: [-0.62, -0.26, -0.74], yaw: -0.98, lean: 0.12, hips: -0.60, off: [0.22, 0.00, 0.36], foot: [0.18, -0.09, 0.42] },
          { t: 1.00, ease: 'in', pos: [-0.06, -0.02, 0.52], dir: [0.08, 0.14, 0.98], yaw: 0.18, lean: 0.12, hips: 0.08, off: [0.34, -0.16, 0.02], foot: [0.14, 0.14, 0.54] },
          { t: 1.10, ease: 'out', pos: [0.20, 0.18, 0.38], dir: [0.72, 0.62, 0.32], yaw: 0.62, lean: 0.02, hips: 0.30, off: [0.36, -0.22, -0.08], foot: [0.08, 0.16, 0.54] },
          { t: 1.24, ease: 'out', pos: [0.23, 0.25, 0.28], dir: [0.70, 0.72, -0.02], yaw: 0.72, lean: -0.03, hips: 0.34, off: [0.36, -0.22, -0.10], foot: [0.06, 0.14, 0.50] },
        ],
        cleaveB: [
          { t: 0.42, ease: 'out', pos: [0.17, 0.24, 0.24], dir: [0.50, 0.82, -0.26], yaw: 0.58, lean: -0.04, hips: 0.26, off: [0.28, -0.12, 0.20], foot: [0.08, -0.04, 0.44] },
          { t: 0.78, ease: 'smooth', pos: [0.18, 0.29, 0.18], dir: [0.48, 0.70, -0.53], elbow: 0.40, yaw: 0.76, lean: -0.08, hips: 0.34, off: [0.26, -0.12, 0.18], foot: [0.08, -0.07, 0.44] },
          { t: 1.00, ease: 'in', pos: [-0.24, 0.04, 0.49], dir: [0.10, 0.18, 0.98], elbow: 0.80, yaw: -0.18, lean: 0.20, hips: -0.10, off: [0.36, -0.10, 0.08], foot: [0.16, 0.13, 0.46] },
          { t: 1.10, ease: 'out', pos: [-0.46, -0.17, 0.36], dir: [-0.60, -0.34, 0.72], elbow: 0.70, yaw: -0.64, lean: 0.28, hips: -0.34, off: [0.42, -0.02, 0.02], foot: [0.19, 0.16, 0.46] },
          { t: 1.24, ease: 'out', pos: [-0.52, -0.21, 0.25], dir: [-0.80, -0.42, 0.43], elbow: 0.50, yaw: -0.76, lean: 0.26, hips: -0.42, off: [0.42, -0.02, -0.02], foot: [0.17, 0.14, 0.44] },
        ],
      },
    },
    view: {
      ready: { pos: [0.23, -0.23, -0.51], dir: [-0.24, 0.46, -0.85], up: [0.45, 0.80, 0.40], fore: [-0.38, 0.23, -0.90], off: V_FREE },
      guard: { pos: [0.27, -0.25, -0.48], dir: [-0.90, 0.42, -0.10], up: [0.35, 0.60, 0.72], fore: [-0.19, 0.50, -0.84], off: 'brace' },
      stagger: { pos: [0.40, -0.27, -0.36], dir: [0.62, 0.66, -0.30], up: [0.20, 0.30, 0.93], fore: [0.11, 0.72, -0.69], off: V_FREE },
      moves: {
        heavy: BLADE_SETS.light.view.moves.heavy,
        lunge: BLADE_SETS.light.view.moves.lunge,
        riseA: [
          { t: 0.42, ease: 'out', pos: [0.33, -0.30, -0.42], dir: [0.72, 0.30, -0.60], fore: [-0.03, 0.61, -0.80], off: V_FREE },
          { t: 0.78, ease: 'smooth', pos: [0.36, -0.32, -0.38], dir: [0.88, 0.16, -0.28], fore: [0.05, 0.62, -0.78], off: V_FREE },
          { t: 1.00, ease: 'in', pos: [0.09, -0.17, -0.58], dir: [-0.05, 0.34, -0.94], fore: [-0.33, 0.59, -0.74], off: V_FREE },
          { t: 1.08, ease: 'linear', pos: [-0.05, -0.09, -0.53], dir: [-0.66, 0.58, -0.48], fore: [-0.61, 0.76, -0.21], off: V_FREE },
          { t: 1.22, ease: 'out', pos: [-0.10, -0.07, -0.49], dir: [-0.70, 0.70, -0.14], fore: [-0.34, 0.12, -0.93], off: V_FREE },
        ],
        cleaveB: [
          { t: 0.42, ease: 'out', pos: [-0.06, -0.10, -0.45], dir: [-0.56, 0.82, -0.06], fore: [-0.49, 0.66, -0.56], off: V_FREE },
          { t: 0.78, ease: 'smooth', pos: [-0.09, -0.07, -0.42], dir: [-0.60, 0.76, 0.24], fore: [-0.53, 0.67, -0.52], off: V_FREE },
          { t: 1.00, ease: 'in', pos: [0.10, -0.19, -0.57], dir: [-0.04, 0.36, -0.93], fore: [-0.62, 0.74, -0.28], off: V_FREE },
          { t: 1.08, ease: 'linear', pos: [0.25, -0.25, -0.53], dir: [0.52, -0.02, -0.85], fore: [-0.34, 0.35, -0.88], off: V_FREE },
          { t: 1.22, ease: 'out', pos: [0.32, -0.27, -0.47], dir: [0.62, 0.04, -0.78], fore: [0.30, 0.73, -0.62], off: V_FREE },
        ],
      },
    },
};

// the top unit: a maul in both hands. Sweeps from hip to hip that carry the whole body round, and an overhead blow
BLADE_SETS.heavy = {
    chain: ['sweepA', 'sweepB'],
    chainFor: 3.2,
    carry: 1,                     // both hands stay on it whatever the legs do
    hold: { grip: 'haft', brace: 'bar' },
    body: {
      ready: { pos: [-0.18, 0.02, 0.36], dir: [-0.46, 0.80, 0.38], up: [0.10, -0.35, 0.93], yaw: -0.30, lean: 0.10, hips: -0.26, off: 'grip', foot: [0.05, 0.00, 0.36] },
      guard: { pos: [-0.27, -0.02, 0.40], dir: [0.92, 0.36, 0.10], up: [-0.30, 0.62, -0.72], yaw: -0.06, lean: -0.04, hips: -0.18, off: 'brace', foot: [0.13, -0.06, 0.48] },
      stagger: { pos: [-0.36, -0.20, 0.12], dir: [-0.80, -0.12, 0.10], up: [0.20, 0.95, 0.00], yaw: -0.55, lean: -0.28, tilt: -0.14, hips: -0.25, off: 'grip', foot: [0.10, -0.18, 0.32] },
      moves: {
        sweepA: [
          { t: 0.42, ease: 'out', pos: [-0.32, 0.02, 0.16], dir: [-0.80, 0.36, -0.30], yaw: -0.80, lean: 0.02, hips: -0.46, off: 'grip', foot: [0.12, -0.08, 0.42] },
          { t: 0.80, ease: 'smooth', pos: [-0.34, 0.04, 0.06], dir: [-0.68, 0.42, -0.60], yaw: -1.10, lean: 0.02, hips: -0.66, off: 'grip', foot: [0.17, -0.12, 0.44] },
          { t: 1.00, ease: 'in', pos: [-0.04, -0.06, 0.48], dir: [0.06, 0.05, 1.00], yaw: 0.12, lean: 0.22, hips: 0.06, off: 'grip', foot: [0.20, 0.14, 0.60] },
          { t: 1.12, ease: 'out', pos: [0.22, -0.08, 0.38], dir: [0.90, -0.02, 0.42], yaw: 0.80, lean: 0.24, hips: 0.40, off: 'grip', foot: [0.21, 0.18, 0.62] },
          { t: 1.34, ease: 'out', pos: [0.24, -0.02, 0.32], dir: [0.97, 0.16, 0.12], yaw: 1.00, lean: 0.18, hips: 0.52, off: 'grip', foot: [0.18, 0.16, 0.58] },
        ],
        sweepB: [
          { t: 0.42, ease: 'out', pos: [0.14, 0.02, 0.32], dir: [0.88, 0.36, -0.18], yaw: 0.72, lean: 0.02, hips: 0.34, off: 'grip', foot: [0.12, -0.06, 0.48] },
          { t: 0.80, ease: 'smooth', pos: [0.16, 0.06, 0.24], dir: [0.74, 0.34, -0.58], yaw: 1.00, lean: 0.02, hips: 0.50, off: 'grip', foot: [0.17, -0.09, 0.48] },
          { t: 1.00, ease: 'in', pos: [-0.12, 0.02, 0.48], dir: [0.00, 0.12, 0.99], elbow: 1.00, yaw: -0.08, lean: 0.22, hips: -0.04, off: 'grip', foot: [0.20, 0.12, 0.52] },
          { t: 1.12, ease: 'out', pos: [-0.34, 0.00, 0.40], dir: [-0.80, 0.08, 0.60], up: [0.00, 0.70, -0.70], elbow: 1.00, yaw: -0.72, lean: 0.22, hips: -0.38, off: 'grip', foot: [0.20, 0.14, 0.50] },
          { t: 1.34, ease: 'out', pos: [-0.42, 0.02, 0.32], dir: [-0.93, 0.18, 0.30], up: [0.00, 0.70, -0.70], elbow: 1.00, yaw: -0.92, lean: 0.17, hips: -0.50, off: 'grip', foot: [0.17, 0.12, 0.46] },
        ],
        heavy: [
          { t: 0.40, ease: 'out', pos: [-0.10, 0.40, 0.22], dir: [-0.05, 0.92, -0.30], yaw: -0.18, lean: -0.12, hips: -0.14, off: 'grip', foot: [0.02, -0.06, 0.32] },
          { t: 0.86, ease: 'smooth', pos: [-0.08, 0.50, 0.10], dir: [0.02, 0.24, -0.97], yaw: -0.22, lean: -0.30, hips: -0.18, off: 'grip', foot: [0.00, -0.14, 0.32] },
          { t: 1.00, ease: 'in', pos: [-0.02, -0.02, 0.50], dir: [0.00, 0.30, 0.95], yaw: 0.04, lean: 0.40, hips: 0.02, off: 'grip', foot: [0.24, 0.18, 0.62] },
          { t: 1.10, ease: 'out', pos: [0.00, -0.28, 0.40], dir: [0.02, -0.45, 0.89], yaw: 0.08, lean: 0.62, hips: 0.04, off: 'grip', foot: [0.31, 0.20, 0.64] },
          { t: 1.45, ease: 'out', pos: [0.00, -0.29, 0.39], dir: [0.02, -0.48, 0.87], yaw: 0.08, lean: 0.60, hips: 0.04, off: 'grip', foot: [0.30, 0.18, 0.62] },
        ],
        lunge: [
          { t: 0.40, ease: 'out', pos: [-0.28, 0.22, 0.14], dir: [-0.42, 0.86, -0.30], yaw: -0.70, lean: -0.04, hips: -0.42, off: 'grip', foot: [0.10, -0.08, 0.42] },
          { t: 0.82, ease: 'smooth', pos: [-0.28, 0.30, 0.06], dir: [-0.36, 0.52, -0.78], yaw: -0.92, lean: -0.10, hips: -0.54, off: 'grip', foot: [0.10, -0.12, 0.42] },
          { t: 1.00, ease: 'in', pos: [-0.04, 0.00, 0.52], dir: [0.05, 0.24, 0.97], yaw: 0.16, lean: 0.32, hips: 0.10, off: 'grip', foot: [0.24, 0.22, 0.76] },
          { t: 1.10, ease: 'out', pos: [0.10, -0.22, 0.42], dir: [0.34, -0.40, 0.85], yaw: 0.42, lean: 0.46, hips: 0.22, off: 'grip', foot: [0.28, 0.24, 0.78] },
          { t: 1.36, ease: 'out', pos: [0.12, -0.24, 0.38], dir: [0.40, -0.44, 0.80], yaw: 0.46, lean: 0.44, hips: 0.24, off: 'grip', foot: [0.26, 0.22, 0.74] },
        ],
      },
    },
    view: {
      ready: { pos: [0.20, -0.30, -0.50], dir: [0.24, 0.86, -0.45], up: [-0.10, 0.45, 0.88], fore: [-0.23, 0.55, -0.80], off: 'grip' },
      guard: { pos: [0.25, -0.28, -0.50], dir: [-0.95, 0.28, -0.12], up: [0.25, 0.60, 0.75], fore: [-0.19, 0.50, -0.84], off: 'brace' },
      stagger: { pos: [0.34, -0.32, -0.40], dir: [0.80, 0.40, -0.44], up: [0.20, 0.30, 0.93], fore: [0.00, 0.64, -0.77], off: 'grip' },
      moves: {
        sweepA: [
          { t: 0.42, ease: 'out', pos: [0.28, -0.22, -0.46], dir: [0.80, 0.54, -0.24], fore: [-0.11, 0.67, -0.73], off: 'grip' },
          { t: 0.80, ease: 'smooth', pos: [0.31, -0.20, -0.41], dir: [0.84, 0.46, 0.28], fore: [-0.05, 0.73, -0.68], off: 'grip' },
          { t: 1.00, ease: 'in', pos: [0.06, -0.21, -0.57], dir: [-0.05, 0.28, -0.96], fore: [-0.40, 0.53, -0.75], off: 'grip' },
          { t: 1.10, ease: 'linear', pos: [-0.09, -0.23, -0.53], dir: [-0.88, 0.10, -0.46], fore: [-0.11, 0.16, -0.98], off: 'grip' },
          { t: 1.32, ease: 'out', pos: [-0.13, -0.23, -0.48], dir: [-0.98, 0.16, -0.05], fore: [-0.45, -0.01, -0.89], off: 'grip' },
        ],
        sweepB: [
          { t: 0.42, ease: 'out', pos: [-0.06, -0.20, -0.48], dir: [-0.84, 0.52, -0.14], fore: [-0.53, 0.58, -0.61], off: 'grip' },
          { t: 0.80, ease: 'smooth', pos: [-0.09, -0.18, -0.44], dir: [-0.84, 0.48, 0.24], fore: [-0.57, 0.59, -0.57], off: 'grip' },
          { t: 1.00, ease: 'in', pos: [0.09, -0.21, -0.57], dir: [-0.02, 0.28, -0.96], fore: [-0.83, 0.40, -0.39], off: 'grip' },
          { t: 1.10, ease: 'linear', pos: [0.25, -0.22, -0.53], dir: [0.80, 0.12, -0.58], fore: [-0.17, 0.15, -0.97], off: 'grip' },
          { t: 1.32, ease: 'out', pos: [0.31, -0.22, -0.47], dir: [0.95, 0.20, -0.22], fore: [0.00, -0.12, -0.99], off: 'grip' },
        ],
        heavy: [
          { t: 0.40, ease: 'out', pos: [0.10, 0.00, -0.46], dir: [0.00, 0.98, -0.14], fore: [-0.31, 0.78, -0.54], off: 'grip' },
          { t: 0.86, ease: 'smooth', pos: [0.08, 0.08, -0.40], dir: [0.00, 0.70, 0.71], fore: [-0.31, 0.83, -0.47], off: 'grip' },
          { t: 1.00, ease: 'in', pos: [0.05, -0.19, -0.56], dir: [0.00, 0.36, -0.93], fore: [-0.51, 0.15, -0.85], off: 'grip' },
          { t: 1.09, ease: 'linear', pos: [0.04, -0.28, -0.53], dir: [-0.02, -0.05, -1.00], fore: [0.02, 0.86, -0.51], off: 'grip' },
          { t: 1.45, ease: 'out', pos: [0.04, -0.29, -0.52], dir: [-0.02, -0.10, -0.99], fore: [-0.01, 0.76, -0.65], off: 'grip' },
        ],
        lunge: [
          { t: 0.40, ease: 'out', pos: [0.25, -0.08, -0.46], dir: [0.34, 0.93, -0.12], fore: [-0.14, 0.77, -0.62], off: 'grip' },
          { t: 0.82, ease: 'smooth', pos: [0.26, -0.03, -0.41], dir: [0.36, 0.78, 0.50], fore: [-0.13, 0.83, -0.55], off: 'grip' },
          { t: 1.00, ease: 'in', pos: [0.06, -0.18, -0.57], dir: [-0.03, 0.36, -0.93], fore: [-0.55, 0.36, -0.75], off: 'grip' },
          { t: 1.09, ease: 'linear', pos: [-0.01, -0.27, -0.53], dir: [-0.36, -0.02, -0.93], fore: [-0.77, 0.25, -0.58], off: 'grip' },
          { t: 1.36, ease: 'out', pos: [-0.03, -0.28, -0.51], dir: [-0.44, -0.04, -0.90], fore: [-0.65, 0.46, -0.61], off: 'grip' },
        ],
      },
    },
};

// the profession extras: something thrown with the left hand while the blade waits; a maul keeps both hands and is thrust out instead
const CAST = {
  body: [
    { t: 0.50, ease: 'out', pos: [-0.24, -0.20, 0.22], dir: [0.10, 0.84, 0.52], up: [-0.55, 0.45, -0.70], yaw: 0.42, lean: -0.08, hips: 0.10, off: [0.44, 0.16, -0.06], foot: [0.05, -0.08, 0.36] },
    { t: 1.00, ease: 'in', pos: [-0.30, -0.20, 0.14], dir: [-0.10, 0.80, 0.58], up: [-0.55, 0.45, -0.70], yaw: -0.52, lean: 0.24, hips: -0.30, off: [0.08, 0.12, 0.62], foot: [0.10, 0.14, 0.46] },
    { t: 1.18, ease: 'out', pos: [-0.30, -0.20, 0.14], dir: [-0.10, 0.80, 0.58], up: [-0.55, 0.45, -0.70], yaw: -0.56, lean: 0.24, hips: -0.32, off: [0.06, 0.02, 0.58], foot: [0.10, 0.14, 0.46] },
  ],
  view: [
    { t: 0.50, ease: 'out', pos: [0.290, -0.300, -0.460], dir: [-0.08, 0.92, -0.38], up: [0.62, 0.45, 0.60], fore: [-0.05, 0.54, -0.84], off: V_FREE },
    { t: 1.00, ease: 'in', pos: [0.330, -0.330, -0.420], dir: [0.10, 0.90, -0.42], up: [0.62, 0.45, 0.60], fore: [-0.03, 0.56, -0.83], off: V_FREE },
    { t: 1.18, ease: 'out', pos: [0.330, -0.330, -0.420], dir: [0.10, 0.90, -0.42], up: [0.62, 0.45, 0.60], fore: [-0.03, 0.56, -0.83], off: V_FREE },
  ],
};
for (const [name, S] of Object.entries(BLADE_SETS)) for (const side of ['body', 'view']) S[side].moves.cast = name === 'heavy' ? S[side].moves.lunge : CAST[side];


/** Timing and springs shared by every set. */
export const BLADE_MOTION = {
  blend: { move: 0.10, guard: 0.09, lower: 0.18, stagger: 0.10, back: 0.26, stop: 0.12 },   // s to pass from whatever the pose was into this one
  settle: 0.30,               // s from a move's last pose back to the stance
  strike: [0.80, 1.10],       // the part of a move's time in which the blade cuts: the trail is drawn
  breathe: { amp: 0.007, rate: 2.1 },
  knock: { freq: 24, damp: 0.42 },     // the blade's spring when a blow meets it
  wobble: { amp: 0.16, rate: 11, fade: 2.6 },   // rad, of a staggered soldier
  freeze: 0.075,              // s the two bodies stand still at a clash or a hit
};

/** Where the left hand takes the weapon (weapon axes: blade along -Z, edge -Y), and how the fingers close. */
export const OFF_HOLDS = {
  grip: { p: [-0.012, 0.002, 0.088], along: [0.10, -1, -0.10], palm: [1, 0, 0] },
  brace: { p: [0.000, 0.030, -0.400], along: [1, 0.10, -0.15], palm: [0, -1, 0], flat: true },
  haft: { p: [-0.012, 0.000, 0.190], along: [0.10, -1, -0.10], palm: [1, 0, 0] },      // a maul: the lower hand, near the butt
  bar: { p: [-0.012, 0.000, -0.360], along: [0.10, -1, 0.10], palm: [1, 0, 0] },       // a maul held across: the other hand below the head
};
export const OFF_CURL = { haft: { fingers: [0.95, 1.15, 0.7], thumb: [0.25, 0.35, 0.45] }, bar: { fingers: [0.95, 1.15, 0.7], thumb: [0.25, 0.35, 0.45] }, grip: { fingers: [0.95, 1.15, 0.7], thumb: [0.25, 0.35, 0.45] }, brace: { fingers: [0.12, 0.16, 0.12], thumb: [0.05, 0.1, 0.1] }, free: { fingers: [0.45, 0.6, 0.4], thumb: [0.1, 0.2, 0.2] } };

/** The sword grip (hands.js swordGrip): how far the handle may slant across the palm (rad), and how much the move's own edge counts against a straight wrist.
 * `keepOff`: the same for the second hand. `roll`: the forearm's middle roll (rad, right arm); it never turns further than half round from it. */
export const SWORD_GRIP = { slant: [-0.30, 0.80], keep: 0.80, keepOff: 0.30, roll: 0 };
/** `keep` for melee weapons held in first person outside a duel (kinds of arsenal-data.js). */
export const MELEE_GRIP = { blade: 0.30, maul: 0.4 };
