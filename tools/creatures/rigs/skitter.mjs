// The Skitter (V.13): four walking legs under the body, two claw arms in front. Small and many: kept light.
import { both, chain, feet, wave, cosine } from './lib.mjs';
const MID = [[0.15, 0.4, 0], [0.35, 0.43, 0.04], [0.49, 0.17, 0.11], [0.53, 0, 0.13]], REAR = [[0.15, 0.4, -0.22], [0.31, 0.44, -0.39], [0.385, 0.17, -0.49], [0.41, 0, -0.54]];
const ARM = [[0.17, 0.56, 0.24], [0.2, 0.39, 0.3], [0.22, 0.5, 0.48], [0.25, 0.15, 0.67]];

export default {
  node: 'Skitter', kind: 'skitter', raw: 'art/skitter/skitter-raw.glb', turn: true,
  build: { triangles: 3600, texture: 512, quality: 86, fill: 0.16, smooth: 3, fps: 30,
    lime: { min: 80, blueMax: 0.42, redMin: 0.6, redMax: 1.14, redGain: 0.95 }, eyes: { min: 120, greenMax: 0.42, blueMax: 0.42, to: [255, 154, 46] } },
  bones: {
    body: [null, [0, 0.55, 0.08]], back: ['body', [0, 0.6, 0.03]], sac: ['back', [0, 0.74, -0.17]], head: ['body', [0, 0.68, 0.27]],
    arm: ['body', ARM[0]], fore: ['arm', ARM[1]], hand: ['fore', ARM[2]],
    hipF: ['body', MID[0]], kneeF: ['hipF', MID[1]], footF: ['kneeF', MID[2]], hipB: ['body', REAR[0]], kneeB: ['hipB', REAR[1]], footB: ['kneeB', REAR[2]],
  },
  sided: ['arm', 'fore', 'hand', 'hipF', 'kneeF', 'footF', 'hipB', 'kneeB', 'footB'],
  legs: [{ hip: 'hipF', knee: 'kneeF', foot: 'footF', fwd: 0 }, { hip: 'hipB', knee: 'kneeB', foot: 'footB', fwd: 0 }],
  region(x, y, z, ss) {
    const w = {}, p = [x, y, z];
    const arm = z > 0.6 ? 1 : ss(0.16, 0.2, z) * (1 - ss(0.56, 0.62, y)) * ss(0.09, 0.14, x);
    const leg = (1 - arm) * (z < 0.2 ? 1 : 0) * Math.max(ss(0.14, 0.2, x) * (1 - ss(0.48, 0.54, y)), 1 - ss(0.36, 0.4, y));
    const a = chain(p, ARM, ss), b = chain(p, z > -0.12 ? MID : REAR, ss), F = z > -0.12 ? 'F' : 'B';
    ['arm', 'fore', 'hand'].forEach((n, i) => { w[n] = arm * a[i]; });
    ['hip', 'knee', 'foot'].forEach((n, i) => { w[n + F] = leg * b[i]; });
    const rest = 1 - arm - leg, head = Math.max(ss(0.25, 0.32, z), ss(0.83, 0.87, y) * ss(0.1, 0.2, z)), back = 1 - ss(-0.02, 0.06, z);
    const sac = ss(0.68, 0.72, y) * ss(-0.32, -0.29, z) * (1 - ss(-0.05, -0.02, z)) * (1 - ss(0.15, 0.18, x));
    w.head = rest * head; w.sac = rest * (1 - head) * back * sac; w.back = rest * (1 - head) * back * (1 - sac); w.body = rest * (1 - head) * (1 - back);
    return w;
  },
  clips: (stride) => ({
    Idle: { dur: 2, pose: (t) => ({ at: [0, -0.02 - 0.012 * wave(t), 0], back: [0.03 * wave(t, 0.1), 0, 0], size_sac: [0.03 * wave(t), 0.05 * wave(t), 0.03 * wave(t)], head: [0.06 * wave(t, 0.3), 0.14 * wave(t, 0.1), 0.05 * wave(t, 0.6)],
      ...both({ arm: [-0.08 * wave(t, 0.2), 0, 0.05], fore: [0.1 * wave(t, 0.35), 0, 0], hand: [0.14 * wave(t, 0.5, 2), 0, 0] }) }) },
    // Diagonal pairs, low and quick; the arms reach with the opposite leg.
    Walk: { dur: 0.34, pose: (p) => ({ at: [0, -0.05 - 0.015 * cosine(p, 0, 2), 0.02], body: [0.05, 0.05 * cosine(p), 0.04 * wave(p)], back: [0.04 * wave(p, 0.1, 2), -0.1 * cosine(p), 0], head: [-0.06 - 0.03 * wave(p, 0.2, 2), -0.05 * cosine(p), 0],
      armL: [-0.25 + 0.3 * cosine(p), 0, 0.08], armR: [-0.25 - 0.3 * cosine(p), 0, -0.08], foreL: [0.2 * wave(p), 0, 0], foreR: [-0.2 * wave(p), 0, 0], handL: [-0.25, 0, 0], handR: [-0.25, 0, 0],
      ...feet(p, { footFL: 0, footBR: 0.04, footFR: 0.5, footBL: 0.54 }, stride, { down: 0.45, lift: 0.14, max: 0.3 }) }) },
    // A pounce with both claws.
    Bite: { dur: 0.6, keys: [
      [0, {}],
      [0.16, { at: [0, -0.08, -0.12], body: [-0.28, 0, 0], head: [-0.15, 0, 0], ...both({ arm: [-0.7, 0, 0.35], fore: [-0.5, 0, 0], hand: [-0.6, 0, 0] }) }],
      [0.3, { at: [0, -0.05, 0.2], body: [0.2, 0, 0], head: [0.2, 0, 0], ...both({ arm: [-0.35, 0, -0.05], fore: [0.1, 0, 0], hand: [0.5, 0, 0] }) }],
      [0.4, { at: [0, -0.06, 0.16], body: [0.18, 0, 0], head: [0.1, 0, 0], ...both({ arm: [-0.25, 0, 0], fore: [0.1, 0, 0], hand: [0.45, 0, 0] }) }],
      [0.6, {}]] },
    Hit: { dur: 0.35, keys: [[0, {}], [0.09, { at: [0, -0.05, -0.08], body: [-0.15, 0.12, 0.1], head: [-0.3, 0.2, 0], ...both({ arm: [-0.4, 0, 0.3], fore: [-0.3, 0, 0] }) }], [0.35, {}]] },
    // Its legs give way outwards and it drops on its belly.
    Death: { dur: 0.8, ground: true, keys: [
      [0, {}],
      [0.2, { at: [0, 0.06, -0.05], body: [-0.35, 0.1, 0.1], head: [-0.4, 0, 0], ...both({ arm: [-0.9, 0, 0.6], fore: [-0.5, 0, 0], hand: [-0.6, 0, 0] }) }],
      [0.5, { at: [0, -0.36, 0], body: [0.12, 0.2, 0.18], back: [0.05, 0, 0], head: [0.35, 0.2, 0.1], size_sac: [0.05, -0.35, 0.05], ...both({ arm: [-0.45, 0, 0.7], fore: [-0.5, 0, 0], hand: [-0.6, 0, 0], step_footF: [0.16, 0, 0.12], step_footB: [0.14, 0, -0.1], sole_footF: [0, 0, 0.6], sole_footB: [0, 0, 0.6] }) }],
      [0.8, { at: [0, -0.38, 0], body: [0.1, 0.25, 0.2], back: [0.08, 0, 0], head: [0.4, 0.25, 0.1], size_sac: [0.05, -0.5, 0.05], ...both({ arm: [-0.45, 0, 0.75], fore: [-0.45, 0, 0], hand: [-0.6, 0, 0], step_footF: [0.18, 0, 0.12], step_footB: [0.16, 0, -0.1], sole_footF: [0, 0, 0.7], sole_footB: [0, 0, 0.7] }) }]] },
  }),
};
