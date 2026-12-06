// Tunables of the third-person character animation, remote-player interpolation and the chase camera's
// follow behaviour (M.1). Numbers only: the logic is in locomotion.js, interp.js, character.js and camera-rig.js.
// Lengths are metres for a character whose leg (hip joint to ankle) is REF_LEG long; the solver scales them by
// each model's measured leg length so the tall Graven takes longer strides than the compact Terran.

export const REF_LEG = 0.91;

/**
 * The gait as a function of ground speed. All columns line up with `speed` and are linearly interpolated.
 *   sweep:  how far behind the hip a planted foot may get before the leg steps (the foot is pinned to the ground
 *           while planted, so a step is triggered by distance travelled, never by a timer, which is what keeps the
 *           feet from sliding). A planted foot travels `sweep` relative to the hip, so stance lasts sweep / speed.
 *   swing:  seconds a stepping foot spends in the air; stance + swing is the cycle: cycle length = sweep + speed * swing
 *           (metres), e.g. 14 m/s -> 1.0 + 14 * 0.36 = 6 m.
 *   lift:   peak height of the swinging foot.
 *   crouch: pelvis lowered, as a fraction of the leg length.
 *   bounce: vertical pelvis motion per step (m); the sign flips from a walk's vault to a run's compression.
 *   arm:    shoulder swing amplitude (rad) at full swing; elbow: resting elbow bend (rad).
 *   lean:   forward lean of the torso (rad) at steady speed.
 *   roll:   pelvis roll per step (rad); yaw: pelvis yaw per step (rad), the torso counter-rotates part of it.
 */
export const GAIT = {
  speed:  [0,   0.6,  1.5,  3,    5.6,  8.4,  11.2, 14],
  sweep:  [0,   0.5,  0.7,  0.8,  0.8,  0.8,  0.8,  0.8],
  swing:  [0.3, 0.3,  0.42, 0.4,  0.38, 0.38, 0.37, 0.36],
  lift:   [0,   0.04, 0.08, 0.12, 0.16, 0.2,  0.22, 0.25],
  crouch: [0,   0,    0,    0.02, 0.1,  0.12, 0.13, 0.14],
  bounce: [0,   0.005, 0.015, 0.025, 0.03, 0.035, 0.035, 0.035],
  arm:    [0,   0.15, 0.3,  0.5,  0.8,  0.95, 1.05, 1.1],
  elbow:  [0.1, 0.12, 0.2,  0.4,  0.8,  1.05, 1.15, 1.2],
  lean:   [0,   0,    0.02, 0.05, 0.1,  0.15, 0.2,  0.24],
  roll:   [0,   0.01, 0.025, 0.035, 0.04, 0.04, 0.04, 0.04],
  yaw:    [0,   0.02, 0.05, 0.08, 0.12, 0.14, 0.15, 0.15],
};

/** Per-race multipliers on the gait (weight, spring, how much the arms swing); 1 = the table above. */
export const RACE_GAIT = {
  terran: { stride: 1, lift: 1, arm: 1, bounce: 1, roll: 1, yaw: 1, lean: 1, elbow: 1, crouch: 1 },
  graven: { stride: 0.95, lift: 0.85, arm: 1.1, bounce: 1.3, roll: 1.6, yaw: 1.2, lean: 0.8, elbow: 0.8, crouch: 1.1 },
  lumen: { stride: 1, lift: 0.9, arm: 0.5, bounce: 0.6, roll: 0.5, yaw: 0.7, lean: 0.7, elbow: 0.7, crouch: 0.8 },
  kestrel: { stride: 1.05, lift: 1.2, arm: 1.1, bounce: 1.1, roll: 0.8, yaw: 0.9, lean: 1.5, elbow: 1.1, crouch: 1.1 },
};

