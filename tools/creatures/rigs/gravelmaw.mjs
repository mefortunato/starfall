// The Gravelmaw (V.13): a boulder-backed brute on four legs, half of it mouth.
import { both, chain, feet, wave, cosine } from './lib.mjs';
const FRONT = [[0.42, 0.62, 0], [0.5, 0.36, -0.04], [0.47, 0.13, 0.08], [0.47, 0, 0.22]], REAR = [[0.25, 0.42, -0.38], [0.28, 0.26, -0.33], [0.25, 0.11, -0.5], [0.28, 0, -0.4]];

export default {
  node: 'Gravelmaw', kind: 'gravelmaw', raw: 'art/gravelmaw/gravelmaw-raw.glb',
  build: { triangles: 7000, texture: 1024, quality: 82, fill: 0.16, smooth: 4, fps: 30, shines: (r, g, b) => b > 90 && b > g * 1.6 && r > g * 1.1 },
  bones: {
    body: [null, [0, 0.5, -0.05]], chest: ['body', [0, 0.58, 0.02]], hips: ['body', [0, 0.52, -0.2]], head: ['chest', [0, 0.62, 0.2]], jaw: ['head', [0, 0.49, 0.26]],
    hipF: ['chest', FRONT[0]], kneeF: ['hipF', FRONT[1]], footF: ['kneeF', FRONT[2]], hipB: ['hips', REAR[0]], kneeB: ['hipB', REAR[1]], footB: ['kneeB', REAR[2]],
  },
  sided: ['hipF', 'kneeF', 'footF', 'hipB', 'kneeB', 'footB'],
  legs: [{ hip: 'hipF', knee: 'kneeF', foot: 'footF', fwd: -0.2 }, { hip: 'hipB', knee: 'kneeB', foot: 'footB', fwd: 0.2 }],
  region(x, y, z, ss) {
    const w = {}, F = z > -0.23, edge = 0.33 + 0.03 * ss(0.1, 0.25, y) + 0.03 * ss(0.5, 0.65, y);
    const leg = F ? ss(edge - 0.02, edge + 0.02, x) * (1 - ss(0.68, 0.8, y)) * (1 - ss(0.3, 0.34, z - 2 * Math.max(0, 0.15 - y))) : (1 - ss(0.3, 0.5, y)) * Math.max(ss(0.08, 0.15, x), 1 - ss(0.14, 0.18, y));
    const l = chain([x, y, z], F ? FRONT : REAR, ss, 0.04); ['hip', 'knee', 'foot'].forEach((n, i) => { w[n + (F ? 'F' : 'B')] = leg * l[i]; });
    const rest = 1 - leg, head = ss(0.2, 0.29, z - 0.1 * Math.max(0, y - 0.7)), jaw = ss(0.24, 0.3, z) * (1 - ss(0.46, 0.5, y));
    w.jaw = rest * head * jaw; w.head = rest * head * (1 - jaw);
    const trunk = rest * (1 - head), h = 1 - ss(-0.32, -0.08, z), c = ss(-0.12, 0.08, z); w.hips = trunk * h; w.chest = trunk * (1 - h) * c; w.body = trunk * (1 - h) * (1 - c);
    return w;
  },
  clips: (stride) => ({
    Idle: { dur: 2.8, pose: (t) => ({ at: [0, -0.012 - 0.008 * wave(t), 0], chest: [0.02 * wave(t), 0, 0], size_hips: [0.02 * wave(t), 0.015 * wave(t), 0], head: [0.03 * wave(t, 0.2), 0.09 * wave(t, 0.1), 0.03 * wave(t, 0.4)], jaw: [0.1 + 0.08 * wave(t, 0.3), 0, 0] }) },
    Walk: { dur: 0.9, pose: (p) => ({ at: [0.015 * wave(p), -0.03 - 0.014 * cosine(p, 0.1, 2), 0], body: [0, 0, 0.05 * wave(p)], chest: [0.03, 0.1 * cosine(p), 0.02 * wave(p)], hips: [0, -0.1 * cosine(p), 0.03 * wave(p, 0.2)], head: [0.04 * wave(p, 0.1, 2), -0.08 * cosine(p), 0], jaw: [0.12 + 0.08 * wave(p, 0.2, 2), 0, 0],
      ...feet(p, { footFL: 0, footBR: 0.08, footFR: 0.5, footBL: 0.58 }, stride, { down: 0.56, lift: 0.09, max: 0.2 }) }) },
    // The jaw drops to the ground and slams shut on a lunge.
    Bite: { dur: 0.9, keys: [
      [0, {}],
      [0.28, { at: [0, -0.02, -0.12], body: [-0.12, 0, 0], head: [-0.38, 0, 0], jaw: [0.75, 0, 0] }],
      [0.42, { at: [0, -0.05, 0.12], body: [0.06, 0, 0], head: [0.1, 0, 0], jaw: [0.3, 0, 0] }],
      [0.5, { at: [0, -0.06, 0.15], body: [0.1, 0, 0], head: [0.18, 0, 0], jaw: [-0.03, 0, 0] }],
      [0.64, { at: [0, -0.05, 0.1], body: [0.08, 0, 0], head: [0.12, 0.12, 0.1], jaw: [0, 0, 0] }],
      [0.9, {}]] },
    Hit: { dur: 0.4, keys: [[0, {}], [0.1, { at: [0, -0.04, -0.05], body: [-0.04, 0.05, 0.05], head: [-0.05, 0.16, 0.06], jaw: [0.4, 0, 0] }], [0.4, {}]] },
    // The legs splay and the boulder comes down; the mouth falls open.
    Death: { dur: 1.3, ground: true, keys: [
      [0, {}],
      [0.3, { at: [0, 0.02, -0.06], body: [-0.12, 0.05, 0.04], head: [-0.3, 0.1, 0], jaw: [0.8, 0, 0] }],
      [0.75, { at: [0, -0.16, 0], body: [0.05, 0.08, 0.1], head: [0.1, 0.1, 0.05], jaw: [0.15, 0, 0], ...both({ step_footF: [0.14, 0.02, 0.12], step_footB: [0.12, 0.02, -0.08], sole_footF: [0, 0, 0.3], sole_footB: [0.2, 0, 0.3] }) }],
      [1, { at: [0, -0.13, 0], body: [0.02, 0.09, 0.1], head: [0.06, 0.12, 0.07], jaw: [0.25, 0, 0], ...both({ step_footF: [0.15, 0.03, 0.15], step_footB: [0.14, 0.03, -0.1], sole_footF: [-0.2, 0, 0.5], sole_footB: [0.3, 0, 0.5] }) }],
      [1.3, { at: [0, -0.18, 0], body: [0.05, 0.1, 0.12], head: [0.12, 0.14, 0.1], jaw: [0.1, 0, 0], ...both({ step_footF: [0.16, 0.04, 0.16], step_footB: [0.16, 0.04, -0.12], sole_footF: [-0.3, 0, 0.6], sole_footB: [0.4, 0, 0.6] }) }]] },
  }),
};
