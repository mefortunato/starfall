// The Junk Brute (V.21), the Unbound escort: the Warden's build in scrap, with a jagged plate for a shield. It moves like the Warden.
import { chain } from './lib.mjs';
import { escortClips } from './escort-clips.mjs';
const Z = 0;
const LEG = [[0.15, 0.44, Z], [0.17, 0.26, Z], [0.22, 0.08, Z]];
const ARM = { L: [[0.235, 0.8, Z], [0.32, 0.585, Z], [0.37, 0.42, Z], [0.39, 0.3, Z]], R: [[0.235, 0.8, Z], [0.335, 0.59, Z], [0.4, 0.475, Z], [0.49, 0.32, Z]] };

export default {
  node: 'Junk_Brute', kind: 'junkBrute', raw: 'art/junk-brute/junk-brute-raw.glb',
  build: { triangles: 6000, texture: 1024, quality: 86, fill: 0.16, smooth: 0, fps: 30, shines: (r, g, b) => r > 185 && g > 140 && b < 140 },
  bones: {
    body: [null, [0, 0.44, Z]], chest: ['body', [0, 0.49, Z]], head: ['chest', [0, 0.83, Z]],
    arm: ['chest', ARM.L[0]], fore: ['arm', ARM.L[1]], hand: ['fore', ARM.L[2]], hip: ['body', LEG[0]], knee: ['hip', LEG[1]], foot: ['knee', LEG[2]],
  },
  sided: ['arm', 'fore', 'hand', 'hip', 'knee', 'foot'],
  legs: [{ hip: 'hip', knee: 'knee', foot: 'foot', fwd: 0.5 }],
  region(x, y, z, ss, S) {
    const w = {};
    const shield = S === 'L' ? ss(0.41, 0.43, x) * ss(0.17, 0.19, y) * (1 - ss(0.7, 0.72, y)) : 0;
    const arm = (1 - shield) * ss(-0.015, 0.015, x - (0.225 + 0.12 * Math.max(0, 0.7 - y))) * ss(0.24, 0.28, y);
    const a = chain([x, y, z], ARM[S], ss, 0.02);
    w.arm = arm * a[0]; w.fore = arm * a[1] + shield; w.hand = arm * a[2];
    const free = 1 - shield - arm, head = free * ss(0.82, 0.84, y) * (1 - ss(0.09, 0.11, x)), left = free - head;
    const leg = left * (1 - ss(0.44, 0.48, y)) * ss(0.06, 0.09, x), foot = 1 - ss(0.08, 0.105, y), hip = ss(0.24, 0.28, y);
    w.hip = leg * hip; w.foot = leg * (1 - hip) * foot; w.knee = leg * (1 - hip) * (1 - foot);
    const c = ss(0.475, 0.5, y); w.head = head; w.chest = (left - leg) * c; w.body = (left - leg) * (1 - c);
    return w;
  },
  clips: escortClips,
};
