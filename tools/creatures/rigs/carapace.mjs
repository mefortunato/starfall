// The Carapace (V.15): a tusked battering ram, armoured in front, soft and glowing behind.
import { both, chain, feet, wave, cosine } from './lib.mjs';
const FRONT = [[0.25, 0.5, 0.18], [0.25, 0.3, 0.08], [0.24, 0.09, 0.2], [0.23, 0, 0.3]], REAR = [[0.21, 0.45, -0.32], [0.21, 0.27, -0.34], [0.2, 0.09, -0.47], [0.2, 0, -0.4]];

export default {
  node: 'Carapace', kind: 'carapace', raw: 'art/carapace/carapace-raw.glb',
  build: { triangles: 7000, texture: 1024, quality: 82, fill: 0.16, smooth: 4, fps: 30,
    lime: { min: 80, blueMax: 0.42, redMin: 0.6, redMax: 1.14, redGain: 0.95 }, eyes: { min: 120, greenMax: 0.42, blueMax: 0.42, to: [255, 154, 46] } },
  bones: {
    body: [null, [0, 0.5, -0.05]], chest: ['body', [0, 0.55, 0.08]], hips: ['body', [0, 0.55, -0.18]], tail: ['hips', [0, 0.57, -0.59]], head: ['chest', [0, 0.5, 0.42]],
    hipF: ['chest', FRONT[0]], kneeF: ['hipF', FRONT[1]], footF: ['kneeF', FRONT[2]], hipB: ['hips', REAR[0]], kneeB: ['hipB', REAR[1]], footB: ['kneeB', REAR[2]],
  },
  sided: ['hipF', 'kneeF', 'footF', 'hipB', 'kneeB', 'footB'],
  legs: [{ hip: 'hipF', knee: 'kneeF', foot: 'footF', fwd: -0.2 }, { hip: 'hipB', knee: 'kneeB', foot: 'footB', fwd: 0.3 }],
  region(x, y, z, ss) {
    const w = {}, F = z > -0.13, head = ss(0.44, 0.49, z);
    const leg = F ? (1 - head) * ss(0.13, 0.2, x + 0.3 * Math.max(0, 0.22 - y)) * (1 - ss(0.44, 0.6, y)) * (1 - ss(0.34, 0.42, z)) : (1 - ss(0.32, 0.52, y)) * Math.max(ss(0.07, 0.14, x), 1 - ss(0.2, 0.24, y));
    const l = chain([x, y, z], F ? FRONT : REAR, ss, 0.04); ['hip', 'knee', 'foot'].forEach((n, i) => { w[n + (F ? 'F' : 'B')] = leg * l[i]; });
    const rest = 1 - leg - (F ? head : 0), tail = 1 - ss(-0.62, -0.56, z); if (F) w.head = head;
    const h = 1 - ss(-0.32, -0.06, z), c = ss(-0.08, 0.14, z); w.tail = rest * tail; w.hips = rest * (1 - tail) * h; w.chest = rest * (1 - h) * c; w.body = rest * (1 - h) * (1 - c);
    return w;
  },
  clips: (stride) => ({
    Idle: { dur: 2.8, pose: (t) => ({ at: [0, -0.01 - 0.006 * wave(t), 0], chest: [0.012 * wave(t), 0, 0], size_hips: [0.02 * wave(t), 0.02 * wave(t), 0], head: [0.03 * wave(t, 0.2), 0.08 * wave(t, 0.1), 0.02 * wave(t, 0.5)], tail: [0, 0.3 * wave(t, 0, 2), 0] }) },
    Walk: { dur: 0.95, pose: (p) => ({ at: [0.012 * wave(p), -0.025 - 0.012 * cosine(p, 0.1, 2), 0], body: [0, 0, 0.035 * wave(p)], chest: [0.02, 0.06 * cosine(p), 0.02 * wave(p)], hips: [0, -0.08 * cosine(p), 0.03 * wave(p, 0.2)], head: [0.06 + 0.04 * wave(p, 0.1, 2), -0.05 * cosine(p), 0], tail: [0, 0.3 * wave(p), 0],
      ...feet(p, { footFL: 0, footBR: 0.1, footFR: 0.5, footBL: 0.6 }, stride, { down: 0.56, lift: 0.08, max: 0.2 }) }) },
    // The head goes down behind the shield, rams, and hooks up with the tusks.
    Gore: { dur: 0.8, keys: [
      [0, {}],
      [0.24, { at: [0, -0.05, -0.14], body: [0.03, 0, 0], head: [0.38, 0, 0], tail: [-0.3, 0, 0] }],
      [0.4, { at: [0, -0.01, 0.17], body: [-0.05, 0, 0], head: [-0.22, 0, 0.06], tail: [0.2, 0, 0] }],
      [0.52, { at: [0, 0, 0.12], body: [-0.06, 0, 0], head: [-0.32, 0.05, -0.08], tail: [0.1, 0, 0] }],
      [0.8, {}]] },
    Hit: { dur: 0.4, keys: [[0, {}], [0.1, { at: [0, -0.03, -0.05], body: [0, 0.04, 0.04], head: [0.14, 0.12, 0.05] }], [0.4, {}]] },
    // It staggers and topples onto its side.
    Death: { dur: 1.3, ground: true, keys: [
      [0, {}],
      [0.3, { at: [-0.03, 0, -0.06], body: [-0.08, 0.04, 0.12], head: [-0.3, 0.12, 0] }],
      [0.8, { at: [0.12, -0.2, 0], body: [0, 0.1, -1.1], head: [0.1, 0, -0.1], tail: [0.3, 0, 0], step_footFL: [0.12, 0.3, 0.05], step_footBL: [0.12, 0.3, -0.03], step_footFR: [0.36, 0.05, 0.08], step_footBR: [0.36, 0.05, -0.05], sole_footFL: [0, 0, -1], sole_footBL: [0, 0, -1], sole_footFR: [0, 0, -1.1], sole_footBR: [0, 0, -1.1] }],
      [1.05, { at: [0.16, -0.21, 0], body: [0, 0.12, -1.38], head: [0.2, 0, -0.05], tail: [0.4, 0, 0], step_footFL: [0.26, 0.38, 0.06], step_footBL: [0.26, 0.38, -0.04], step_footFR: [0.46, 0.08, 0.1], step_footBR: [0.46, 0.08, -0.08], sole_footFL: [0, 0, -1.4], sole_footBL: [0, 0, -1.4], sole_footFR: [0, 0, -1.4], sole_footBR: [0, 0, -1.4] }],
      [1.3, { at: [0.15, -0.22, 0], body: [0, 0.12, -1.32], head: [0.25, 0, -0.12], tail: [0.5, 0, 0], step_footFL: [0.26, 0.3, 0.06], step_footBL: [0.26, 0.3, -0.04], step_footFR: [0.46, 0.08, 0.1], step_footBR: [0.46, 0.08, -0.08], sole_footFL: [0, 0, -1.35], sole_footBL: [0, 0, -1.35], sole_footFR: [0, 0, -1.4], sole_footBR: [0, 0, -1.4] }]] },
  }),
};
