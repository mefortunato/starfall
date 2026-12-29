// The Junk Brute (V.21), the Unbound escort: the Warden's build in scrap, with a jagged plate for a shield. It moves like the Warden.
import { chain } from './lib.mjs';
import { escortClips } from './escort-clips.mjs';
const Z = 0.03;
const LEG = [[0.15, 0.42, Z], [0.2, 0.27, Z], [0.22, 0.09, 0.01]];
const ARM = { L: [[0.32, 0.84, Z], [0.35, 0.6, Z], [0.37, 0.4, 0.02], [0.38, 0.3, 0]], R: [[0.32, 0.84, Z], [0.33, 0.6, Z], [0.45, 0.42, 0], [0.55, 0.24, -0.02]] };
const smooth = (a, b, v) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };

export default {
  node: 'Junk_Brute', kind: 'junkBrute', raw: 'art/junk-brute/junk-brute-raw.glb', turn: true,
  // The mesh holds the cannon far out behind: let it hang from the elbow instead, about as the Warden's does.
  adjust(x, y, z) {
    const edge = y > 0.42 ? 0.28 : y > 0.36 ? 0.35 : y > 0.26 ? 0.4 : 9;   // the leg is on this side of it
    const turn = x < -edge ? 0.6 * (1 - smooth(0.53, 0.62, y)) : 0, [, ey, ez] = ARM.R[1], dy = y - ey, dz = z - ez;
    return turn ? [x, ey + dy * Math.cos(turn) + dz * Math.sin(turn), ez + dz * Math.cos(turn) - dy * Math.sin(turn)] : [x, y, z];
  },
  build: { triangles: 6000, texture: 1024, quality: 86, fill: 0.16, smooth: 0, fps: 30, shines: (r, g, b) => r > 185 && g > 140 && b < 140 },
  bones: {
    body: [null, [0, 0.43, Z]], chest: ['body', [0, 0.49, Z]], head: ['chest', [0, 0.87, 0]],
    arm: ['chest', ARM.L[0]], fore: ['arm', ARM.L[1]], hand: ['fore', ARM.L[2]], hip: ['body', LEG[0]], knee: ['hip', LEG[1]], foot: ['knee', LEG[2]],
  },
  sided: ['arm', 'fore', 'hand', 'hip', 'knee', 'foot'],
  legs: [{ hip: 'hip', knee: 'knee', foot: 'foot', fwd: 0.5 }],
  region(x, y, z, ss, S) {
    const w = {};
    const shield = S === 'L' && x > 0.405 && y < 0.745 ? 1 : 0;   // rides on the forearm
    const inner = y > 0.6 ? 0.265 : y > 0.4 ? 0.25 : S === 'L' ? 0.285 : 0.345;
    const arm = (1 - shield) * ss(-0.01, 0.01, x - inner) * ss(0.16, 0.19, y);
    const a = chain([x, y, z], ARM[S], ss, 0.02);
    w.arm = arm * a[0]; w.fore = arm * a[1] + shield; w.hand = arm * a[2];
    const free = 1 - shield - arm, head = free * ss(0.865, 0.88, y) * (1 - ss(0.12, 0.135, x)), left = free - head;
    const leg = left * (1 - ss(0.42, 0.45, y)) * ss(0.065, 0.095, x), foot = 1 - ss(0.08, 0.105, y), hip = ss(0.255, 0.29, y);
    w.hip = leg * hip; w.foot = leg * (1 - hip) * foot; w.knee = leg * (1 - hip) * (1 - foot);
    const c = ss(0.48, 0.5, y); w.head = head; w.chest = (left - leg) * c; w.body = (left - leg) * (1 - c);
    return w;
  },
  clips: escortClips,
};
