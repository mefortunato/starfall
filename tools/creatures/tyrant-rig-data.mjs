// The Hive Tyrant's skeleton, skinning regions and clips (V.12), read by build-tyrant.mjs. Everything is in units of the model's height
// (1 = horn tips), feet on y = 0, facing +z, its left side at +x. Only the left side is written down; the right is its mirror.
// Angles are radians around the world axes of the rest pose: +x leans forward or swings an arm back, +y turns to its left,
// +z (left side) lifts an arm outwards.

export const TYRANT_BUILD = Object.freeze({
  triangles: 14000, texture: 1024, quality: 86, fill: 0.16,
  lime: Object.freeze({ min: 80, blueMax: 0.42, redMin: 0.8, redMax: 1.14, redGain: 0.8 }),       // as HIVE_BUILD.lime
  eyes: Object.freeze({ min: 120, greenMax: 0.42, blueMax: 0.42, to: Object.freeze([255, 154, 46]) }),   // the generator made them red
  smooth: 5,            // passes that soften the weights over neighbouring vertices
  fps: 30,
});

/** bone: [parent, joint]. */
export const BONES = {
  hips: [null, [0, 0.4, -0.05]], spine: ['hips', [0, 0.47, -0.05]], chest: ['spine', [0, 0.57, -0.06]], head: ['chest', [0, 0.78, 0.07]],
  pad: ['chest', [0.225, 0.73, -0.06]], arm: ['pad', [0.225, 0.73, -0.06]], fore: ['arm', [0.33, 0.5, -0.06]], hand: ['fore', [0.42, 0.33, -0.04]],
  thigh: ['hips', [0.12, 0.36, -0.05]], shin: ['thigh', [0.17, 0.22, -0.03]], foot: ['shin', [0.19, 0.075, -0.06]],
};
export const SIDED = ['pad', 'arm', 'fore', 'hand', 'thigh', 'shin', 'foot'];
export const PAD_SHARE = 0.4;   // the shoulder armour takes this much of the arm's swing, the arm the rest

/** Weight of each bone at a point (x >= 0: the left half). ss(a, b, v) is a smoothstep. */
export function region(x, y, z, ss) {
  const w = {};
  // arms: outside a line that follows the gap between the arm and the body
  const edge = y > 0.6 ? 0.2 : y > 0.45 ? 0.215 : 0.28, soft = y > 0.56 ? 0.025 : 0.002;
  const arm = ss(edge - soft, edge + soft, x) * ss(0.12, 0.13, y);
  const fore = ss(-0.03, 0.03, (x - 0.33) * 0.8 - (y - 0.5) * 0.6), hand = ss(-0.025, 0.025, (x - 0.42) * 0.3 - (y - 0.33) * 0.95);
  const pad = ss(0.61, 0.69, y) * (1 - fore);
  w.pad = arm * pad;
  w.arm = arm * (1 - pad) * (1 - fore);
  w.fore = arm * (1 - pad) * fore * (1 - hand);
  w.hand = arm * (1 - pad) * fore * hand;
  // legs
  const body = 1 - arm, leg = body * ss(-0.02, 0.025, (x - 0.1) * 0.85 - (y - 0.38) * 0.5) * (1 - ss(0.44, 0.47, y));
  const shin = 1 - ss(0.19, 0.25, y), foot = 1 - ss(0.06, 0.1, y);
  w.thigh = leg * (1 - shin);
  w.shin = leg * shin * (1 - foot);
  w.foot = leg * shin * foot;
  // trunk
  const trunk = body - leg, chest = ss(0.47, 0.57, y), spine = ss(0.4, 0.48, y);
  const head = ss(0.07, 0.15, z) * ss(0.67, 0.71, y);
  w.head = trunk * head;
  w.chest = trunk * (1 - head) * chest;
  w.spine = trunk * (1 - head) * (1 - chest) * spine;
  w.hips = trunk * (1 - head) * (1 - chest) * (1 - spine);
  return w;
}

const { sin, cos, PI } = Math;
/** Both sides alike: a sided channel written once for the left and mirrored. */
const both = (o) => { const out = {}; for (const [k, [x, y, z]] of Object.entries(o)) { out[`${k}L`] = [x, y, z]; out[`${k}R`] = [x, -y, -z]; } return out; };

