// The Sporecap (V.13): a sour-faced toadstool on four stubby legs. It comes in packs: kept light. Its cap wobbles after it.
import { both, chain, feet, wave, cosine } from './lib.mjs';
const LEG = (s) => [[0.2, 0.25, 0.16 * s], [0.29, 0.18, 0.21 * s], [0.25, 0.07, 0.2 * s], [0.25, 0, 0.24 * s]];

export default {
  node: 'Sporecap', kind: 'sporecap', raw: 'art/sporecap/sporecap-raw.glb',
  build: { triangles: 3600, texture: 512, quality: 86, fill: 0.16, smooth: 2, fps: 30, shines: (r, g, b) => r > 170 && g > r * 0.6 && b < r * 0.3 },
  bones: { body: [null, [0, 0.25, 0]], cap: ['body', [0, 0.54, 0]], hipF: ['body', LEG(1)[0]], kneeF: ['hipF', LEG(1)[1]], footF: ['kneeF', LEG(1)[2]], hipB: ['body', LEG(-1)[0]], kneeB: ['hipB', LEG(-1)[1]], footB: ['kneeB', LEG(-1)[2]] },
  sided: ['hipF', 'kneeF', 'footF', 'hipB', 'kneeB', 'footB'],
  legs: [{ hip: 'hipF', knee: 'kneeF', foot: 'footF', fwd: 0 }, { hip: 'hipB', knee: 'kneeB', foot: 'footB', fwd: 0 }],
  region(x, y, z, ss) {
    const w = {}, F = z > 0 ? 'F' : 'B', rim = 0.5 + 0.2 * z, r = Math.hypot(x, z), under = r < 0.27 ? Math.max(rim, 0.56) : rim - 0.4 * Math.min(0.12, r - 0.27);
    const cap = ss(under - 0.02, under + 0.02, y);
    const leg = (1 - cap) * (1 - ss(0.2, 0.28, y)) * Math.max(ss(0.19, 0.24, x + 0.4 * Math.max(0, Math.abs(z) - 0.12)), 1 - ss(0.09, 0.12, y));
    const l = chain([x, y, z], LEG(z > 0 ? 1 : -1), ss, 0.025); ['hip', 'knee', 'foot'].forEach((n, i) => { w[n + F] = leg * l[i]; });
    w.cap = cap; w.body = 1 - cap - leg;
    return w;
  },
  clips: (stride) => ({
    Idle: { dur: 1.8, pose: (t) => ({ at: [0, -0.015 - 0.012 * wave(t), 0], body: [0, 0.05 * wave(t, 0.1), 0.02 * wave(t)], size_body: [0.02 * wave(t), -0.02 * wave(t), 0.02 * wave(t)], cap: [0.05 * wave(t, -0.15), 0, 0.05 * wave(t, 0.1)] }) },
    Walk: { dur: 0.5, pose: (p) => ({ at: [0, -0.02 + 0.03 * wave(p, 0, 2), 0], body: [0.06, 0.08 * cosine(p), 0.1 * wave(p)], cap: [-0.05 + 0.1 * wave(p, -0.18, 2), 0, 0.14 * wave(p, -0.15)], size_cap: [-0.03 * wave(p, -0.15, 2), 0.07 * wave(p, -0.15, 2), -0.03 * wave(p, -0.15, 2)],
      ...feet(p, { footFL: 0, footBR: 0.05, footFR: 0.5, footBL: 0.55 }, stride, { down: 0.45, lift: 0.1, max: 0.16 }) }) },
    // A headbutt that ends in its teeth.
    Bite: { dur: 0.6, keys: [
      [0, {}],
      [0.18, { at: [0, -0.05, -0.1], body: [-0.32, 0, 0], cap: [-0.25, 0, 0], size_cap: [0.05, -0.1, 0.05] }],
      [0.3, { at: [0, 0.03, 0.2], body: [0.35, 0, 0], cap: [0.25, 0, 0], size_cap: [-0.04, 0.12, -0.04] }],
      [0.4, { at: [0, -0.02, 0.12], body: [0.15, 0, 0], cap: [-0.12, 0, 0], size_cap: [0.03, -0.06, 0.03] }],
      [0.6, {}]] },
    Hit: { dur: 0.35, keys: [[0, {}], [0.09, { at: [0, -0.05, -0.06], body: [-0.2, 0.1, 0.1], cap: [-0.2, 0, 0.15], size_cap: [0.08, -0.18, 0.08] }], [0.2, { cap: [0.12, 0, -0.08], size_cap: [-0.03, 0.08, -0.03] }], [0.35, {}]] },
    // It tips over and the cap folds flat.
    Death: { dur: 0.8, ground: true, keys: [
      [0, {}],
      [0.18, { at: [0, 0.06, -0.05], body: [-0.3, 0, 0.1], cap: [-0.2, 0, 0], size_cap: [0.05, -0.12, 0.05] }],
      [0.5, { at: [0, -0.12, 0.02], body: [0.15, 0.1, 0.25], cap: [0.3, 0, 0.1], size_body: [0.12, -0.35, 0.12], size_cap: [0.1, -0.25, 0.1], ...both({ step_footF: [0.1, 0.01, 0.1], step_footB: [0.1, 0.01, -0.08], sole_footF: [-0.3, 0, 0.7], sole_footB: [0.3, 0, 0.7] }) }],
      [0.8, { at: [0, -0.14, 0.02], body: [0.15, 0.12, 0.28], cap: [0.35, 0, 0.12], size_body: [0.18, -0.55, 0.18], size_cap: [0.14, -0.4, 0.14], ...both({ step_footF: [0.12, 0.02, 0.12], step_footB: [0.12, 0.02, -0.1], sole_footF: [-0.4, 0, 0.9], sole_footB: [0.4, 0, 0.9] }) }]] },
  }),
};
