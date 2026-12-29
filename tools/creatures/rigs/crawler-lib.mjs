// What the two siege machines (siege-crawler.mjs, wreck-crawler.mjs) share: tracks that carry a hull on springs, and a long gun that tilts
// at its trunnion and slides back when it fires. Rigid parts, no blending.
import { wave } from './lib.mjs';

/** Is the point on the gun? axis: { at: [y, z] of the trunnion, tilt (radians up), r (half thickness), wide (half width), back, front } */
export function onGun([x, y, z], { at, tilt, r, wide, back, front }) {
  const dy = y - at[0], dz = z - at[1], c = Math.cos(tilt), s = Math.sin(tilt), along = dz * c + dy * s, off = dy * c - dz * s;
  return x < wide && Math.abs(off) < r && along > -back && along < front;
}

/** drop: how far the muzzle falls when it dies. kick: how far the gun slides back (it must not reach what is behind it). tilt: how far (radians) the art holds the gun up; `slide` moves the gun along itself. */
export const crawlerClips = (tilt, kick, drop = tilt) => () => {
  const slide = (d) => [0, -Math.sin(tilt) * d, -Math.cos(tilt) * d];
  return {
    Idle: { dur: 4, pose: (t) => ({ hull: [0.004 * wave(t, 0, 2), 0, 0], gun: [0.04 * wave(t), 0, 0] }) },
    // Rough ground under slow tracks: the hull rocks, the long gun lags behind it.
    Walk: { dur: 1.6, pose: (t) => ({ at: [0, 0.004 * wave(t, 0, 4), 0], hull: [0.018 * wave(t, 0, 2), 0, 0.012 * wave(t, 0.2)], gun: [0.03 * wave(t, 0.1, 2), 0, 0], move_hull: [0, 0.006 * wave(t, 0.1, 3), 0] }) },
    Shoot: { dur: 1, keys: [
      [0, {}],
      [0.06, { at: [0, 0, -0.03], hull: [-0.07, 0, 0], gun: [-0.05, 0, 0], move_gun: slide(kick) }],
      [0.3, { at: [0, 0, -0.02], hull: [0.025, 0, 0], gun: [0.02, 0, 0], move_gun: slide(kick * 0.75) }],
      [1, {}]] },
    Hit: { dur: 0.35, keys: [[0, {}], [0.09, { hull: [-0.04, 0, 0.04], gun: [0.05, 0, 0] }], [0.35, {}]] },
    // The springs go, the hull drops between the tracks and the gun falls on its stops.
    Death: { dur: 0.9, keys: [
      [0, {}],
      [0.15, { at: [0, 0.03, 0], hull: [-0.12, 0, 0.1], gun: [-0.1, 0, 0] }],
      [0.5, { hull: [0.1, 0.04, -0.12], move_hull: [0, -0.07, 0], gun: [drop + 0.12, 0, 0] }],
      [0.65, { hull: [0.08, 0.04, -0.1], move_hull: [0, -0.06, 0], gun: [drop, 0, 0] }],
      [0.9, { hull: [0.09, 0.04, -0.11], move_hull: [0, -0.07, 0], gun: [drop + 0.05, 0, 0] }]] },
  };
};
