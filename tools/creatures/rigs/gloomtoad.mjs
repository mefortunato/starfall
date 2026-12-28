// The Gloomtoad (V.15): a surly toad that hops, and spits from its violet throat pouch.
import { both, chain, feet, wave } from './lib.mjs';
const FRONT = [[0.33, 0.48, 0.18], [0.36, 0.27, 0.15], [0.34, 0.09, 0.27], [0.34, 0, 0.42]], REAR = [[0.27, 0.28, -0.42], [0.36, 0.22, -0.13], [0.35, 0.09, -0.42]];
const pouch = (k) => [k, k, k];

export default {
  node: 'Gloomtoad', kind: 'gloomtoad', raw: 'art/gloomtoad/gloomtoad-raw.glb', turn: 'x',
  build: { triangles: 5500, texture: 512, quality: 88, fill: 0.16, smooth: 3, fps: 30, shines: (r, g, b) => b > 95 && b > g * 1.4 && r > g * 1.1 },
  bones: {
    body: [null, [0, 0.4, -0.1]], chest: ['body', [0, 0.5, 0.05]], head: ['chest', [0, 0.68, 0.24]], pouch: ['head', [0, 0.6, 0.34]],
    hipF: ['chest', FRONT[0]], kneeF: ['hipF', FRONT[1]], footF: ['kneeF', FRONT[2]], hipB: ['body', REAR[0]], kneeB: ['hipB', REAR[1]], footB: ['kneeB', REAR[2]],
  },
  sided: ['hipF', 'kneeF', 'footF', 'hipB', 'kneeB', 'footB'],
  legs: [{ hip: 'hipF', knee: 'kneeF', foot: 'footF', fwd: -0.2 }, { hip: 'hipB', knee: 'kneeB', foot: 'footB', fwd: 0.3 }],
  region(x, y, z, ss) {
    const w = {}, F = z > 0.01;
    const leg = F ? (1 - ss(0.4, 0.54, y)) * Math.max(ss(0.2, 0.26, x), 1 - ss(0.07, 0.1, y)) : (1 - ss(0.34, 0.46, y)) * Math.max(ss(0.21, 0.29, x), 1 - ss(0.05, 0.08, y)) * (1 - ss(-0.6, -0.66, z));
    if (F) { const l = chain([x, y, z], FRONT, ss, 0.04); ['hipF', 'kneeF', 'footF'].forEach((n, i) => { w[n] = leg * l[i]; }); }
    else { const hip = ss(0.12, 0.2, y), foot = 1 - ss(0.05, 0.1, y - 0.1 * ss(-0.25, -0.1, z)); w.hipB = leg * hip; w.footB = leg * foot; w.kneeB = leg * Math.max(0, 1 - hip - foot); }
    const rest = 1 - leg, p = ss(0.31, 0.37, z) * (1 - ss(0.62, 0.7, y - 0.25 * Math.max(0, z - 0.4))) * ss(0.33, 0.38, y) * (1 - ss(0.24, 0.29, x)), head = ss(0.22, 0.32, z) * ss(0.55, 0.64, y);
    w.pouch = rest * p; w.head = rest * (1 - p) * head;
    const trunk = rest * (1 - p) * (1 - head), c = ss(-0.12, 0.12, z); w.chest = trunk * c; w.body = trunk * (1 - c);
    return w;
  },
  // The pouch is full when it sits still and slack when it hops, so it swells while the toad settles to spit.
  clips: (stride) => ({
    Idle: { dur: 2.4, pose: (t) => { const croak = Math.max(0, wave(t, 0, 2)) ** 2; return { at: [0, -0.012 - 0.008 * wave(t), 0], chest: [0.02 * wave(t), 0, 0], size_body: [0.015 * wave(t), 0.01 * wave(t), 0], head: [-0.05 * croak, 0.08 * wave(t, 0.1), 0], size_pouch: pouch(0.06 + 0.18 * croak) }; } },
    Walk: { dur: 0.55, pose: (p) => {
      const up = p > 0.42 ? Math.sin(Math.PI * (p - 0.42) / 0.58) : 0, sit = p < 0.42 ? Math.sin(Math.PI * p / 0.42) : 0;
      return { at: [0, 0.17 * up - 0.05 * sit, 0], body: [-0.22 * wave(p, -0.42) * (up > 0 ? 1 : 0.4), 0, 0], chest: [-0.08 * up + 0.06 * sit, 0, 0], head: [0.1 * up, 0, 0], size_pouch: pouch(-0.12 + 0.05 * sit),
        ...feet(p, { footBL: 0, footBR: 0.98, footFL: 0.1, footFR: 0.08 }, stride, { down: 0.45, lift: 0.17, roll: 0.5, max: 0.2 }) };
    } },
    Spit: { dur: 0.7, keys: [
      [0, {}],
      [0.22, { at: [0, -0.02, -0.07], body: [-0.1, 0, 0], head: [-0.22, 0, 0], size_pouch: pouch(0.5) }],
      [0.35, { at: [0, -0.02, 0.09], body: [0.08, 0, 0], head: [0.12, 0, 0], size_pouch: pouch(-0.35) }],
      [0.48, { at: [0, -0.02, 0.05], body: [0.05, 0, 0], head: [0.08, 0, 0], size_pouch: pouch(-0.25) }],
      [0.7, {}]] },
    Hit: { dur: 0.4, keys: [[0, {}], [0.1, { at: [0, -0.05, -0.04], body: [-0.06, 0.06, 0.05], head: [0.12, 0.14, 0.05], size_pouch: [0.1, -0.2, 0.1] }], [0.4, {}]] },
    // It slumps; the pouch empties.
    Death: { dur: 1, ground: true, keys: [
      [0, {}],
      [0.22, { at: [0, 0.03, -0.05], body: [-0.2, 0, 0.04], head: [-0.2, 0, 0], size_pouch: pouch(0.4) }],
      [0.6, { at: [0, -0.12, 0.03], body: [0.08, 0.05, 0.12], head: [0.18, 0.1, 0.08], size_pouch: [0, -0.4, -0.4], size_body: [0.06, -0.12, 0.04], ...both({ step_footF: [0.12, 0.02, 0.1], step_footB: [0.1, 0.01, -0.1], sole_footF: [-0.1, 0, 0.2] }) }],
      [1, { at: [0, -0.14, 0.03], body: [0.08, 0.06, 0.14], head: [0.24, 0.12, 0.12], size_pouch: [0, -0.5, -0.55], size_body: [0.1, -0.2, 0.06], ...both({ step_footF: [0.15, 0.03, 0.14], step_footB: [0.13, 0.02, -0.14], sole_footF: [-0.15, 0, 0.3] }) }]] },
  }),
};
