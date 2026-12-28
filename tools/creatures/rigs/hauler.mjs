// The Hauler: the commander's hired worker. A stocky figure in a padded suit with an open hopper on its back; the pick and the welder it
// works with are separate parts, hung on the right hand by client/src/worker-model.js.
import { both, chain, feet, wave, cosine } from './lib.mjs';
const Z = 0.095;   // the body stands in front of the middle of the model, because of the hopper
const LEG = [[0.095, 0.33, Z], [0.12, 0.21, Z + 0.02], [0.135, 0.075, Z - 0.01]], ARM = [[0.2, 0.68, Z - 0.02], [0.275, 0.55, Z - 0.02], [0.345, 0.435, Z], [0.39, 0.32, Z + 0.02]];
const DOWN = -0.42;   // the art holds the arms out: this brings them to the sides

export default {
  node: 'Hauler', kind: 'hauler', raw: 'art/hauler/hauler-raw.glb',
  build: { triangles: 5000, texture: 1024, quality: 86, fill: 0.16, smooth: 3, fps: 30, shines: (r, g, b) => r > 215 && g > 185 && b > 90 && b < r * 0.85 },
  bones: {
    body: [null, [0, 0.36, Z]], chest: ['body', [0, 0.46, Z]], head: ['chest', [0, 0.76, Z]], pack: ['chest', [0, 0.5, Z - 0.14]],
    arm: ['chest', ARM[0]], fore: ['arm', ARM[1]], hand: ['fore', ARM[2]], hip: ['body', LEG[0]], knee: ['hip', LEG[1]], foot: ['knee', LEG[2]],
  },
  sided: ['arm', 'fore', 'hand', 'hip', 'knee', 'foot'],
  legs: [{ hip: 'hip', knee: 'knee', foot: 'foot', fwd: 0.7 }],
  region(x, y, z, ss) {
    const w = {}, back = Z - z;                                                        // how far behind the middle of the body
    const pack = ss(0.115, 0.14, back) * ss(0.42, 0.45, y) * (1 - ss(0.81, 0.83, y));
    const head = (1 - pack) * ss(0.745, 0.775, y);
    const free = 1 - pack - head, arm = free * ss(-0.025, 0.02, x - (0.19 + 0.35 * Math.max(0, 0.6 - y))) * ss(0.24, 0.27, y);
    const a = chain([x, y, z], ARM, ss, 0.03); ['arm', 'fore', 'hand'].forEach((n, i) => { w[n] = arm * a[i]; });
    const left = free - arm, leg = left * (1 - ss(0.29, 0.36, y)), foot = 1 - ss(0.075, 0.115, y), hip = ss(0.18, 0.24, y);
    w.hip = leg * hip; w.foot = leg * foot; w.knee = leg * Math.max(0, 1 - hip - foot);
    const c = ss(0.38, 0.48, y); w.pack = pack; w.head = head; w.chest = (left - leg) * c; w.body = (left - leg) * (1 - c);
    return w;
  },
  clips: (stride) => {
    const rest = (o = {}) => both({ arm: [0, 0, DOWN], fore: [-0.25, 0, 0], ...o });
    return {
      Idle: { dur: 3.6, pose: (t) => ({ at: [0, -0.006 - 0.004 * wave(t), 0], chest: [0.03 + 0.02 * wave(t), 0, 0], size_chest: [0.01 * wave(t), 0.006 * wave(t), 0.015 * wave(t)], head: [0.02 * wave(t, 0.2), 0.35 * wave(t), 0], ...rest({ arm: [0.03 * wave(t, 0.2), 0, DOWN + 0.02 * wave(t)] }) }) },
      Walk: { dur: 0.8, pose: (p) => ({ at: [0.012 * wave(p), -0.012 - 0.01 * cosine(p, 0, 2), 0], body: [0.04, 0.08 * cosine(p), 0.04 * wave(p)], chest: [0.05, -0.16 * cosine(p), -0.03 * wave(p)], head: [-0.05, 0.08 * cosine(p), 0], pack: [0.03 * cosine(p, 0.1, 2), 0, 0],
        armL: [0.5 * cosine(p), 0, DOWN], armR: [-0.5 * cosine(p), 0, -DOWN], foreL: [-0.4 + 0.2 * cosine(p), 0, 0], foreR: [-0.4 - 0.2 * cosine(p), 0, 0],
        ...feet(p, { footL: 0, footR: 0.5 }, stride, { down: 0.56, lift: 0.06, roll: 0.35, max: 0.14 }) }) },
      // Its usual pace: a short-legged jog, leaning into the load.
      Run: { dur: 0.5, pose: (p) => ({ at: [0, -0.01 - 0.022 * cosine(p, 0.06, 2), 0.01], body: [0.1, 0.12 * cosine(p), 0.03 * wave(p)], chest: [0.1, -0.26 * cosine(p), -0.03 * wave(p)], head: [-0.15, 0.14 * cosine(p), 0], pack: [0.06 * cosine(p, 0.12, 2), 0, 0.03 * wave(p)],
        armL: [0.8 * cosine(p), 0, DOWN], armR: [-0.8 * cosine(p), 0, -DOWN], foreL: [-1.1 + 0.2 * cosine(p), 0, 0], foreR: [-1.1 - 0.2 * cosine(p), 0, 0],
        ...feet(p, { footL: 0, footR: 0.5 }, stride * 1.9, { down: 0.4, lift: 0.13, roll: 0.7, max: 0.19 }) }) },
      // The pick: up over the right shoulder, down in front of the boots, and a tug to free it.
      Dig: { dur: 1.2, keys: [
        [0, { at: [0, -0.03, 0], body: [0.14, 0, 0], chest: [0.2, 0.1, 0], head: [0.05, 0, 0], armR: [-0.7, 0, 0.3], foreR: [-0.5, 0, 0], armL: [-0.75, 0, -0.5], foreL: [-0.6, 0, 0], ...both({ step_foot: [0.02, 0, 0] }) }],
        [0.5, { at: [0, 0, -0.02], body: [-0.05, -0.1, 0], chest: [-0.2, -0.25, 0], head: [0.15, 0.2, 0], armR: [-2.5, 0, 0.15], foreR: [-0.7, 0, 0], armL: [-2, 0, -0.6], foreL: [-0.8, 0, 0], ...both({ step_foot: [0.02, 0, 0] }) }],
        [0.72, { at: [0, -0.06, 0.02], body: [0.3, 0.05, 0], chest: [0.4, 0.15, 0], head: [-0.2, -0.1, 0], armR: [-0.95, 0, 0.3], foreR: [-0.15, 0, 0], armL: [-1, 0, -0.5], foreL: [-0.3, 0, 0], ...both({ step_foot: [0.02, 0, 0] }) }],
        [0.9, { at: [0, -0.055, 0.02], body: [0.28, 0.05, 0], chest: [0.36, 0.15, 0], head: [-0.18, -0.1, 0], armR: [-0.9, 0, 0.3], foreR: [-0.25, 0, 0], armL: [-0.95, 0, -0.5], foreL: [-0.4, 0, 0], ...both({ step_foot: [0.02, 0, 0] }) }],
        [1.2, { at: [0, -0.03, 0], body: [0.14, 0, 0], chest: [0.2, 0.1, 0], head: [0.05, 0, 0], armR: [-0.7, 0, 0.3], foreR: [-0.5, 0, 0], armL: [-0.75, 0, -0.5], foreL: [-0.6, 0, 0], ...both({ step_foot: [0.02, 0, 0] }) }]] },
      // The welder: a low crouch, the right hand drawing a seam from side to side, the left one shading the visor.
      Weld: { dur: 2, pose: (t) => ({ at: [0, -0.045 + 0.004 * wave(t, 0, 2), 0], body: [0.16, 0, 0], chest: [0.22, 0.12 * wave(t), 0], head: [0.08, 0.1 * wave(t, 0.05), 0],
        armR: [-1.05 + 0.05 * wave(t, 0, 4), 0.18 * wave(t), 0.3], foreR: [-0.35, 0, 0], armL: [-1.25, 0, -0.35], foreL: [-1.0 + 0.05 * wave(t, 0.3), 0, 0], ...both({ step_foot: [0.025, 0, 0] }) }) },
      Hit: { dur: 0.35, keys: [[0, rest()], [0.09, { at: [0, -0.02, -0.03], chest: [-0.2, 0.2, 0.05], head: [-0.2, 0.2, 0.05], ...rest({ arm: [-0.3, 0, -0.1], fore: [-0.7, 0, 0] }) }], [0.35, rest()]] },
      // To its knees, then onto its face under the hopper.
      Death: { dur: 1.2, ground: true, keys: [
        [0, rest()],
        [0.22, { at: [0, -0.02, -0.03], chest: [-0.25, 0.1, 0], head: [-0.3, 0.1, 0], ...rest({ arm: [-0.5, 0, 0], fore: [-0.6, 0, 0] }) }],
        [0.6, { at: [0, -0.13, 0.02], body: [0.2, 0, 0.05], chest: [0.25, 0, 0], head: [0.3, 0.1, 0], ...rest({ arm: [-0.4, 0, -0.2], step_foot: [0.03, 0.06, -0.1], sole_foot: [0.9, 0, 0] }) }],
        [0.95, { at: [0, -0.17, 0.12], body: [1.15, 0, 0.08], chest: [0.3, 0, 0], head: [-0.4, 0.3, 0.1], ...rest({ arm: [-2.2, 0, 0], fore: [-0.3, 0, 0], step_foot: [0.04, 0.07, -0.18], sole_foot: [1.35, 0, 0] }) }],
        [1.2, { at: [0, -0.18, 0.12], body: [1.25, 0, 0.1], chest: [0.3, 0, 0], head: [-0.4, 0.4, 0.15], ...rest({ arm: [-2.4, 0, 0.1], fore: [-0.2, 0, 0], step_foot: [0.04, 0.07, -0.19], sole_foot: [1.45, 0, 0] }) }]] },
    };
  },
};
