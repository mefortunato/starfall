// The Warden (V.21), the Aurex escort: a stocky armoured walker with a cannon for a right hand and a plate shield on its left forearm.
// Joints are read off the art; the arms hang differently, so each has its own chain.
import { chain } from './lib.mjs';
import { escortClips } from './escort-clips.mjs';
const Z = 0;
const LEG = [[0.15, 0.46, Z], [0.2, 0.3, Z], [0.23, 0.09, Z]];
const ARM = { L: [[0.23, 0.85, Z], [0.3, 0.62, Z], [0.34, 0.45, Z], [0.36, 0.34, Z]], R: [[0.23, 0.85, Z], [0.33, 0.62, Z], [0.42, 0.44, Z], [0.5, 0.27, Z]] };

export default {
  node: 'Warden_Aurex', kind: 'wardenAurex', raw: 'art/warden/warden-raw.glb',
  build: { triangles: 6000, texture: 1024, quality: 86, fill: 0.16, smooth: 0, fps: 30, shines: (r, g, b) => b > 170 && g > 150 && r < g * 0.65 },
  bones: {
    body: [null, [0, 0.46, Z]], chest: ['body', [0, 0.59, Z]], head: ['chest', [0, 0.87, Z]],
    arm: ['chest', ARM.L[0]], fore: ['arm', ARM.L[1]], hand: ['fore', ARM.L[2]], hip: ['body', LEG[0]], knee: ['hip', LEG[1]], foot: ['knee', LEG[2]],
  },
  sided: ['arm', 'fore', 'hand', 'hip', 'knee', 'foot'],
  legs: [{ hip: 'hip', knee: 'knee', foot: 'foot', fwd: 0.5 }],
  region(x, y, z, ss, S) {
    const w = {}, line = ARM[S];
    const shield = S === 'L' ? ss(0.33, 0.36, x + 0.12 * (y - 0.6)) * ss(0.24, 0.26, y) * (1 - ss(0.8, 0.82, y)) * (1 - ss(0.6, 0.66, y) * (1 - ss(0.4, 0.42, x))) : 0;
    const arm = (1 - shield) * ss(-0.015, 0.015, x - (0.215 + 0.12 * Math.max(0, 0.75 - y))) * ss(0.22, 0.26, y);
    const a = chain([x, y, z], line, ss, 0.02);
    w.arm = arm * a[0]; w.fore = arm * a[1] + shield; w.hand = arm * a[2];
    const free = 1 - shield - arm, head = free * ss(0.865, 0.885, y) * (1 - ss(0.1, 0.12, x)), left = free - head;
    const leg = left * (1 - ss(0.46, 0.5, y)) * ss(0.055, 0.085, x), foot = 1 - ss(0.085, 0.11, y), hip = ss(0.28, 0.32, y);
    w.hip = leg * hip; w.foot = leg * (1 - hip) * foot; w.knee = leg * (1 - hip) * (1 - foot);
    const c = ss(0.57, 0.61, y); w.head = head; w.chest = (left - leg) * c; w.body = (left - leg) * (1 - c);
    return w;
  },
  clips: escortClips,
};
