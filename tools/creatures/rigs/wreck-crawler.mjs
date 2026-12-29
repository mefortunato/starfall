// The Wreck Crawler (V.21), the Unbound siege machine: a dozer blade in front, a boiler behind. The blade rides with the tracks.
import { crawlerClips, onGun } from './crawler-lib.mjs';
const GUN = { at: [0.55, -0.095], tilt: 0.47, r: 0.12, wide: 0.1, back: 0.3, front: 1.2 };

export default {
  node: 'Wreck_Crawler', kind: 'wreckCrawler', raw: 'art/wreck-crawler/wreck-crawler-raw.glb',
  build: { triangles: 6500, texture: 1024, quality: 86, fill: 0.16, smooth: 0, fps: 30, shines: (r, g, b) => r > 225 && g > 150 && b < 150 },
  bones: { tracks: [null, [0, 0.13, 0]], hull: ['tracks', [0, 0.22, -0.1]], gun: ['hull', [0, ...GUN.at]] },
  region(x, y, z) {
    if (onGun([x, y, z], GUN)) return { gun: 1 };
    return x > 0.235 || (z > 0.42 && y < 0.3) ? { tracks: 1 } : { hull: 1 };
  },
  clips: crawlerClips(GUN.tilt),
};
