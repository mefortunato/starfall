// Track Q: numbers for the Quaternius-rig character (q-character.js). Since Q.2 it is the default soldier; `?oldchar` or
// `starfall.qchar` = 0 in localStorage brings the old MakeHuman model back (it is also the automatic fallback when the files do not load).

export const Q_MODEL = {
  clips: '/models/q/ual-mannequin.glb',   // Quaternius Universal Animation Library (Standard), CC0: only its 46 clips are used, the Mannequin body is not drawn
  base: '/models/q/base/',                // Quaternius Universal Base Characters (Standard), CC0; see docs/ASSETS.md
  sourceRoot: 'root',                     // the bone of the clip rig that is never animated
};

// The bodies and what goes on them. Since Q.4 the look of each soldier is picked per race and player (q-race-data.js pickLook); Q_LOOKS
// below is only the default of a race's base body (the one the clips are retargeted on). `skin` is light or dark; `hair` a key of Q_HAIR.
export const Q_BODIES = {
  male: { glb: 'Superhero_Male_FullBody.glb', skin: { light: 'skin-male-light.webp', dark: 'skin-male-dark.webp' } },
  female: { glb: 'Superhero_Female_FullBody.glb', skin: { light: 'skin-female-light.webp', dark: 'skin-female-dark.webp' } },
};
export const Q_HAIR = {
  buzzed: 'Hair_Buzzed.glb', parted: 'Hair_SimpleParted.glb', buzzedFemale: 'Hair_BuzzedFemale.glb',
  long: 'Hair_Long.glb', buns: 'Hair_Buns.glb', beard: 'Hair_Beard.glb',
};
export const Q_BROWS = { regular: 'Eyebrows_Regular.glb', female: 'Eyebrows_Female.glb' };
export const Q_LOOKS = {
  terran: { body: 'male', skin: 'light', hair: 'parted', hairTint: '#4a3526', helmet: true },   // hair is hidden under the helmet
  // not used yet (Q.4): a female look for other races or professions
  terranF: { body: 'female', skin: 'light', hair: 'buzzedFemale', hairTint: '#4a3526', helmet: true },
};
export const Q_SKIN_BONES = /^(Head|neck|hand|thumb|index|middle|ring|pinky)/;   // bare skin shows here; the rest of the body is the bodysuit
export const Q_LOOK_BY_RACE = { terran: 'terran', graven: 'terran', lumen: 'terran', kestrel: 'terran' };   // races that have a Quaternius look (Q.2: all four share the one body; Q.4 gives them their own)
// Per-race proportions on the shared body, on top of the height the race has (shared/races.js: the whole body is scaled to it, so a
// longer leg means a shorter trunk, never a taller soldier: the hitbox is unchanged). All are bone scales, 1 = as modelled:
//   w widens or narrows the body (x and z); arms / legs stretch those limbs (legs are scaled about the hips); calf extra on the shin;
//   neck stretches the neck (the head is kept at `head` size); clav the shoulder width (the arm hangs from it); hand, foot their size.
export const Q_RACE_SHAPE = {
  terran: { w: 1, arms: 1, legs: 1, calf: 1, neck: 1, clav: 1, head: 1, hand: 1, foot: 1 },
  graven: { w: 1.16, arms: 1.08, legs: 0.95, calf: 1, neck: 0.78, clav: 1.12, head: 0.94, hand: 1.22, foot: 1.1 },      // heavy and wide: thick neck, big fists
  lumen: { w: 0.88, arms: 1.08, legs: 1.04, calf: 1, neck: 1.32, clav: 0.94, head: 0.97, hand: 0.96, foot: 0.96 },     // gaunt and tall: long neck and limbs
  kestrel: { w: 0.94, arms: 1, legs: 1.1, calf: 1.05, neck: 1, clav: 0.97, head: 0.97, hand: 0.95, foot: 1.16 },       // long-legged, springy feet
};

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
  aim: 'Pistol_Aim_Neutral',   // the standard pack has no rifle clips: this two-handed aim pose carries the rifle
  aimUp: 'Pistol_Aim_Up',
  aimDown: 'Pistol_Aim_Down',
  // The Standard pack has no strafe or backpedal clips (the full library has): the jog clip is played turned toward the
  // direction of travel, or in reverse when moving backwards, with the chest counter-turned to face the aim.
};

