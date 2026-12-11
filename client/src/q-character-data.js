// Track Q.1 spike: numbers for the Quaternius-rig character (q-character.js). Nothing here is read unless the switch is on
// (`starfall.qchar` = 1 in localStorage, or ?qchar in the URL).

export const Q_MODEL = {
  url: '/models/q/ual-mannequin.glb',   // Quaternius Universal Animation Library (Standard) "Mannequin", CC0; see docs/ASSETS.md
  height: 1.83,                         // m, the mannequin as exported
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
  turnFollow: 10,                                   // 1/s, how fast the legs turn toward the travel direction
  maxOffset: 1.3,                                   // rad (75 deg): the most the legs turn away from the aim
  reverseAbove: 1.83,                               // rad (105 deg) off the aim: play the clip backwards instead
  chestShare: [0.25, 0.4, 0.35],                    // spine.001..003: how the chest takes back the leg turn
  jumpStartTime: 0.28, landTime: 0.3,
  swingSpeed: 1.6, swingFade: 0.08, hitTime: 0.3,   // the melee clip (1.5 s, long recovery) is played 1.6x; hit reaction length
  velocitySmooth: 14,                               // 1/s
  aimPitchBlend: 0.9,                               // rad of aim pitch at which the up / down aim pose is fully used
};

// Bones of the Universal rig (Rigify-style DEF bones).
export const Q_BONES = {
  hips: 'DEF-hips', spine: ['DEF-spine.001', 'DEF-spine.002', 'DEF-spine.003'], neck: 'DEF-neck', head: 'DEF-head',
  handR: 'DEF-hand.R', handL: 'DEF-hand.L',
  lower: /^(DEF-hips|DEF-thigh|DEF-shin|DEF-foot|DEF-toe)/,   // clip tracks of the legs: the locomotion layer
};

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
export const Q_ARMOUR = [
  { id: 'helmet', kind: 'helmet', bone: 'DEF-head' },
  { id: 'chest', kind: 'chest', bone: 'DEF-spine.003', also: ['DEF-spine.002'] },
  { id: 'belly', kind: 'belt', bone: 'DEF-spine.001', also: ['DEF-hips'] },
  { id: 'pack', kind: 'pack', bone: 'DEF-spine.003', also: ['DEF-spine.002'] },
  { id: 'pauldronL', kind: 'pauldron', bone: 'DEF-shoulder.L', arm: 'DEF-upper_arm.L', side: 1 },
  { id: 'pauldronR', kind: 'pauldron', bone: 'DEF-shoulder.R', arm: 'DEF-upper_arm.R', side: -1 },
  { id: 'upperarmL', kind: 'sleeve', bone: 'DEF-upper_arm.L', child: 'DEF-forearm.L', from: 0.25, to: 0.78, r: 1.18, mat: 'dark' },
  { id: 'upperarmR', kind: 'sleeve', bone: 'DEF-upper_arm.R', child: 'DEF-forearm.R', from: 0.25, to: 0.78, r: 1.18, mat: 'dark' },
  { id: 'bracerL', kind: 'sleeve', bone: 'DEF-forearm.L', child: 'DEF-hand.L', from: 0.3, to: 0.95, r: 1.28, mat: 'plate', trim: true },
  { id: 'bracerR', kind: 'sleeve', bone: 'DEF-forearm.R', child: 'DEF-hand.R', from: 0.3, to: 0.95, r: 1.28, mat: 'plate', trim: true },
  { id: 'thighL', kind: 'sleeve', bone: 'DEF-thigh.L', child: 'DEF-shin.L', from: 0.12, to: 0.82, r: 1.2, mat: 'plate' },
  { id: 'thighR', kind: 'sleeve', bone: 'DEF-thigh.R', child: 'DEF-shin.R', from: 0.12, to: 0.82, r: 1.2, mat: 'plate' },
  { id: 'kneeL', kind: 'knee', bone: 'DEF-shin.L' },
  { id: 'kneeR', kind: 'knee', bone: 'DEF-shin.R' },
  { id: 'greaveL', kind: 'sleeve', bone: 'DEF-shin.L', child: 'DEF-foot.L', from: 0.18, to: 0.92, r: 1.26, mat: 'plate', trim: true },
  { id: 'greaveR', kind: 'sleeve', bone: 'DEF-shin.R', child: 'DEF-foot.R', from: 0.18, to: 0.92, r: 1.26, mat: 'plate', trim: true },
  { id: 'bootL', kind: 'boot', bone: 'DEF-foot.L', child: 'DEF-toe.L' },
  { id: 'bootR', kind: 'boot', bone: 'DEF-foot.R', child: 'DEF-toe.R' },
];

// Unbound-only patches: small mismatched plates riveted on (fractions are along the measured part, deterministic).
export const Q_PATCHES = [
  { bone: 'DEF-spine.003', at: [0.18, 0.2, 0.55], size: [0.17, 0.2, 0.02], rot: 0.18 },
  { bone: 'DEF-spine.002', at: [-0.2, -0.15, 0.55], size: [0.12, 0.14, 0.02], rot: -0.3 },
  { bone: 'DEF-thigh.R', at: [0.0, 0.45, 0.5], size: [0.11, 0.16, 0.02], rot: 0.1 },
  { bone: 'DEF-shin.L', at: [0.0, 0.55, 0.5], size: [0.1, 0.14, 0.02], rot: -0.2 },
];
