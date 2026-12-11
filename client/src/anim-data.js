// Tunables of the third-person character animation, remote-player interpolation and the chase camera's
// follow behaviour (M.1). Numbers only: the logic is in locomotion.js, interp.js, character.js and camera-rig.js.
// Lengths are metres for a character whose leg (hip joint to ankle) is REF_LEG long; the solver scales them by
// each model's measured leg length so the tall Graven takes longer strides than the compact Terran.

export const REF_LEG = 0.91;

/**
 * The gait as a function of ground speed. All columns line up with `speed` and are linearly interpolated.
 * One gait clock drives both legs (M.2a): the left leg's phase is `phi`, the right leg's `phi + 0.5`. A leg is on the
 * ground for phase [0, duty) and in the air for [duty, 1); the foot is pinned while on the ground (no sliding).
 *   cycle:   seconds for one full cycle (two steps) for a character whose leg is REF_LEG long. Longer legs take
 *            sqrt(leg / REF_LEG) times as long (equal Froude number: the giants step slower). Never shorter than
 *            needed to keep the stance within LOCO.stanceMax.
 *   duty:    fraction of the cycle a foot is on the ground. Above 0.5 two feet are down at once (walk, double support
 *            = 2 * duty - 1); below 0.5 both are in the air for 1 - 2 * duty of the cycle (flight).
 *   stance:  longest stance (the foot is pinned while the hip travels this far), in leg lengths; a longer one shortens the
 *            cycle (the pelvis would have to sag to keep a pinned foot in reach).
 *   lift:    peak height of the swinging foot (m).
 *   crouch:  pelvis lowered, as a fraction of the leg length.
 *   bob:     vertical pelvis motion of a run, peak to peak (m): low at mid-stance, high in flight. (A walk's vault comes
 *            from the straight stance legs themselves.)
 *   heel:    how high the ankle rises over the toes at push-off (m).
 *   arm / armBack: shoulder swing forward / backward (rad); elbow: elbow bend (rad), plus LOCO.elbowSwing as it comes forward.
 *   lean:    forward lean of the torso (rad) at steady speed.
 *   roll:    pelvis roll per step (rad); yaw: pelvis yaw per step (rad), the torso counter-rotates part of it.
 */
export const GAIT = {
  speed:   [0,    0.6,  1.5,  3,    5.6,  8.4,  11.2, 14],
  cycle:   [1.2,  1.2,  0.85, 0.5,  0.5,  0.40, 0.375, 0.365],
  duty:    [0.65, 0.65, 0.62, 0.58, 0.30, 0.25, 0.21, 0.185],
  stance:  [0.6,  0.6,  0.85, 0.95, 0.9,  0.92, 0.95, 0.97],
  lift:    [0,    0.04, 0.09, 0.14, 0.24, 0.33, 0.36, 0.38],
  crouch:  [0,    0,    0,    0.02, 0.025, 0.035, 0.04, 0.045],
  bob:     [0,    0,    0,    0,    0.026, 0.037, 0.041, 0.043],
  heel:    [0,    0.02, 0.05, 0.07, 0.09, 0.11, 0.12, 0.12],
  arm:     [0,    0.1,  0.25, 0.4,  0.5,  0.55, 0.58, 0.6],
  armBack: [0,    0.08, 0.2,  0.45, 0.9,  1.2,  1.25, 1.3],
  elbow:   [0.1,  0.12, 0.2,  0.35, 0.7,  0.8,  0.85, 0.9],
  lean:    [0,    0,    0.02, 0.05, 0.1,  0.15, 0.2,  0.24],
  roll:    [0,    0.01, 0.025, 0.035, 0.04, 0.04, 0.04, 0.04],
  yaw:     [0,    0.02, 0.05, 0.08, 0.12, 0.14, 0.15, 0.15],
  slip:    [0,    0,    0,    0,    0,    0,    0,    0],      // controlled foot slide (share of the ground speed): 0 = the foot is locked (look A)
};

/*
 * Gait looks (M.3e). The game's speeds (jog 8.5 m/s, sprint 13 m/s) put a foot-locked gait in a sprinter's bound: both
 * feet are off the ground in 42-78 % of the frames, which reads as leaping (artifacts/stepM2/diagnosis.md, cause 3).
 *   sprinter (look A, the default): the tables above, exact physics, the foot never slides.
 *   runner   (look B): feet stay down longer than the speed allows. Each foot is pinned for a longer stance (duty up, flight
 *            down) and slides forward with the body by `slip` of the ground speed while it is down (the price: about
 *            5-15 % foot slide), the cycle is shorter (higher cadence), the knee drives higher and the foot lands closer
 *            under the hip (`land` < 1).
 * A look is a set of GAIT columns that replace the base table's and a per-race tune table; both are data. Numbers were
 * tuned with tools/gait-metrics.mjs (foot slide, double-flight fraction, step timing), see artifacts/stepM2/v3/gaits.txt.
 * The player's choice is the `starfall.gait` setting (gait-look.js); the race picker shows both.
 */
