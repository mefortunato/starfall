// The Siege Crawler (V.21), the Aurex siege machine.
import { crawlerClips, onGun } from './crawler-lib.mjs';
const GUN = { at: [0.64, -0.2], tilt: 0.36, r: 0.13, wide: 0.125, back: 0.27, front: 1.2 };

export default {
  node: 'Siege_Crawler', kind: 'siegeCrawler', raw: 'art/siege-crawler/siege-crawler-raw.glb', turn: true,
  build: { triangles: 6000, texture: 1024, quality: 86, fill: 0.16, smooth: 0, fps: 30, shines: (r, g, b) => b > 170 && g > 150 && r < g * 0.65 },
  bones: { tracks: [null, [0, 0.15, 0]], hull: ['tracks', [0, 0.25, -0.05]], gun: ['hull', [0, ...GUN.at]] },
  region(x, y, z) {
    if (onGun([x, y, z], GUN)) return { gun: 1 };
    return y < 0.12 || x > 0.265 || (y < 0.26 && x > 0.205) ? { tracks: 1 } : { hull: 1 };
  },
  clips: crawlerClips(GUN.tilt, 0.1),
};
