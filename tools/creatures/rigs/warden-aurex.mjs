// The Warden (V.21), the Aurex escort: a stocky armoured walker with a cannon for a right hand and a plate shield on its left forearm.
import { chain } from './lib.mjs';
import { escortClips } from './escort-clips.mjs';
const Z = -0.02;
const LEG = [[0.15, 0.45, Z], [0.2, 0.28, Z], [0.23, 0.1, -0.04]];
const ARM = { L: [[0.29, 0.84, Z], [0.3, 0.63, Z], [0.31, 0.385, -0.04], [0.3, 0.27, -0.04]], R: [[0.29, 0.84, Z], [0.31, 0.63, Z], [0.44, 0.42, -0.07], [0.53, 0.27, -0.14]] };

export default {
  node: 'Warden_Aurex', kind: 'wardenAurex', raw: 'art/warden/warden-raw.glb',
  build: { triangles: 6000, texture: 1024, quality: 86, fill: 0.16, smooth: 0, fps: 30, shines: (r, g, b) => b > 170 && g > 150 && r < g * 0.65 },
  bones: {
    body: [null, [0, 0.46, Z]], chest: ['body', [0, 0.58, Z]], head: ['chest', [0, 0.9, Z]],
    arm: ['chest', ARM.L[0]], fore: ['arm', ARM.L[1]], hand: ['fore', ARM.L[2]], hip: ['body', LEG[0]], knee: ['hip', LEG[1]], foot: ['knee', LEG[2]],
  },
  sided: ['arm', 'fore', 'hand', 'hip', 'knee', 'foot'],
  legs: [{ hip: 'hip', knee: 'knee', foot: 'foot', fwd: 0.5 }],
  region(x, y, z, ss, S) {
    const w = {}, line = ARM[S];
    const shield = S === 'L' && y > 0.2 && y < 0.83 && (x > 0.405 || (x > 0.345 && (y < 0.72 || z > 0.09 || z < -0.13))) ? 1 : 0;   // rides on the forearm
    const inner = y > 0.6 ? 0.25 : y > 0.36 ? 0.24 : 0.24 + 0.7 * (0.36 - y);
    const arm = (1 - shield) * ss(-0.01, 0.01, x - inner) * ss(0.21, 0.24, y);
    const a = chain([x, y, z], line, ss, 0.02);
    w.arm = arm * a[0]; w.fore = arm * a[1] + shield; w.hand = arm * a[2];
    const free = 1 - shield - arm, head = free * ss(0.9, 0.915, y) * (1 - ss(0.13, 0.15, x)), left = free - head;
    const leg = left * (1 - ss(0.45, 0.48, y)) * ss(0.07, 0.1, x), foot = 1 - ss(0.085, 0.11, y), hip = ss(0.265, 0.3, y);
    w.hip = leg * hip; w.foot = leg * (1 - hip) * foot; w.knee = leg * (1 - hip) * (1 - foot);
    const c = ss(0.565, 0.595, y); w.head = head; w.chest = (left - leg) * c; w.body = (left - leg) * (1 - c);
    return w;
  },
  clips: escortClips,
};