/**
 * Clips: { dur, loop, pose(t 0..1) } or { dur, keys: [[time s, pose], ...] } (eased between keys; a channel a key leaves out is 0).
 * Pose channels: at (hip offset), hips, spine, chest, head, arm*, fore*, hand* (angles); step* (foot offset), sole* (foot angles). The
 * `ground` lifts the hips where a pose would push the body or a fist through the floor. The
 * legs are solved from the hips to the feet, so planted feet never slide.
 */
export function clips(strideUnits) {
  const down = 0.56, reach = strideUnits * down / 2;   // share of the cycle a foot is planted, and how far it goes each way
  const foot = (p) => {
    p = ((p % 1) + 1) % 1;
    if (p < down) { const k = p / down; return { step: [0, 0.03 * Math.max(0, (k - 0.75) * 4) ** 2, reach * (1 - 2 * k)], sole: [Math.max(0, (k - 0.75) * 4) ** 2 * 0.35, 0, 0] }; }
    const k = (p - down) / (1 - down), e = k * k * (3 - 2 * k);
    return { step: [0, 0.03 * (1 - k) + 0.065 * sin(PI * k), reach * (2 * e - 1)], sole: [0.35 * (1 - k) ** 1.5 - 0.22 * sin(PI * k * k), 0, 0] };
  };
  return {
    Idle: { dur: 3.2, loop: true, pose: (t) => {
      const b = sin(2 * PI * t), s = sin(2 * PI * t - 0.7);
      return { at: [0, -0.012 - 0.005 * b, 0], spine: [0.03 + 0.012 * b, 0, 0], chest: [0.03 - 0.035 * b, 0, 0], head: [0.03 * s, 0.05 * sin(2 * PI * t + 1), 0],
        ...both({ arm: [-0.06 - 0.03 * s, 0, 0.03 + 0.035 * b], fore: [-0.12 - 0.04 * s, 0, 0], hand: [-0.08 * s, 0, 0] }) };
    } },
    Walk: { dur: 1, loop: true, pose: (p) => {
      const c = cos(2 * PI * (p - 0.03)), c2 = cos(4 * PI * (p - 0.02)), s = sin(2 * PI * (p + 0.02)), L = foot(p), R = foot(p + 0.5);
      return { at: [0.022 * s, -0.036 - 0.012 * c2, 0.01], hips: [0.05, -0.14 * c, -0.05 * s], spine: [0.05, 0.1 * c, 0.03 * s], chest: [0.06 + 0.03 * c2, 0.17 * c, 0.05 * s],
        head: [-0.1 - 0.03 * c2, -0.13 * c, 0], armL: [0.42 * c - 0.05, 0, 0.05], armR: [-0.42 * c - 0.05, 0, -0.05],
        foreL: [-0.28 + 0.16 * c, 0, 0], foreR: [-0.28 - 0.16 * c, 0, 0], handL: [0.12 * s, 0, 0], handR: [-0.12 * s, 0, 0],
        stepL: L.step, soleL: L.sole, stepR: R.step, soleR: R.sole };
    } },
    // The bite-range blow: a sweep of the right claw across the front.
    Swipe: { dur: 0.9, keys: [
      [0, {}],
      [0.14, { at: [-0.02, -0.03, -0.02], hips: [0, -0.2, 0], spine: [0, -0.2, 0], chest: [-0.05, -0.35, 0.05], head: [0, 0.5, 0], armR: [-0.3, 0, -0.95], foreR: [-0.7, 0, 0], handR: [0.3, 0, 0], armL: [-0.35, 0, 0.15], foreL: [-0.4, 0, 0] }],
      [0.3, { at: [0.03, -0.05, 0.06], hips: [0.08, 0.25, 0], spine: [0.12, 0.25, 0], chest: [0.15, 0.45, -0.05], head: [-0.15, -0.6, 0], armR: [-1.35, 0.35, -0.2], foreR: [-0.35, 0, 0], handR: [-0.3, 0, 0], armL: [0.45, 0, 0.3], foreL: [-0.3, 0, 0], stepR: [0, 0, 0.06] }],
      [0.5, { at: [0.03, -0.045, 0.05], hips: [0.06, 0.2, 0], spine: [0.1, 0.25, 0], chest: [0.12, 0.45, 0], head: [-0.1, -0.5, 0], armR: [-1.0, 0.6, 0], foreR: [-0.5, 0, 0], armL: [0.35, 0, 0.25], foreL: [-0.3, 0, 0], stepR: [0, 0, 0.06] }],
      [0.9, {}]] },
    // The ground slam. The game holds the pose at half time while the blast is telegraphed, then plays the rest from the blow.
    Slam: { dur: 1.5, ground: true, keys: [
      [0, {}],
      [0.25, { at: [0, -0.06, -0.01], spine: [0.15, 0, 0], chest: [0.15, 0, 0], head: [-0.15, 0, 0], ...both({ arm: [0.45, 0, 0.15], fore: [-0.5, 0, 0] }) }],
      [0.65, { at: [0, -0.01, -0.03], hips: [-0.08, 0, 0], spine: [-0.18, 0, 0], chest: [-0.22, 0, 0], head: [0.3, 0, 0], ...both({ arm: [-2.45, 0, -0.1], fore: [-0.55, 0, 0], hand: [-0.3, 0, 0] }) }],
      [0.75, { at: [0, -0.01, -0.035], hips: [-0.1, 0, 0], spine: [-0.2, 0, 0], chest: [-0.25, 0, 0], head: [0.3, 0, 0], ...both({ arm: [-2.55, 0, -0.1], fore: [-0.6, 0, 0], hand: [-0.35, 0, 0] }) }],
      [0.86, { at: [0, -0.12, 0.05], hips: [0.3, 0, 0], spine: [0.35, 0, 0], chest: [0.35, 0, 0], head: [-0.6, 0, 0], ...both({ arm: [-1.3, 0, -0.05], fore: [-0.05, 0, 0], hand: [0.15, 0, 0] }) }],
      [1.08, { at: [0, -0.115, 0.045], hips: [0.28, 0, 0], spine: [0.33, 0, 0], chest: [0.33, 0, 0], head: [-0.55, 0, 0], ...both({ arm: [-1.25, 0, -0.05], fore: [-0.05, 0, 0], hand: [0.15, 0, 0] }) }],
      [1.5, {}]] },
    Hit: { dur: 0.4, keys: [
      [0, {}],
      [0.1, { at: [0, -0.02, -0.03], spine: [-0.1, 0.08, 0], chest: [-0.16, 0.12, 0], head: [-0.15, 0.1, 0], ...both({ arm: [-0.3, 0, 0.2], fore: [-0.3, 0, 0] }) }],
      [0.4, {}]] },
    // A stagger, then over backwards onto its shell with the arms thrown wide (its jaw sticks out too far to lie on its face). The game
    // fits it to the corpse time.
    Death: { dur: 1.4, ground: true, keys: [
      [0, {}],
      [0.25, { at: [0, -0.05, 0.02], hips: [0.1, 0, 0], spine: [0.2, 0.1, 0], chest: [0.3, 0.1, 0], head: [0.25, 0, 0], ...both({ arm: [-0.5, 0, 0.1], fore: [-0.6, 0, 0] }) }],
      [0.6, { at: [0, -0.09, -0.1], hips: [-0.45, 0, 0.04], spine: [-0.15, 0, 0], chest: [-0.2, 0, 0], head: [-0.3, 0, 0], ...both({ arm: [-0.9, 0, 0.7], fore: [-0.4, 0, 0] }) }],
      [1.0, { at: [0, -0.2, -0.24], hips: [-1.4, 0, 0.05], spine: [-0.02, 0, 0], chest: [0, 0, 0], head: [0.1, 0.3, 0], ...both({ arm: [-0.25, 0, 0.95], fore: [-0.1, 0, 0.1], step: [0.03, 0.02, 0.03], sole: [-0.25, 0.2, 0] }) }],
      [1.4, { at: [0, -0.21, -0.24], hips: [-1.45, 0, 0.05], spine: [0, 0, 0], chest: [0.02, 0, 0], head: [-0.1, 0.5, 0], ...both({ arm: [-0.2, 0, 1.0], fore: [-0.08, 0, 0.1], step: [0.04, 0.01, 0.05], sole: [-0.15, 0.35, 0] }) }]] },
  };
}
