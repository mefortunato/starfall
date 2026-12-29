// The Wreck Crawler (V.21), the Unbound siege machine: a dozer blade in front, a boiler behind. The blade rides with the tracks.
import { crawlerClips, onGun } from './crawler-lib.mjs';
const GUN = { at: [0.55, -0.1], tilt: 0.47, r: 0.125, wide: 0.115, back: 0.25, front: 1.2 };

export default {
  node: 'Wreck_Crawler', kind: 'wreckCrawler', raw: 'art/wreck-crawler/wreck-crawler-raw.glb',
  build: { triangles: 6500, texture: 1024, quality: 86, fill: 0.16, smooth: 0, fps: 30, shines: (r, g, b) => r > 165 && g > 140 && b < g * 0.7 },
  bones: { tracks: [null, [0, 0.13, 0]], hull: ['tracks', [0, 0.22, -0.1]], gun: ['hull', [0, ...GUN.at]] },
  region(x, y, z) {
    if (onGun([x, y, z], GUN)) return { gun: 1 };
    return y < 0.12 || (x > 0.26 && y < 0.35) || (x > 0.205 && y < 0.3) || (z > 0.42 && y < 0.3) ? { tracks: 1 } : { hull: 1 };
  },
  clips: crawlerClips(GUN.tilt, 0.05, 0.15),
};