export const Q_MOTION = {
  // Ground speed each clip covers at timeScale 1, in m/s: the speed of the planted foot against the body, measured on the retargeted
  // clips by `node tools/q2-sheet.mjs --slide` (artifacts/stepQ2/foot-slide-terran.json). Q.1 had guessed 3.2 / 7.0 / 11.0: the feet slid
  // by 70 % at a walk and 20 % at the jog; with these the stance foot keeps up with the ground at the three blend centres.
  nominal: { walk: 0.97, jog: 6.2, sprint: 8.7 },
  speedAt: { walk: 2.0, jog: 8.5, sprint: 13 },     // blend centres (a brisk walk, JOG_SPEED, SPRINT_SPEED), x race speed
  time: { walk: [0.5, 2.1], jog: [0.6, 1.8], sprint: [0.8, 1.8] },   // timeScale limits per clip (the walk clip is slow: it is sped up the most)
  idleBelow: 0.4,
  fade: 0.18,                                       // s, crossfade between locomotion clips
  // Hip-to-torso twist (q-locomotion.js). The legs turn toward the travel direction by at most `maxTwist`; the chest takes it
  // back so the weapon keeps pointing where the player looks. Backwards travel plays the jog in reverse.
  maxTwist: 1.05,                                   // rad (60 deg): the most the legs turn away from the aim, at any input
  turnFollow: 9,                                    // 1/s, how fast the legs follow their target
  maxTurnRate: 7,                                   // rad/s: the legs never swing faster than this, whatever the input does
  reverseEnter: 2.36, reverseExit: 1.83,            // rad (135 / 105 deg) off the aim: start / stop playing the jog backwards (hysteresis)
  twistRamp: 2.0,                                   // m/s above idleBelow over which the twist builds up (slow shuffles do not twist)
  dirFollow: 12,                                    // 1/s, forward <-> reverse clip direction easing
  chestShare: [0.25, 0.4, 0.35],                    // spine.001..003: how the chest takes back the leg turn
  // Turn-in-place (q-locomotion.js): a standing soldier keeps the feet planted while the aim turns; once the legs are `turnStart` rad
  // off the aim they step round at `turnRate` until `turnStop`, with the walk clip at `turnStepWeight` blended in.
  turnStart: 0.75, turnStop: 0.08, turnRate: 4.2, turnStepWeight: 0.9,
  jumpStartTime: 0.28, landTime: 0.3,
  swingSpeed: 1.6, swingFade: 0.08, hitTime: 0.3,   // the melee clip (1.5 s, long recovery) is played 1.6x; hit reaction length
  velocitySmooth: 14,                               // 1/s
  aimPitchBlend: 0.9,                               // rad of aim pitch at which the up / down aim pose is fully used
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
// the clips are retargeted as world-space rotation deltas (see retargetClip in q-character.js). Fingers are generated below.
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
export const Q_RETARGET_ROOT = { from: 'DEF-hips', to: 'pelvis' };   // the bone whose translation is copied, scaled by the rest height ratio

// Rifle in the right hand: offset in the aim frame (x right, y up, z forward) from the hand bone, metres, and scale.
export const Q_WEAPON = { offset: [0.0, 0.0, 0.1], scale: 1.0, meleeTurn: [1.35, 0, 0] };   // meleeTurn: extra euler turn (rad, XYZ) of a blade or hammer in the hand, on top of the rifle grip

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

// ---------------------------------------------------------------- armour (built in code, attached to bones)
// Palettes. Aurex: clean white and gold. The Unbound: rough, patched dark teal and rust.
export const Q_FACTIONS = {
  aurex: {
    suit: '#343a46', joint: '#4a5260',
    plate: { color: '#eceef2', roughness: 0.38, metalness: 0.25 },
    trim: { color: '#c9a24a', roughness: 0.3, metalness: 0.85 },
    dark: { color: '#2b2f3a', roughness: 0.5, metalness: 0.5 },
    visor: { color: '#10161e', roughness: 0.08, metalness: 0.6, emissive: '#2a9fb8', emissiveIntensity: 0.35 },
    glow: { color: '#ffd36a', emissive: '#ffcf5a', emissiveIntensity: 2.2 },
    patch: null,
  },
  unbound: {
    suit: '#1c1f22', joint: '#2a2e31',
    plate: { color: '#35605f', roughness: 0.78, metalness: 0.3 },
    trim: { color: '#8c4f2b', roughness: 0.85, metalness: 0.4 },
    dark: { color: '#23282a', roughness: 0.8, metalness: 0.45 },
    visor: { color: '#150d09', roughness: 0.2, metalness: 0.4, emissive: '#ff6a2a', emissiveIntensity: 0.5 },
    glow: { color: '#ff8a3a', emissive: '#ff7a3a', emissiveIntensity: 2.0 },
    patch: { color: '#a8643a', roughness: 0.9, metalness: 0.25 },
  },
};

/** How worn the armour is in a match (surface-detail.js `moulded`). Aurex kit is maintained, Unbound kit is scrap. */
export const Q_WEAR = {
  aurex: { set: 'aurex', metal: '#8d9299', scale: 0.62, chips: 0.6, dirt: 0.45, relief: 0.006 },
  unbound: { set: 'unbound', metal: '#7a5138', scale: 0.7, chips: 1.0, dirt: 0.7, relief: 0.006 },
};

// Armour parts. Every part is fitted to the measured body (vertices weighted to the bones, in the rest pose), so the same list
// fits another base character. `kind` picks a builder in q-character.js; the numbers scale it against the measurement.
//   sleeve: ring around a limb between fractions `from`..`to` of the bone-to-child length, radius x `r`
//   pauldron: layered dome over a shoulder; pack: box on the back; chest / helmet: dedicated builders
const TORSO = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'];   // groups that make the trunk silhouette (no arms, no legs)
export const Q_ARMOUR = [
  { id: 'helmet', kind: 'helmet', bone: 'Head' },
  { id: 'collar', kind: 'collar', bone: 'neck_01', child: 'Head', dy: 0.0, h: 0.075 },
  { id: 'chest', kind: 'chest', bone: 'spine_03', names: TORSO, from: 'spine_01', to: 'clavicle_l', y0: 0.03, y1: -0.035 },
  { id: 'belly', kind: 'belt', bone: 'spine_01', names: TORSO, at: 'spine_01', y0: -0.06, h: 0.09 },
  { id: 'pack', kind: 'pack', bone: 'spine_03', names: TORSO, from: 'spine_01', to: 'clavicle_l', y0: 0.05, y1: -0.07 },
  { id: 'pauldronL', kind: 'pauldron', bone: 'clavicle_l', arm: 'upperarm_l', child: 'lowerarm_l', side: 1 },
  { id: 'pauldronR', kind: 'pauldron', bone: 'clavicle_r', arm: 'upperarm_r', child: 'lowerarm_r', side: -1 },
  { id: 'upperarmL', kind: 'sleeve', bone: 'upperarm_l', child: 'lowerarm_l', from: 0.25, to: 0.78, r: 1.0, pad: 0.012, mat: 'dark' },
  { id: 'upperarmR', kind: 'sleeve', bone: 'upperarm_r', child: 'lowerarm_r', from: 0.25, to: 0.78, r: 1.0, pad: 0.012, mat: 'dark' },
  { id: 'bracerL', kind: 'sleeve', bone: 'lowerarm_l', child: 'hand_l', from: 0.3, to: 1.0, r: 1.0, pad: 0.016, mat: 'plate', trim: true },
  { id: 'bracerR', kind: 'sleeve', bone: 'lowerarm_r', child: 'hand_r', from: 0.3, to: 1.0, r: 1.0, pad: 0.016, mat: 'plate', trim: true },
  { id: 'thighL', kind: 'sleeve', bone: 'thigh_l', child: 'calf_l', from: 0.12, to: 0.82, r: 1.0, pad: 0.014, mat: 'plate' },
  { id: 'thighR', kind: 'sleeve', bone: 'thigh_r', child: 'calf_r', from: 0.12, to: 0.82, r: 1.0, pad: 0.014, mat: 'plate' },
  { id: 'kneeL', kind: 'knee', bone: 'calf_l', thigh: 'thigh_l' },
  { id: 'kneeR', kind: 'knee', bone: 'calf_r', thigh: 'thigh_r' },
  { id: 'greaveL', kind: 'sleeve', bone: 'calf_l', child: 'foot_l', from: 0.18, to: 0.92, r: 1.0, pad: 0.016, mat: 'plate', trim: true },
  { id: 'greaveR', kind: 'sleeve', bone: 'calf_r', child: 'foot_r', from: 0.18, to: 0.92, r: 1.0, pad: 0.016, mat: 'plate', trim: true },
  { id: 'bootL', kind: 'boot', bone: 'foot_l', child: 'ball_l' },
  { id: 'bootR', kind: 'boot', bone: 'foot_r', child: 'ball_r' },
];

// Unbound-only patches: small mismatched plates riveted on (fractions are along the measured part, deterministic).
export const Q_PATCHES = [
  { bone: 'spine_03', at: [0.18, 0.2, 0.55], size: [0.17, 0.2, 0.02], rot: 0.18 },
  { bone: 'spine_02', at: [-0.2, -0.15, 0.55], size: [0.12, 0.14, 0.02], rot: -0.3 },
  { bone: 'thigh_r', at: [0.0, 0.45, 0.5], size: [0.11, 0.16, 0.02], rot: 0.1 },
  { bone: 'calf_l', at: [0.0, 0.55, 0.5], size: [0.1, 0.14, 0.02], rot: -0.2 },
];

// Level of detail by RenderBudget tier (0 near .. 2 far): what is not drawn. Names are `qrole`s of the body parts (eyes, brow) or armour
// mesh names (armour-<material>); the body itself and the helmet and chest plates always stay.
export const Q_LOD = [[], ['eyes', 'brow', 'hair', 'armour-glow'], ['eyes', 'brow', 'hair', 'armour-glow', 'armour-trim', 'armour-dark', 'armour-patch']];
