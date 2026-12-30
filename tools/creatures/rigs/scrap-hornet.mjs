// The Scrap Hornet (V.21), the Unbound scout: a rusty drone round a fat engine drum. It flies like the Skimmer.
import { scoutClips } from './scout-clips.mjs';

export default {
  node: 'Scrap_Hornet', kind: 'scrapHornet', raw: 'art/scrap-hornet/scrap-hornet-raw.glb', turn: true, floats: true,
  build: { triangles: 4500, texture: 512, quality: 88, fill: 0.16, smooth: 0, fps: 30, shines: (r, g, b) => r > 185 && g > 140 && b < 140 },
  bones: { body: [null, [0, 0.55, 0]], wing: ['body', [0.3, 0.5, 0]], gun: ['body', [0, 0.19, 0.42]] },
  sided: ['wing'],
  region(x, y, z, ss) {
    const gun = y < 0.195 && z > 0.29 ? 1 : 0, wing = (1 - gun) * ss(0.29, 0.35, x) * ss(-0.7, -0.6, z);   // not the tail fins
    return { gun, wing, body: 1 - gun - wing };
  },
  clips: scoutClips,
};
