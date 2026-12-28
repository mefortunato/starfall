// The Wisp Drone (V.15), the Dronewright's companion: two tilting engines, a gun, two folded tool arms. Its blue parts take the owner's colour.
import { both, wave } from './lib.mjs';

export default {
  node: 'Wisp_Drone', kind: 'drone', raw: 'art/wisp-drone/wisp-drone-raw.glb', turn: true, floats: true,
  build: { triangles: 5000, texture: 512, quality: 88, fill: 0.16, smooth: 0, fps: 30, shines: (r, g, b) => r > 130 && g > r * 0.45 && g < r * 0.85 && b < r * 0.3 },
  bones: { body: [null, [0, 0.55, 0]], gun: ['body', [0, 0.3, 0.45]], engine: ['body', [0.33, 0.6, 0.02]], arm: ['body', [0.24, 0.33, 0]], hand: ['arm', [0.25, 0.17, -0.09]] },
  sided: ['engine', 'arm', 'hand'],
  region(x, y, z) {   // rigid parts, no blending
    if (x > 0.31) return { engine: 1 };
    if (z > 0.52 && y < 0.4) return { gun: 1 };
    if (x > 0.165 && y < 0.24 && Math.abs(z) < 0.26) return { hand: 1 };
    if (x > 0.2 && y < 0.36 && Math.abs(z) < 0.12) return { arm: 1 };
    return { body: 1 };
  },
  clips: () => ({
    Idle: { dur: 2.4, pose: (t) => ({ body: [0.03 * wave(t, 0.2), 0.05 * wave(t), 0.04 * wave(t, 0.4)], engineL: [0.1 * wave(t, 0.1), 0, -0.04 * wave(t, 0.4)], engineR: [0.1 * wave(t, 0.3), 0, -0.04 * wave(t, 0.4)], ...both({ arm: [0.12 * wave(t, 0.2), 0, 0], hand: [0.25 * wave(t, 0, 2), 0, 0] }) }) },
    Fly: { dur: 0.8, pose: (t) => ({ body: [0.22 + 0.02 * wave(t), 0, 0.03 * wave(t, 0.2)], engineL: [0.35 + 0.05 * wave(t), 0, 0], engineR: [0.35 + 0.05 * wave(t, 0.5), 0, 0], ...both({ arm: [0.5, 0, 0], hand: [0.3 + 0.05 * wave(t, 0, 2), 0, 0] }) }) },
    Shoot: { dur: 0.3, keys: [[0, {}], [0.09, { size_gun: [0.15, 0.15, -0.45], body: [-0.1, 0, 0], at: [0, 0.01, -0.06], ...both({ engine: [-0.2, 0, 0] }) }], [0.3, {}]] },
    Hit: { dur: 0.35, keys: [[0, {}], [0.09, { at: [0, -0.05, -0.05], body: [-0.12, 0.15, 0.3], engineL: [0.3, 0, 0], engineR: [-0.3, 0, 0] }], [0.35, {}]] },
    // One engine cuts out and it rolls over it.
    Death: { dur: 0.7, keys: [[0, {}], [0.2, { body: [0.1, 0.2, -0.5], engineL: [0.5, 0, 0.3], engineR: [-0.7, 0, 0] }], [0.7, { body: [0.9, 0.7, -2.4], engineL: [0.9, 0, 0.9], engineR: [-1.2, 0, -0.4] }]] },
  }),
};
