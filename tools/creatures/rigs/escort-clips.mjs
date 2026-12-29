// How the two escorts (warden-aurex.mjs, junk-brute.mjs) move: one build, one set of clips.
import { both, feet, wave, cosine } from './lib.mjs';
const WIDE = both({ step_foot: [0.02, 0, 0] });
// The cannon level, the shield in front of the chest.
const GUARD = { armL: [-0.4, -0.1, -0.05], foreL: [0.05, -0.9, 0], armR: [-0.45, 0, 0.35], foreR: [-1.35, 0.4, 0.1] };

export const escortClips = (stride) => ({
  Idle: { dur: 4, pose: (t) => ({ at: [0, -0.008 - 0.004 * wave(t), 0], chest: [0.02 + 0.012 * wave(t), 0.05 * wave(t, 0.2), 0], head: [0, 0.4 * wave(t), 0], armL: [-0.2 + 0.02 * wave(t, 0.1), 0, -0.05], foreL: [-0.35, 0.15, 0], armR: [-0.1 + 0.02 * wave(t, 0.3), 0, 0.15], foreR: [-0.3, 0, 0], ...WIDE }) },
  // A heavy tread: the weight drops on each step, the shield stays up.
  Walk: { dur: 0.9, pose: (p) => ({ at: [0.02 * wave(p), -0.018 - 0.014 * cosine(p, 0.05, 2), 0], body: [0.05, 0.08 * cosine(p), 0.04 * wave(p)], chest: [0.04, -0.14 * cosine(p), -0.03 * wave(p)], head: [-0.06, 0.06 * cosine(p), 0],
    ...GUARD, armL: [-0.4 + 0.08 * cosine(p), 0, -0.1], armR: [-0.4 - 0.12 * cosine(p), 0, 0.3],
    ...feet(p, { footL: 0, footR: 0.5 }, stride, { down: 0.58, lift: 0.07, roll: 0.3, max: 0.17 }) }) },
  Shoot: { dur: 0.45, keys: [
    [0, { ...GUARD, ...WIDE }],
    [0.07, { at: [0, -0.015, -0.03], chest: [-0.1, -0.12, 0], ...GUARD, armR: [-0.35, 0, 0.3], foreR: [-1.65, 0.4, 0.1], ...WIDE }],
    [0.45, { ...GUARD, ...WIDE }]] },
  Hit: { dur: 0.35, keys: [[0, GUARD], [0.09, { at: [0, -0.015, -0.025], chest: [-0.14, 0.16, 0.04], head: [-0.15, 0.1, 0], ...GUARD, armL: [-0.7, 0, 0] }], [0.35, GUARD]] },
  // The knees give, then it topples backwards behind its shield.
  Death: { dur: 1.2, ground: true, keys: [
    [0, GUARD],
    [0.3, { at: [0, -0.07, -0.02], body: [0.15, 0, 0.05], chest: [0.25, 0.1, 0], head: [0.3, 0, 0], armL: [-0.1, 0, 0], foreL: [-0.3, 0, 0], armR: [0, 0, 0.1], foreR: [-0.2, 0, 0], ...WIDE }],
    [0.8, { at: [0, -0.22, -0.2], body: [-1.0, 0, 0.08], chest: [-0.1, 0, 0], head: [0.2, 0.2, 0], armL: [-0.5, 0, 0.3], foreL: [-0.3, 0, 0], armR: [-0.4, 0, -0.3], foreR: [-0.2, 0, 0], ...both({ step_foot: [0.03, 0.02, 0.05] }) }],
    [1.2, { at: [0, -0.3, -0.26], body: [-1.5, 0, 0.1], chest: [0, 0, 0], head: [0.1, 0.35, 0], armL: [-0.1, 0, 0.35], foreL: [-0.1, 0, 0], armR: [-0.1, 0, -0.35], foreR: [0, 0, 0], ...both({ step_foot: [0.04, 0.03, 0.08], sole_foot: [-0.8, 0, 0] }) }]] },
});