export const LOCO = {
  // Direction-aware locomotion: the legs face the movement direction (or away from it when going backwards)
  // within `maxTwist` of where the torso aims; the spine takes up the difference.
  maxTwist: 1.05,         // rad: the most the pelvis turns away from the aim while moving (about 60 deg)
  backwardEnter: 1.75,    // rad from the aim: beyond this the legs run in reverse (hysteresis with Exit)
  backwardExit: 1.40,
  minHeadingSpeed: 0.6,   // m/s: slower than this the movement direction is not trusted
  yawRate: 12,            // 1/s: how quickly the pelvis follows its target heading
  yawMax: 14,             // rad/s cap on pelvis turning (a 60 deg pivot takes about 0.15 s)
  idleTwist: 0.95,        // rad: standing still, the pelvis stays put until the aim is this far away, then pivots
  pivotDone: 0.12,        // rad: the pivot ends when the pelvis is this close to the aim
  pivotRate: 7,           // 1/s: pivot smoothing (a 60 deg turn in about 0.3 s)
  pivotMax: 6.5,          // rad/s
  // Blends (seconds): time constants (63%); 90% takes 2.3 times as long.
  airBlend: 0.045,        // ground pose <-> air pose
  poseBlend: 0.07,        // limbs follow the gait target
  leanBlend: 0.12,
  pelvisBlend: 0.05,      // pelvis height follows the gait target
  // Stance geometry
  reachMax: 0.985,        // the leg is never stretched past this fraction of its length
  idleCrouch: 0.004,      // slight knee soften when standing
  settleDist: 0.14,       // m: standing still, a foot this far from under its hip takes a settle step
  otherSwingMin: 0.45,    // the other foot must be this far through its swing before this one may lift (a run's flight phase)
  liftShape: 0.7,         // < 1: the foot leaves and meets the ground sharply, like a real step
  tangentOut: 0.75,       // swing-foot velocity at lift-off, as a fraction of the stance velocity (1 = continuous)
  tangentIn: 1,           // and at touch-down (1 = the foot lands with zero speed relative to the ground)
  // Foot pitch (rad): toes down at push-off, up before heel strike and a little through the swing
  toeOff: 0.32, heelStrike: 0.22, swingDorsi: 0.14,
  // Arms
  armMinFrac: 0.35,       // arm swing left when moving sideways or backwards
  elbowSwing: 0.35,       // extra elbow bend as the arm comes forward
  armBlend: 0.03,
  // Torso
  twistChest: [0.4, 0.35, 0.25], // how the counter-twist is shared by Spine, Spine1, Spine2
  torsoCounterYaw: 0.55,  // part of the pelvis's per-step yaw the chest cancels
  torsoCounterRoll: 0.5,
  rollLean: 0.12,         // lean into a sideways run (rad at full speed)
  backLean: 0.35,         // fraction of the forward lean used when going backwards
  accelLean: 0.012,       // rad per m/s^2 of acceleration (leans into a start, back on a stop), clamped
  accelLeanMax: 0.14,
  accelSmooth: 0.08,      // s: acceleration is measured over this window
  // Idle
  breath: 0.012, breathPeriod: 3.2, shift: 0.03, shiftPeriod: 5.5,
};

/** Air pose (rad, positive swings the limb's end backwards): lead and trail leg, arms; rising -> falling. */
export const AIR = {
  vRef: 7,                // m/s of vertical speed at which the pose reaches its rising / falling extreme
  rise: { leadHip: -0.85, leadKnee: 1.35, trailHip: 0.25, trailKnee: 1.1, shoulder: -0.75, elbow: 0.9 },
  fall: { leadHip: -0.45, leadKnee: 0.45, trailHip: -0.05, trailKnee: 0.35, shoulder: -0.45, elbow: 0.55 },
  ankle: 0.35,            // toes pointed
  // Landing: a damped spring on the pelvis, kicked by the impact speed
  landSpeedGain: 0.1,     // metres of squash per m/s of impact speed
  landMax: 0.3,           // m of pelvis drop at most
  landFreq: 17,           // rad/s
  landDamp: 0.62,
  minImpact: 2.5,         // m/s: softer touchdowns are not squashed
  takeoffStretch: 0.03,   // pelvis rises this much (m) on the push-off
};

/** Remote players, bots and aliens: drawn slightly in the past between two snapshots. */
export const INTERP = {
  delay: 100,             // ms behind the newest data (the least; it grows with measured jitter)
  jitterGain: 2,          // extra delay = this x the smoothed deviation of the snapshot interval
  maxDelay: 220,
  extrapolate: 150,       // ms: how long a missing snapshot is bridged at the last velocity
  teleport: 30,           // m: a bigger step between snapshots is a respawn or warp: snap, do not slide
  velSmooth: 0.06,        // s: low-pass on the velocity handed to the animation
  keep: 1000,             // ms of history
};

/** Chase camera follow (camera-rig.js). */
export const CAMERA = {
  followLag: 0.1,         // s: the pivot trails the character (time constant); sells speed
  followLagVertical: 0.14,
  maxLead: 1.6,           // m: the follow lag never lets the character get further than this from the pivot
  orbitEase: 3,           // 1/s: an orbited camera swings back behind the character (90% in about 0.8 s)
  pullIn: 26,             // 1/s: how fast the camera slides in when a wall is behind it
  pullInSlack: 0.3,       // m: the camera may be this far deeper than the wall margin while sliding in
  pullOut: 5,             // 1/s: and how slowly it comes back out
  floorSmooth: 22,        // 1/s: smoothing of the ground clamp (terrain is stepped)
  floorMargin: 0.35,
};