export const GAIT_LOOKS = ['sprinter', 'runner'];
export const DEFAULT_GAIT = 'sprinter';
export const GAIT_LABELS = { sprinter: 'Sprinter', runner: 'Runner' };

/** Columns of the runner look (same speed breakpoints as GAIT; columns not listed come from GAIT). */
export const GAIT_RUNNER = {
  cycle:   [1.2,  1.2,  0.85, 0.5,  0.48, 0.38, 0.36, 0.35],
  duty:    [0.65, 0.65, 0.62, 0.58, 0.38, 0.36, 0.33, 0.31],
  stance:  [0.6,  0.6,  0.85, 0.95, 0.95, 0.98, 1.03, 1.06],
  lift:    [0,    0.04, 0.09, 0.14, 0.26, 0.38, 0.42, 0.44],
  slip:    [0,    0,    0,    0,    0.04, 0.09, 0.14, 0.18],
  crouch:  [0,    0,    0,    0.02, 0.03, 0.045, 0.05, 0.055],
  bob:     [0,    0,    0,    0,    0.022, 0.030, 0.034, 0.036],
};

const LOOK_TABLES = { sprinter: null, runner: GAIT_RUNNER };
const _tables = {};
/** The GAIT table of a look (the base table with the look's columns on top). Unknown looks give the default. */
export function gaitTable(look) {
  const ov = LOOK_TABLES[look];
  if (!ov) return GAIT;
  return (_tables[look] ||= { ...GAIT, ...ov });
}

/** Per-race multipliers on the gait (weight, spring, how much the arms swing); 1 = the table above. `duty` is added to the table's duty. */
export const RACE_GAIT = {
  terran:  { tempo: 1,    duty: 0,     stride: 1,    lift: 1,    arm: 1,    bounce: 1,   roll: 1,   yaw: 1,   lean: 1,    elbow: 1,    crouch: 1 },
  // heavy and planted: slow steps, long ground contact, big roll and bob, upright, deep landing crouch
  graven:  { tempo: 1.12, duty: 0.04,  stride: 1.05, lift: 0.85, arm: 0.9,  bounce: 1.4, roll: 1.8, yaw: 1.2, lean: 0.8,  elbow: 1,    crouch: 1.3 },
  // light and quick-footed: brisk steps, long float, soft bob, big loose arm swing
  lumen:   { tempo: 0.93, duty: -0.01, stride: 1,    lift: 1,    arm: 1.1, bounce: 1.2, roll: 0.5, yaw: 0.8, lean: 0.8,  elbow: 0.95, crouch: 0.8 },
  // bounding: long strides, long flight, springy bob, high knees, forward lean, reaching arms
  kestrel: { tempo: 1,    duty: -0.01, stride: 1.0,  lift: 1.05, arm: 1.05, bounce: 1.2, roll: 0.8, yaw: 0.9, lean: 1.25, elbow: 1,    crouch: 1.1 },
};

/**
 * Per-race tunes of the runner look (same keys as RACE_GAIT, plus `land`: how far ahead of the hip the foot lands, 1 = as
 * the table). Terran is the baseline; the others follow diagnosis.md "Race gaits".
 */
export const RACE_GAIT_RUNNER = {
  terran:  { tempo: 1,    duty: 0,     stride: 1,    lift: 1,    arm: 1,    bounce: 1,   roll: 1,   yaw: 1,   lean: 1,    elbow: 1,    crouch: 1,    land: 1.1 },
  // heavy and wide: more ground contact, slower steps, big bob and roll, upright, deep landing crouch
  graven:  { tempo: 1.12, duty: 0.04,  stride: 1.05, lift: 0.85, arm: 0.9,  bounce: 1.4, roll: 1.8, yaw: 1.2, lean: 0.8,  elbow: 1,    crouch: 1.3,  land: 1.1 },
  // light and floaty (gravity 0.7): longer flight than the others, soft bob, loose arms
  lumen:   { tempo: 0.93, duty: -0.02, stride: 1,    lift: 1,    arm: 1.1, bounce: 1.2, roll: 0.5, yaw: 0.8, lean: 0.8,  elbow: 0.95, crouch: 0.8,  land: 1.1 },
  // long bounding stride: longest step, highest knees, strong forward lean, pumping arms
  kestrel: { tempo: 1,    duty: -0.01, stride: 1.1,  lift: 1.1,  arm: 1.05, bounce: 1.2, roll: 0.8, yaw: 0.9, lean: 1.25, elbow: 1,    crouch: 1.1,  land: 1.1 },
};

