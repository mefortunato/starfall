// The Hoarfur (V.13), the camp boss: an old shaggy alpha with violet crystals on its back (they shine while its pack lives).
import { both, chain, feet, wave, cosine } from './lib.mjs';
const LEG = [[0.14, 0.26, -0.02], [0.155, 0.155, 0.02], [0.155, 0.06, -0.03]], ARM = [[0.27, 0.66, 0], [0.33, 0.47, 0], [0.35, 0.28, 0.03], [0.34, 0.14, 0.06]];

export default {
  node: 'Hoarfur', kind: 'hoarfur', raw: 'art/hoarfur/hoarfur-raw.glb',
  build: { triangles: 9000, texture: 1024, quality: 84, fill: 0.16, smooth: 4, fps: 30, shines: (r, g, b) => b > 95 && b > g * 1.45 && r > g * 1.1 },
  bones: {
    body: [null, [0, 0.3, 0]], chest: ['body', [0, 0.45, 0]], head: ['chest', [0, 0.7, 0.1]],
    arm: ['chest', ARM[0]], fore: ['arm', ARM[1]], hand: ['fore', ARM[2]], hip: ['body', LEG[0]], knee: ['hip', LEG[1]], foot: ['knee', LEG[2]],
  },
  sided: ['arm', 'fore', 'hand', 'hip', 'knee', 'foot'],
  legs: [{ hip: 'hip', knee: 'knee', foot: 'foot', fwd: 0.6 }],
  region(x, y, z, ss) {
    const w = {}, edge = 0.24 + 0.025 * ss(0.4, 0.5, y);
    const head = ss(0.115, 0.14, z - 0.6 * Math.max(0, 0.62 - y)) * ss(0.49, 0.52, y) * (1 - ss(0.82, 0.85, y));
    const arm = (1 - head) * ss(edge - 0.015, edge + 0.03 * ss(0.4, 0.5, y) + 0.01, x) * (1 - ss(0.66, 0.78, y)) * ss(0.1, 0.12, y);
    const a = chain([x, y, z], ARM, ss, 0.04); ['arm', 'fore', 'hand'].forEach((n, i) => { w[n] = arm * a[i]; });
    const left = 1 - head - arm, leg = left * (1 - ss(0.17, 0.29, y)) * ss(0.03, 0.09, x), foot = 1 - ss(0.05, 0.09, y), hip = ss(0.13, 0.19, y);
    w.hip = leg * hip; w.foot = leg * foot; w.knee = leg * Math.max(0, 1 - hip - foot);
    const c = ss(0.32, 0.52, y); w.head = head; w.chest = (left - leg) * c; w.body = (left - leg) * (1 - c);
    return w;
  },
  clips: (stride) => ({
    Idle: { dur: 3.2, pose: (t) => ({ at: [0, -0.008 - 0.005 * wave(t), 0], chest: [0.05 + 0.025 * wave(t), 0.02 * wave(t, 0.3), 0], size_chest: [0.012 * wave(t), 0.006 * wave(t), 0.02 * wave(t)], head: [-0.03 + 0.04 * wave(t, 0.2), 0.16 * wave(t, 0.1), 0.04 * wave(t, 0.5)],
      ...both({ arm: [0.03 * wave(t, 0.2), 0, 0.04 + 0.02 * wave(t)], fore: [-0.12 + 0.04 * wave(t, 0.3), 0, 0], hand: [0.06 * wave(t, 0.4), 0, 0] }) }) },
    // A heavy roll from foot to foot.
    Walk: { dur: 1.1, pose: (p) => ({ at: [0.03 * wave(p), -0.025 - 0.012 * cosine(p, 0, 2), 0], body: [0.06, 0.1 * cosine(p), 0.07 * wave(p)], chest: [0.12, -0.24 * cosine(p), -0.03 * wave(p)], head: [-0.12 + 0.04 * wave(p, 0.1, 2), 0.14 * cosine(p), -0.03 * wave(p)],
      armL: [0.5 * cosine(p), 0, 0.08], armR: [-0.5 * cosine(p), 0, -0.08], foreL: [-0.25 + 0.2 * cosine(p, -0.1), 0, 0], foreR: [-0.25 - 0.2 * cosine(p, -0.1), 0, 0],
      ...feet(p, { footL: 0, footR: 0.5 }, stride, { down: 0.58, lift: 0.06, roll: 0.3, max: 0.13 }) }) },
    // Both fists up, both fists down.
    Slam: { dur: 1, keys: [
      [0, {}],
      [0.32, { at: [0, 0, -0.03], body: [-0.1, 0, 0], chest: [-0.28, 0, 0], head: [-0.05, 0, 0], ...both({ arm: [-2.3, 0, 0.25], fore: [-0.5, 0, 0], hand: [0.2, 0, 0] }) }],
      [0.5, { at: [0, -0.05, 0.05], body: [0.25, 0, 0], chest: [0.42, 0, 0], head: [-0.3, 0, 0], ...both({ arm: [-1.15, 0, 0], fore: [-0.1, 0, 0], hand: [0.1, 0, 0] }) }],
      [0.66, { at: [0, -0.055, 0.05], body: [0.25, 0, 0], chest: [0.4, 0, 0], head: [-0.3, 0, 0], ...both({ arm: [-1.1, 0, 0], fore: [-0.15, 0, 0], hand: [0.1, 0, 0] }) }],
      [1, {}]] },
    Hit: { dur: 0.45, keys: [[0, {}], [0.12, { at: [0, -0.015, -0.03], chest: [-0.12, 0.18, 0.04], head: [-0.1, 0.25, 0.08], ...both({ arm: [-0.15, 0, 0.2], fore: [-0.3, 0, 0] }) }], [0.45, {}]] },
    // To its knees, then forward onto its chest.
    Death: { dur: 1.6, ground: true, keys: [
      [0, {}],
      [0.3, { at: [0, -0.02, -0.03], chest: [-0.25, 0.1, 0], head: [-0.4, 0.1, 0], ...both({ arm: [-0.5, 0, 0.6], fore: [-0.6, 0, 0] }) }],
      [0.75, { at: [0, -0.12, 0.02], body: [0.15, 0, 0.04], chest: [0.2, 0, 0], head: [0.25, 0.1, 0], ...both({ arm: [-0.3, 0, 0.12], fore: [-0.3, 0, 0], step_foot: [0.03, 0.06, -0.08], sole_foot: [0.8, 0, 0] }) }],
      [1.2, { at: [0, -0.12, 0.12], body: [1.05, 0, 0.08], chest: [0.3, 0, 0.03], head: [-0.6, 0.2, 0.1], ...both({ arm: [-2.3, 0, 0.35], fore: [-0.3, 0, 0], step_foot: [0.04, 0.08, -0.14], sole_foot: [1.3, 0, 0] }) }],
      [1.6, { at: [0, -0.13, 0.12], body: [1.12, 0, 0.1], chest: [0.32, 0, 0.03], head: [-0.65, 0.3, 0.2], ...both({ arm: [-2.75, 0, 0.5], fore: [-0.2, 0, 0], step_foot: [0.04, 0.08, -0.15], sole_foot: [1.4, 0, 0] }) }]] },
  }),
};
