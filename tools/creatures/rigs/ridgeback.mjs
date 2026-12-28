// The Ridgeback (V.15), the Beastcaller's companion: a heavy, hyena-like dog. Its blue ridge takes the owner's colour in the game.
import { both, chain, feet, wave, cosine } from './lib.mjs';
const FRONT = [[0.16, 0.55, 0.3], [0.17, 0.33, 0.23], [0.17, 0.1, 0.29], [0.17, 0, 0.38]], REAR = [[0.16, 0.5, -0.33], [0.16, 0.31, -0.32], [0.155, 0.19, -0.475], [0.17, 0, -0.42]];
const RUN = 3.4 / 1.6;   // runStride / stride

export default {
  node: 'Ridgeback', kind: 'beast', raw: 'art/ridgeback/ridgeback-raw.glb',
  build: { triangles: 5000, texture: 512, quality: 88, fill: 0.16, smooth: 3, fps: 30 },
  bones: {
    body: [null, [0, 0.55, 0]], chest: ['body', [0, 0.6, 0.1]], hips: ['body', [0, 0.57, -0.12]], neck: ['chest', [0, 0.66, 0.38]], head: ['neck', [0, 0.72, 0.52]], jaw: ['head', [0, 0.6, 0.62]],
    tail: ['hips', [0, 0.55, -0.49]], tip: ['tail', [0, 0.41, -0.65]],
    hipF: ['chest', FRONT[0]], kneeF: ['hipF', FRONT[1]], footF: ['kneeF', FRONT[2]], hipB: ['hips', REAR[0]], kneeB: ['hipB', REAR[1]], footB: ['kneeB', REAR[2]],
  },
  sided: ['hipF', 'kneeF', 'footF', 'hipB', 'kneeB', 'footB'],
  legs: [{ hip: 'hipF', knee: 'kneeF', foot: 'footF', fwd: -0.2 }, { hip: 'hipB', knee: 'kneeB', foot: 'footB', fwd: 0.2 }],
  region(x, y, z, ss) {
    const w = {}, F = z > -0.1;
    const tail = 1 - ss(-0.53, -0.48, z + 0.6 * Math.max(0, 0.35 - y));
    const leg = (1 - tail) * (F ? 1 - ss(0.4, 0.46, z - 0.4 * Math.max(0, 0.25 - y)) : 1) * (1 - ss(0.32, 0.5, y)) * Math.max(ss(0.05, 0.11, x), 1 - ss(0.22, 0.26, y));
    const l = chain([x, y, z], F ? FRONT : REAR, ss); ['hip', 'knee', 'foot'].forEach((n, i) => { w[n + (F ? 'F' : 'B')] = leg * l[i]; });
    const t = 1 - ss(-0.7, -0.6, z); w.tip = tail * t; w.tail = tail * (1 - t);
    const rest = 1 - tail - leg, up = ss(0.36, 0.5, z), head = ss(0.48, 0.58, z), jaw = ss(0.61, 0.66, z) * (1 - ss(0.585, 0.605, y));
    w.jaw = rest * head * jaw; w.head = rest * head * (1 - jaw); w.neck = rest * up * (1 - head);
    const trunk = rest * (1 - up) * (1 - head * (up < 1 ? 0 : 1)), c = ss(-0.06, 0.16, z), h = 1 - ss(-0.26, -0.06, z); w.chest = trunk * c; w.hips = trunk * h; w.body = trunk * Math.max(0, 1 - c - h);
    return w;
  },
  clips: (stride) => ({
    Idle: { dur: 2.4, pose: (t) => ({ at: [0, -0.01 - 0.006 * wave(t), 0], chest: [0.015 * wave(t), 0, 0], neck: [0.05 * wave(t, 0.2), 0.1 * wave(t, 0.1), 0], head: [0.04 * wave(t, 0.4), 0.12 * wave(t, 0.1), 0.05 * wave(t, 0.6)], jaw: [0.1 + 0.06 * wave(t, 0, 3), 0, 0], tail: [0.05 * wave(t), 0.25 * wave(t, 0, 2), 0], tip: [0, 0.25 * wave(t, -0.1, 2), 0] }) },
    Walk: { dur: 0.7, pose: (p) => ({ at: [0, -0.03 - 0.01 * cosine(p, 0.1, 2), 0], chest: [0, 0.07 * cosine(p), 0.04 * wave(p)], hips: [0, -0.09 * cosine(p), 0.04 * wave(p, 0.25)], neck: [0.08 + 0.04 * wave(p, 0.1, 2), -0.05 * cosine(p), 0], head: [-0.06, -0.02 * cosine(p), 0], jaw: [0.12, 0, 0], tail: [0.1, 0.2 * wave(p), 0], tip: [0, 0.25 * wave(p, -0.12), 0],
      ...feet(p, { footFL: 0, footBR: 0.06, footFR: 0.5, footBL: 0.56 }, stride, { down: 0.52, lift: 0.1, max: 0.24 }) }) },
    // A gallop: the back coils and stretches, hind feet then front feet.
    Run: { dur: 0.42, pose: (p) => ({ at: [0, -0.02 + 0.05 * wave(p, 0.1), 0], body: [0.1 * cosine(p, 0.05), 0, 0], chest: [-0.12 * wave(p, 0.05), 0, 0], hips: [-0.24 * wave(p, 0.05), 0, 0], neck: [0.15 - 0.1 * cosine(p, 0.05), 0, 0], head: [-0.12, 0, 0], jaw: [0.2, 0, 0], tail: [-0.5 + 0.2 * wave(p), 0, 0], tip: [-0.2 + 0.2 * wave(p, -0.15), 0, 0],
      ...feet(p, { footBL: 0, footBR: 0.92, footFL: 0.5, footFR: 0.4 }, stride * RUN, { down: 0.36, lift: 0.14, roll: 0.6, max: 0.32 }) }) },
    Bite: { dur: 0.6, keys: [
      [0, {}],
      [0.18, { at: [0, -0.07, -0.1], body: [-0.12, 0, 0], neck: [-0.25, 0, 0], head: [-0.2, 0, 0], jaw: [0.55, 0, 0], tail: [-0.3, 0, 0] }],
      [0.3, { at: [0, -0.02, 0.16], body: [0.1, 0, 0], neck: [0.2, 0, 0], head: [0.15, 0, 0.15], jaw: [0, 0, 0], tail: [0.2, 0, 0] }],
      [0.42, { at: [0, -0.03, 0.12], body: [0.08, 0, 0], neck: [0.2, 0.2, 0], head: [0.1, 0.1, -0.15], jaw: [0, 0, 0], tail: [0.1, 0, 0] }],
      [0.6, {}]] },
    Hit: { dur: 0.35, keys: [[0, {}], [0.09, { at: [0, -0.05, -0.05], body: [-0.05, 0.08, 0.08], neck: [0.2, 0.25, 0], head: [0.15, 0.2, 0], jaw: [0.35, 0, 0], tail: [0.4, 0, 0] }], [0.35, {}]] },
    // It staggers and rolls onto its side.
    Death: { dur: 1, ground: true, keys: [
      [0, {}],
      [0.25, { at: [0, -0.12, 0], body: [0.1, 0.05, 0.15], neck: [-0.3, 0, 0], head: [-0.2, 0, 0], jaw: [0.5, 0, 0], tail: [0.3, 0, 0] }],
      [0.65, { at: [0.1, -0.33, 0], body: [0, 0.1, -1.15], neck: [0.1, 0, -0.1], head: [0.1, 0, -0.1], jaw: [0.3, 0, 0], tail: [0.3, 0, 0], step_footFL: [0.1, 0.3, 0.05], step_footBL: [0.1, 0.3, -0.02], step_footFR: [0.32, 0.03, 0.08], step_footBR: [0.32, 0.03, -0.05], sole_footFL: [0, 0, -1], sole_footBL: [0, 0, -1], sole_footFR: [0, 0, -1.2], sole_footBR: [0, 0, -1.2] }],
      [1, { at: [0.12, -0.38, 0], body: [0, 0.12, -1.45], neck: [0.15, 0, -0.1], head: [0.1, 0, -0.05], jaw: [0.2, 0, 0], tail: [0.2, 0.1, 0], tip: [0.1, 0, 0], step_footFL: [0.22, 0.28, 0.08], step_footBL: [0.22, 0.28, -0.05], step_footFR: [0.42, 0.06, 0.1], step_footBR: [0.42, 0.06, -0.08], sole_footFL: [0, 0, -1.4], sole_footBL: [0, 0, -1.4], sole_footFR: [0, 0, -1.4], sole_footBR: [0, 0, -1.4] }]] },
  }),
};
