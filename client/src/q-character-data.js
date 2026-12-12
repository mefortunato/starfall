// Track Q.1 spike: numbers for the Quaternius-rig character (q-character.js). Nothing here is read unless the switch is on
// (`starfall.qchar` = 1 in localStorage, or ?qchar in the URL).

export const Q_MODEL = {
  clips: '/models/q/ual-mannequin.glb',   // Quaternius Universal Animation Library (Standard), CC0: only its 46 clips are used, the Mannequin body is not drawn
  base: '/models/q/base/',                // Quaternius Universal Base Characters (Standard), CC0; see docs/ASSETS.md
  sourceRoot: 'root',                     // the bone of the clip rig that is never animated
};

// The bodies and what goes on them. A "look" is picked by a data field; today by race (Terran), later by race / faction /
// profession (Q.4). `skin` is light or dark; `hair` is a key of Q_HAIR (or null); `brow` a key of Q_BROWS.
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
export const Q_LOOK_BY_RACE = { terran: 'terran' };   // races that have a Quaternius look; the others keep their own models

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
  hit: 'Hit_Chest',
  death: 'Death01',
  aim: 'Pistol_Aim_Neutral',   // the standard pack has no rifle clips: this two-handed aim pose carries the rifle
  aimUp: 'Pistol_Aim_Up',
  aimDown: 'Pistol_Aim_Down',
  // The Standard pack has no strafe or backpedal clips (the full library has): the jog clip is played turned toward the
  // direction of travel, or in reverse when moving backwards, with the chest counter-turned to face the aim.
};

export const Q_MOTION = {
  nominal: { walk: 3.2, jog: 7.0, sprint: 11.0 },   // m/s per clip at timeScale 1 (tuned on the foot-slide sheets)
  speedAt: { walk: 2.6, jog: 8.5, sprint: 13 },     // blend centres (the game's walk-ish, JOG_SPEED, SPRINT_SPEED), x race speed
  minTime: 0.7, maxTime: 1.7,                       // timeScale limits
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
export const Q_WEAPON = { offset: [0.0, 0.0, 0.1], scale: 1.0 };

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
