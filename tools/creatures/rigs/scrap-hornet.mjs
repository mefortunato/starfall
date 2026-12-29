// The Scrap Hornet (V.21), the Unbound scout: a rusty drone round a fat engine drum. It flies like the Skimmer.
import { scoutClips } from './scout-clips.mjs';

export default {
  node: 'Scrap_Hornet', kind: 'scrapHornet', raw: 'art/scrap-hornet/scrap-hornet-raw.glb', floats: true,
  build: { triangles: 4500, texture: 512, quality: 88, fill: 0.16, smooth: 0, fps: 30, shines: (r, g, b) => r > 225 && g > 150 && b < 150 },
  bones: { body: [null, [0, 0.55, 0]], wing: ['body', [0.3, 0.55, 0]], gun: ['body', [0, 0.2, 0.5]] },
  sided: ['wing'],
  region(x, y, z, ss) {
    const gun = y < 0.2 && x < 0.15 ? 1 : 0, wing = (1 - gun) * ss(0.28, 0.34, x) * ss(-0.35, -0.3, z);   // not the tail fins
    return { gun, wing, body: 1 - gun - wing };
  },
  clips: scoutClips,
};
