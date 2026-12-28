// Numbers of the soldier (q-character.js): clips, locomotion, retargeting and actions. The bodies and armour are described in soldier-data.js.

export const Q_MODEL = {
  clips: '/models/q/ual-mannequin.glb',   // Quaternius Universal Animation Library (Standard), CC0: only its 46 clips are used, the Mannequin body is not drawn
  sourceRoot: 'root',                     // the bone of the clip rig that is never animated
};

// Hair styles of the bodies in client/public/models/soldier (null: shaved). The look of each soldier is picked per race and player
// (q-race-data.js pickLook).
export const Q_BODIES = ['male', 'female'];
export const Q_HAIR = ['short', 'crop', 'side', 'tail', 'bob', 'braid', 'none'];
export const Q_LOOK_BY_RACE = { terran: 'terran', graven: 'graven', lumen: 'lumen', kestrel: 'kestrel' };   // races that have a body of their own

// Our states to Universal Animation Library clips. `nominal` is the ground speed a clip covers at timeScale 1, in game units/s
// (the game's jog is 8.5 and sprint 13, so the clips run faster than authored: the timeScale follows the real speed).
export const Q_CLIPS = {
  idle: 'Idle_Loop',
  walk: 'Walk_Loop',
  jog: 'Jog_Fwd_Loop',
  sprint: 'Sprint_Loop',
  jumpStart: 'Jump_Start',
  jumpLoop: 'Jump_Loop',
  jumpLand: 'Jump_Land',
  melee: 'Sword_Attack',
  meleeIdle: 'Sword_Idle',    // the upper body of a soldier who holds a blade or hammer
  hit: 'Hit_Chest',
  death: 'Death01',
  // The Standard pack has no strafe or backpedal clips (the full library has): the jog clip is played turned toward the
  // direction of travel, or in reverse when moving backwards, with the chest counter-turned to face the aim.
};

export const Q_MOTION = {
  speedAt: { walk: 1.6, jog: 8.5, sprint: 13 },     // blend centres (a brisk walk, JOG_SPEED, SPRINT_SPEED), x race speed
  idleBelow: 0.4,
  fade: 0.18,                                       // s, crossfade between locomotion clips
  // Hip-to-torso twist (q-locomotion.js). The legs turn toward the travel direction by at most `maxTwist`; the chest takes it
  // back so the weapon keeps pointing where the player looks. Backwards travel plays the jog in reverse.
  maxTwist: 1.05,                                   // rad (60 deg): the most the legs turn away from the aim, at any input
  turnFollow: 9,                                    // 1/s, how fast the legs follow their target
  maxTurnRate: 7,                                   // rad/s: the legs never swing faster than this, whatever the input does
  reverseEnter: 2.0, reverseExit: 1.75,             // rad (115 / 100 deg) off the aim: walking back and sideways (about 127 deg) must already count as backwards; exit above 90 so that a strafe always runs forward: start / stop playing the jog backwards (hysteresis)
  twistRamp: 2.0,                                   // m/s above idleBelow over which the twist builds up (slow shuffles do not twist)
  dirFollow: 12,                                    // 1/s, forward <-> reverse clip direction easing
  chestShare: [0.25, 0.4, 0.35],                    // spine.001..003: how the chest takes back the leg turn
  // Turn-in-place (q-locomotion.js): a standing soldier keeps the feet planted while the aim turns; once the legs are `turnStart` rad
  // off the aim they step round at `turnRate` until `turnStop`, with the walk clip at `turnStepWeight` blended in.
  turnStart: 0.75, turnStop: 0.08, turnRate: 4.2, turnStepWeight: 0.9,
  jumpStartTime: 0.28, landTime: 0.3,
  swingSpeed: 1.6, swingFade: 0.08, hitTime: 0.3,   // the melee clip (1.5 s, long recovery) is played 1.6x; hit reaction length
  velocitySmooth: 14,                               // 1/s
  stride: { walk: 1.45, jog: 5.9, sprint: 6.1 },    // m covered per full cycle (two steps) of each clip on a 1.8 m body, measured from the clips' planted feet
  stepRate: 1.1,                                    // cycles/s while stepping round on the spot
  // The body answers changes of speed: it leans into them (rad per m/s^2, at most `leanMax`), banks into turns and sinks on landing.
  lean: 0.0075, bank: 0.0085, leanMax: 0.17, leanFollow: 7,
  land: { depth: 0.13, freq: 15, damp: 0.75, perSpeed: 0.09 },   // m, rad/s, -, share of the depth per m/s of falling
  // Feet that stay put (foot-plant.js). Heights over the resting foot (m): down under `enter`, up over `exit`; it is put down once the clip's foot
  // moves slower than `still` x the body (at least `stillMin` m/s). A foot `stretch` m behind its place steps after the body in `catchTime` s; `ease` s back onto the clip; a foot in a hurry
  // is held `clear` m up (`settle` s to get there).
  // Standing: a foot more than `stepAt` m or `stepYaw` rad from its place steps there in `stepTime` s, lifted `hopPer` x the distance (within `hop`, m).
  plant: { enter: 0.055, exit: 0.09, still: 0.45, stillMin: 1.2, stretch: 0.26, catchTime: 0.13, stretchStand: 0.5, yawMax: 0.9, ease: 0.09, clear: 0.06, settle: 0.025, warp: 60, stepAt: 0.09, stepYaw: 0.5, stepTime: 0.2, hopPer: 0.3, hop: [0.035, 0.1] },
  strideSwing: 0.9,                                 // rad: the most the strides are swung round toward travel the legs cannot face
  startPhase: 0,                                    // point of the stride (0..1) that a start from standing begins with: the one whose feet stand as they do at rest (tools/move-feel.mjs --phases)
  // A landing on the run goes straight back into the stride: the landing clip only counts below these speeds (all of it .. none), m/s x race speed.
  landRun: [1.5, 5],
  airRun: { from: [2, 7], share: 0.55, rate: 0.3 }, // jumping on the run: this much of the stride stays in the legs, turning over at this share of its pace
  gaitFade: 0.07,                                   // s: extra easing between idle and the gaits (the speed they follow is smooth already)
  pitchLean: 0.30, pitchHead: 0.38,                 // share of the aim pitch taken by the torso and by the head
  slope: { max: 0.45, off: 0.3, follow: 14 },       // m, how far a foot follows the ground up or down; not on floors further than `off` from the terrain; 1/s
};

