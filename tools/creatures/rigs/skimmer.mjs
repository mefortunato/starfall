// The Skimmer (V.21), the Aurex scout: a rigid dart that banks and leans, with wings that flex a little and a gun that kicks.
import { scoutClips } from './scout-clips.mjs';

const isGun = (x, y) => y < 0.185 && x < 0.15;

export default {
  node: 'Skimmer', kind: 'skimmer', raw: 'art/skimmer/skimmer-raw.glb', floats: true,
  build: { triangles: 4000, texture: 512, quality: 88, fill: 0.16, smooth: 0, fps: 30, shines: (r, g, b) => b > 150 && g > 150 && r < g * 0.6 },
  bones: { body: [null, [0, 0.45, 0]], wing: ['body', [0.3, 0.42, -0.05]], gun: ['body', [0, 0.18, 0.35]] },
  sided: ['wing'],
  adjust: (x, y, z) => [x, y, isGun(Math.abs(x), y) ? z + 0.12 : z],   // the mesh has the gun centred under the hull; the art has it reach past the nose
  region(x, y, z, ss) {
    const wing = ss(0.26, 0.36, x), gun = isGun(x, y) ? 1 : 0;
    return { gun, wing: (1 - gun) * wing, body: (1 - gun) * (1 - wing) };
  },
  clips: scoutClips,
};
