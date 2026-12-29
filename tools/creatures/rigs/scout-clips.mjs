// How the two scouts (skimmer.mjs, scrap-hornet.mjs) fly.
import { both, wave } from './lib.mjs';

export const scoutClips = () => ({
  Idle: { dur: 3, pose: (t) => ({ body: [0.04 * wave(t, 0.2), 0.12 * wave(t), 0.05 * wave(t, 0.35)], gun: [0.08 * wave(t, 0.1), 0.25 * wave(t, 0.6), 0], ...both({ wing: [0, 0, 0.05 * wave(t, 0.5)] }) }) },
  Fly: { dur: 0.9, pose: (t) => ({ body: [0.2 + 0.02 * wave(t), 0, 0.05 * wave(t, 0.2)], gun: [-0.02, 0, 0], ...both({ wing: [0, 0, 0.05 + 0.03 * wave(t, 0.4, 2)] }) }) },
  Shoot: { dur: 0.3, keys: [[0, { body: [0.06, 0, 0] }], [0.08, { at: [0, 0.01, -0.05], body: [-0.06, 0, 0], size_gun: [0.12, 0.12, -0.35] }], [0.3, { body: [0.06, 0, 0] }]] },
  Hit: { dur: 0.35, keys: [[0, {}], [0.09, { at: [0, -0.06, -0.05], body: [-0.15, 0.15, 0.4], ...both({ wing: [0, 0, 0.15] }) }], [0.35, {}]] },
  // It rolls over one wing and dives.
  Death: { dur: 0.7, keys: [[0, {}], [0.2, { body: [-0.1, 0.2, -0.6] }], [0.7, { body: [0.8, 0.8, -2.6], wingL: [0, 0, 0.6], wingR: [0.4, 0, 0.3] }]] },
});