// Bones of the base character (Unreal-style names). `lower` picks the clip tracks of the legs: the locomotion layer.
export const Q_BONES = {
  hips: 'pelvis', spine: ['spine_01', 'spine_02', 'spine_03'], neck: 'neck_01', head: 'Head',
  handR: 'hand_r', handL: 'hand_l',
  lower: /^(pelvis|thigh|calf|foot|ball)/,
  arms: /^(clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)/,   // the sword clips drive only these (the clips' own torso is hunched); the spine keeps the locomotion pose
};

// Retargeting: Universal Animation Library bone -> base character bone. Both rigs are Quaternius T-pose rigs whose bone axes
// agree (checked: world rotations of the matching bones differ by under 12 degrees, only the spine and neck tilt a little), so
// the clips are retargeted as world-space rotation deltas (retarget.js). Fingers are generated below.
export const Q_RETARGET = (() => {
  const m = {
    'DEF-hips': 'pelvis', 'DEF-spine.001': 'spine_01', 'DEF-spine.002': 'spine_02', 'DEF-spine.003': 'spine_03',
    'DEF-neck': 'neck_01', 'DEF-head': 'Head',
  };
  for (const [s, side] of [['L', 'l'], ['R', 'r']]) {
    Object.assign(m, {
      [`DEF-shoulder.${s}`]: `clavicle_${side}`, [`DEF-upper_arm.${s}`]: `upperarm_${side}`, [`DEF-forearm.${s}`]: `lowerarm_${side}`,
      [`DEF-hand.${s}`]: `hand_${side}`, [`DEF-thigh.${s}`]: `thigh_${side}`, [`DEF-shin.${s}`]: `calf_${side}`,
      [`DEF-foot.${s}`]: `foot_${side}`, [`DEF-toe.${s}`]: `ball_${side}`,
    });
    for (const f of ['index', 'middle', 'ring', 'pinky']) for (const i of [1, 2, 3]) m[`DEF-f_${f}.0${i}.${s}`] = `${f}_0${i}_${side}`;
    for (const i of [1, 2, 3]) m[`DEF-thumb.0${i}.${s}`] = `thumb_0${i}_${side}`;
  }
  return m;
})();
/**
 * How our resting limbs are laid onto the clips' T-pose (retarget.js): the direction to `child`, and a second axis that fixes the roll:
 * `up` (a shared world axis), `across` (between two joints) or `hinge` (the elbow's axis, which in the T-pose is `source`). `flat`: heading only.
 */