const LOOK_TUNES = { sprinter: RACE_GAIT, runner: RACE_GAIT_RUNNER };
/** The per-race tune of a look. */
export function gaitTune(look, race) {
  const t = LOOK_TUNES[look] || RACE_GAIT;
  return t[race] || t.terran;
}

export const LOCO = {
  // Direction-aware locomotion: the legs face the movement direction (or away from it when going backwards)
  // within `maxTwist` of where the torso aims; the spine takes up the difference.
  maxTwist: 1.05,         // rad: the most the pelvis turns away from the aim while moving (about 60 deg)
  backwardEnter: 1.75,    // rad from the aim: beyond this the legs run in reverse (hysteresis with Exit)
  backwardExit: 1.40,
  minHeadingSpeed: 0.6,   // m/s: slower than this the movement direction is not trusted
  yawRate: 12,            // 1/s: how quickly the pelvis follows its target heading
  yawMax: 14,             // rad/s cap on pelvis turning (a 60 deg pivot takes about 0.15 s)
  // Turning on the spot (M.3b): pivot steps. The pelvis turns only while a foot swings, the feet keep their own yaw.
  pivotStart: 0.5,        // rad: standing, the pelvis stays put (the chest twists) until the aim is this far away, then a step turns it
  pivotStepMax: 1.0,      // rad: the most one step turns the pelvis
  pivotDone: 0.12,        // rad: a step is not worth taking for less
  pivotAlign: 0.35,       // rad: a foot turned further than this from the pelvis takes a step to square up
  pivotSwing: 0.24,       // s: duration of a pivot step
  pivotLift: 0.07,        // m: how high the swinging foot is lifted (scaled by the leg)
  settleLift: 0.035,      // m: and in a settle step
  footYawFollow: 0.06,    // s: a foot follows the pelvis's heading with this time constant when the body moves
  pivotRate: 7,           // 1/s: in the air, the pelvis follows the aim with this smoothing
  pivotMax: 6.5,          // rad/s
  // Visual velocity (M.3b): the gait is drawn for this velocity, which follows the measured one at limited rates
  visAccel: 150,          // m/s^2 (the shared physics starts at about 100 and stops at about 37)
  visDecel: 14,           // m/s^2: 8.5 m/s is run down over 0.6 s, which takes steps
  maxStep: 1 / 40,        // s: a longer frame is animated as several steps this long
  maxFrame: 0.25,         // s: and a longer one than this is treated as this long
  // Blends (seconds): time constants (63%); 90% takes 2.3 times as long.
  airBlend: 0.045,        // ground pose <-> air pose
  poseBlend: 0.07,        // limbs follow the gait target
  leanBlend: 0.12,
  pelvisBlend: 0.05,      // pelvis height follows the gait target
  // Stance geometry
  reachMax: 0.985,        // the leg is never stretched past this fraction of its length
  idleCrouch: 0.004,      // slight knee soften when standing
  settleDist: 0.14,       // m: standing still, a foot this far from under its hip takes a settle step
  otherSwingMin: 0.45,    // standing still: the other foot must be this far through its settle step before this one lifts
  settleSwing: 0.24,      // s: duration of a settle step
  // Gait clock (M.2a)
  clockOn: 0.9, clockOff: 0.6, // m/s: the clock starts above `clockOn` and stops below `clockOff`
  landFrac: 0.42,         // the foot lands this fraction of the stance ahead of the hip (the rest is behind at push-off)
  backMax: 0.85,          // a planted foot may trail the hip this far (leg lengths) before the clock is sped up to release it
  boostMax: 5,            // largest clock speed-up while releasing an over-stretched foot
  // Swing path: the foot rises early (heel kick), the knee drives forward, the shin unfolds late
  liftShape: 1.1,         // sin^shape of the lift curve (> 1: narrower)
  liftSkew: 0.62,         // < 1 peaks the foot's height early in the swing (0.62 -> at about a third)
  tangentOut: 0.1,        // swing-foot velocity at lift-off, as a fraction of the stance velocity (1 = continuous)
  tangentIn: 0.55,        // and at touch-down (1 = the foot lands with zero speed relative to the ground)
  bobPhase: 0.1,           // the run's pelvis is lowest at this fraction of the stance (of the cycle's stance length)
  heelStart: 0.55,        // stance progress at which the heel starts to rise
  // Foot pitch (rad): toes down at push-off, up before heel strike and a little through the swing
  toeOff: 0.32, heelStrike: 0.22, swingDorsi: 0.14,
  // Arms
  armMinFrac: 0.8,        // arm swing left when moving sideways or backwards
  backArm: 0.7,           // running backwards: the arm swing is this share of the mirror image
  elbowSwing: 0.7,        // elbow bend added as the arm comes forward (the elbow closes in front, opens behind: a pumping arm)
  armTotalMax: 0.8,       // rad: lean + forward arm swing never exceed this, so the hands stay below the shoulders
  armLag: 0.04,           // arm swing lags the opposite leg by this fraction of a cycle
  armBlend: 0.03,
  // Carrying a weapon (M.3c): the right arm holds it forward, the left arm swings freely
  carryShoulder: -0.8,    // rad: the weapon arm's shoulder (negative: forward)
  carryElbow: 1.3,        // rad
  carrySwing: 0.1,        // rad: how much the weapon arm still swings with the step
  carryPitch: 0.9,        // rad of shoulder per rad of aim pitch
  carryBlend: 0.12,       // s: arm into / out of the carry pose
  carryAir: 0.8,          // share of the carry pose kept in a jump
  pitchBlend: 0.05,       // s: smoothing of the aim pitch
  headPitch: 0.5,         // the head follows this share of the aim pitch (looking up is negative head swing)
  torsoPitch: 0.15,       // and the torso this much, leaning back to look up
  // Torso
  twistChest: [0.4, 0.35, 0.25], // how the counter-twist is shared by Spine, Spine1, Spine2
  torsoCounterYaw: 0.9,   // part of the pelvis's per-step yaw the chest cancels
  torsoCounterRoll: 0.5,
  rollLean: 0.12,         // lean into a sideways run (rad at full speed)
  backLean: 0.35,         // fraction of the forward lean used when going backwards
  accelLean: 0.014,       // rad per m/s^2 of acceleration (leans into a start, back on a stop), clamped
  accelLeanMax: 0.14,     // rad: lean into a start
  brakeLeanMax: 0.3,      // rad: lean back when braking
  brakeAccel: 8,          // m/s^2: braking harder than this leans back quickly
  brakeLeanBlend: 0.06,   // s: the lean follows a braking target this fast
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
  delay: 130,             // ms behind the newest data (the least; it grows with measured jitter)
  jitterGain: 2,          // extra delay = this x the smoothed deviation of the snapshot interval
  maxDelay: 220,
  delaySlewUp: 0.1,       // the delay in use grows at most this fast (ms per ms: drawn time runs 10 % slow) ...
  delaySlewDown: 0.02,    // ... and shrinks at most this fast (drawn time 2 % fast), so speed does not wobble when it adapts
  extrapolate: 150,       // ms: how long a missing snapshot is bridged at the last velocity
  teleport: 30,           // m: a bigger step between snapshots is a respawn or warp: snap, do not slide
  velSmooth: 0.06,        // s: low-pass on the velocity handed to the animation
  keep: 1000,             // ms of history
  // Server-time stamping (M.3a): the offset between the server's clock and ours follows the fastest deliveries
  clockDown: 0.1,         // share of a smaller offset (a faster delivery) taken at once
  clockUp: 0.003,         // share of a larger one taken per snapshot (about 17 s to follow a real change)
  clockReset: 1000,       // ms: the server time jumping back by more than this means a new match: start the clock again
  // The in-page Match of a solo game (net.js): ticks that fell behind are caught up at most this many at a time, so a
  // long frame does not release a burst of ticks into one callback, and no more than maxDebt ticks of lag are kept
  soloCatchUp: 2,
  soloLagTicks: 3,        // ... unless the backlog is this many ticks or more: then it is caught up at once, so a slow device keeps real time
  soloMaxDebt: 10,
};

/** Chase camera follow (camera-rig.js). */
export const CAMERA = {
  followLag: 0.08,        // s: the pivot trails the character (time constant); sells speed
  followLagVertical: 0.14,
  maxLead: 1.0,           // m: the follow lag never lets the character get further than this from the pivot
  orbitEase: 3,           // 1/s: an orbited camera swings back behind the character (90% in about 0.8 s)
  pullIn: 26,             // 1/s: how fast the camera slides in when a wall is behind it
  pullInSlack: 0.3,       // m: the camera may be this far deeper than the wall margin while sliding in
  pullOut: 5,             // 1/s: and how slowly it comes back out
  floorSmooth: 22,        // 1/s: smoothing of the ground clamp (terrain is stepped)
  floorMargin: 0.35,
};
