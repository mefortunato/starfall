// The Warden (V.21), the Aurex escort: a stocky armoured walker with a cannon for a right hand and a plate shield on its left forearm.
// Joints are read off the art; the arms hang differently, so each has its own chain.
import { both, chain, feet, wave, cosine } from './lib.mjs';
const Z = 0;
const LEG = [[0.15, 0.46, Z], [0.2, 0.3, Z], [0.23, 0.09, Z]];
const ARM = { L: [[0.23, 0.85, Z], [0.3, 0.62, Z], [0.34, 0.45, Z], [0.36, 0.34, Z]], R: [[0.23, 0.85, Z], [0.33, 0.62, Z], [0.42, 0.44, Z], [0.5, 0.27, Z]] };
const WIDE = both({ step_foot: [0.02, 0, 0] });
// The cannon level, the shield in front of the chest.
const GUARD = { armL: [-0.45, 0, -0.1], foreL: [-0.75, 0.35, 0], armR: [-0.55, 0, 0.3], foreR: [-0.85, 0, 0.1] };

export default {
  node: 'Warden_Aurex', kind: 'wardenAurex', raw: 'art/warden/warden-raw.glb',
  build: { triangles: 6000, texture: 1024, quality: 86, fill: 0.16, smooth: 0, fps: 30, shines: (r, g, b) => b > 170 && g > 150 && r < g * 0.65 },
  bones: {
    body: [null, [0, 0.46, Z]], chest: ['body', [0, 0.59, Z]], head: ['chest', [0, 0.87, Z]],
    arm: ['chest', ARM.L[0]], fore: ['arm', ARM.L[1]], hand: ['fore', ARM.L[2]], hip: ['body', LEG[0]], knee: ['hip', LEG[1]], foot: ['knee', LEG[2]],
  },
  sided: ['arm', 'fore', 'hand', 'hip', 'knee', 'foot'],
  legs: [{ hip: 'hip', knee: 'knee', foot: 'foot', fwd: 0.5 }],
  region(x, y, z, ss, S) {
    const w = {}, line = ARM[S];
    const shield = S === 'L' ? ss(0.33, 0.36, x + 0.12 * (y - 0.6)) * ss(0.24, 0.26, y) * (1 - ss(0.8, 0.82, y)) * (1 - ss(0.6, 0.66, y) * (1 - ss(0.4, 0.42, x))) : 0;
    const arm = (1 - shield) * ss(-0.015, 0.015, x - (0.215 + 0.12 * Math.max(0, 0.75 - y))) * ss(0.22, 0.26, y);
    const a = chain([x, y, z], line, ss, 0.02);
    w.arm = arm * a[0]; w.fore = arm * a[1] + shield; w.hand = arm * a[2];
    const free = 1 - shield - arm, head = free * ss(0.865, 0.885, y) * (1 - ss(0.1, 0.12, x)), left = free - head;
    const leg = left * (1 - ss(0.46, 0.5, y)) * ss(0.055, 0.085, x), foot = 1 - ss(0.085, 0.11, y), hip = ss(0.28, 0.32, y);
    w.hip = leg * hip; w.foot = leg * (1 - hip) * foot; w.knee = leg * (1 - hip) * (1 - foot);
    const c = ss(0.57, 0.61, y); w.head = head; w.chest = (left - leg) * c; w.body = (left - leg) * (1 - c);
    return w;
  },
  clips: (stride) => ({
    Idle: { dur: 4, pose: (t) => ({ at: [0, -0.008 - 0.004 * wave(t), 0], chest: [0.02 + 0.012 * wave(t), 0.05 * wave(t, 0.2), 0], head: [0, 0.4 * wave(t), 0], armL: [-0.2 + 0.02 * wave(t, 0.1), 0, -0.05], foreL: [-0.35, 0.15, 0], armR: [-0.1 + 0.02 * wave(t, 0.3), 0, 0.15], foreR: [-0.3, 0, 0], ...WIDE }) },
    // A heavy tread: the weight drops on each step, the shield stays up.
    Walk: { dur: 0.9, pose: (p) => ({ at: [0.02 * wave(p), -0.018 - 0.014 * cosine(p, 0.05, 2), 0], body: [0.05, 0.08 * cosine(p), 0.04 * wave(p)], chest: [0.04, -0.14 * cosine(p), -0.03 * wave(p)], head: [-0.06, 0.06 * cosine(p), 0],
      ...GUARD, armL: [-0.45 + 0.08 * cosine(p), 0, -0.1], armR: [-0.4 - 0.12 * cosine(p), 0, 0.3],
      ...feet(p, { footL: 0, footR: 0.5 }, stride, { down: 0.58, lift: 0.07, roll: 0.3, max: 0.17 }) }) },
    Shoot: { dur: 0.45, keys: [
      [0, { ...GUARD, ...WIDE }],
      [0.07, { at: [0, -0.015, -0.03], chest: [-0.1, -0.12, 0], ...GUARD, armR: [-0.35, 0, 0.3], foreR: [-1.2, 0, 0.1], ...WIDE }],
      [0.45, { ...GUARD, ...WIDE }]] },
    Hit: { dur: 0.35, keys: [[0, GUARD], [0.09, { at: [0, -0.015, -0.025], chest: [-0.14, 0.16, 0.04], head: [-0.15, 0.1, 0], ...GUARD, armL: [-0.7, 0, 0] }], [0.35, GUARD]] },
    // The knees give, then it topples backwards behind its shield.
    Death: { dur: 1.2, ground: true, keys: [
      [0, GUARD],
      [0.3, { at: [0, -0.07, -0.02], body: [0.15, 0, 0.05], chest: [0.25, 0.1, 0], head: [0.3, 0, 0], armL: [-0.1, 0, 0], foreL: [-0.3, 0, 0], armR: [0, 0, 0.1], foreR: [-0.2, 0, 0], ...WIDE }],
      [0.8, { at: [0, -0.22, -0.2], body: [-1.0, 0, 0.08], chest: [-0.1, 0, 0], head: [0.2, 0.2, 0], armL: [-0.5, 0, 0.3], foreL: [-0.3, 0, 0], armR: [-0.4, 0, -0.3], foreR: [-0.2, 0, 0], ...both({ step_foot: [0.03, 0.02, 0.05] }) }],
      [1.2, { at: [0, -0.3, -0.26], body: [-1.5, 0, 0.1], chest: [0, 0, 0], head: [0.1, 0.35, 0], armL: [-0.1, 0, 0.35], foreL: [-0.1, 0, 0], armR: [-0.1, 0, -0.35], foreR: [0, 0, 0], ...both({ step_foot: [0.04, 0.03, 0.08], sole_foot: [-0.8, 0, 0] }) }]] },
  }),
};