export const Q_ALIGN = (() => {
  const m = {};
  for (const s of ['l', 'r']) {
    const hinge = { hinge: [`upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`], source: [0, s === 'l' ? -1 : 1, 0] }, across = [`index_01_${s}`, `pinky_01_${s}`];
    m[`upperarm_${s}`] = { child: `lowerarm_${s}`, ...hinge }; m[`lowerarm_${s}`] = { child: `hand_${s}`, ...hinge };
    m[`hand_${s}`] = { child: `middle_01_${s}`, across };
    for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) for (const i of [1, 2]) m[`${f}_0${i}_${s}`] = { child: `${f}_0${i + 1}_${s}`, across };
    m[`thigh_${s}`] = { child: `calf_${s}`, up: [0, 0, 1] }; m[`calf_${s}`] = { child: `foot_${s}`, up: [0, 0, 1] };
    m[`foot_${s}`] = { child: `ball_${s}`, up: [0, 1, 0], flat: true };
  }
  return m;
})();
export const Q_RETARGET_ROOT = { from: 'DEF-hips', to: 'pelvis' };   // the bone whose translation is copied, scaled by the rest height ratio


// The gait look (anim-data.js GAIT_LOOKS, the `starfall.gait` setting) on the Quaternius clips: `cadence` multiplies the clip speed
// (more steps for the same ground speed: the feet stay down longer and slide a little, like the old Runner look).
export const Q_GAIT = { sprinter: { cadence: 1 }, runner: { cadence: 1.12 } };

// The M.3d action animations (action-anim-data.js holds their curves) on the Quaternius rig. The ActionLayer still computes lean, sway,
// chest yaw, head pitch and the recoil shoulder kick for the pose the old rig used; here they are turned into bone rotations about
// the character's own axes. `lean`: how the lean is shared over spine_01..03, `yaw` the same for the chest turn, `head` the head share
// that goes to the neck (rest to the head), `swing` how much of the layer's lean and turn is added while the sword clip plays (the
// clip has its own body motion), `arm` how much of the recoil kick the upper arms take.
export const Q_ACTION = {
  lean: [0.3, 0.4, 0.3], yaw: [0.25, 0.4, 0.35], neck: 0.35,
  swing: 0.9, arm: 1, flinchArm: 0.5,
  // Swing clip: the first `span` of the clip is played over the swing's time (wind-up, strike, recover) and faded in and out.
  swingClip: 'melee', span: [0, 0.78], swingFade: 0.07,
  // A hit that took at least `hitClipFrom` of the max health also plays the hit clip, at an amplitude of up to `hitClipMax`.
  hitClipFrom: 0.08, hitClipMax: 0.8, hitClipTime: 0.3,
};

// Death (the clip plays whole-body; the direction and timing come from action-anim-data.js DEATH). The clip falls backwards,
// `clipFall` = [x, z] in the body's frame; the body is turned about the vertical so that it falls away from the attacker instead.
// `fit` scales the clip so that it takes about `fit` x (delay + buckle + fall) of the race's DEATH numbers.
export const Q_DEATH = { clipFall: [0, -1], fit: 1.5, fadeIn: 0.08 };

// Level of detail by RenderBudget tier (0 near .. 2 far): what is not drawn (`qrole`s of the parts on the head). Body and armour swap to simpler meshes.
export const Q_LOD = [[], ['eyes', 'brow', 'lash'], ['eyes', 'brow', 'lash', 'hair']];

/** The longest a match waits for the models to load, seconds; after that it starts and soldiers appear as they get ready. */
export const MODEL_WAIT = 45;
