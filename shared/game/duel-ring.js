// The Duel Yard's wall (DESIGN §17.19 M.1), apart from its rules so that the page need not load them to draw it.

import { YARD } from './duel-data.js';

/** The ring's wall as box colliders (both sides build the same ones). ground(x, z) → height. */
export function ringWalls({ x, z, r }, ground) {
  const W = YARD.wall, out = [], half = Math.PI / W.count;
  for (let i = 0; i < W.count; i++) {
    const a = i * 2 * half, wx = x + Math.sin(a) * (r + W.thick), wz = z + Math.cos(a) * (r + W.thick), y = ground(wx, wz);
    out.push({ kind: 'box', x: wx, z: wz, yaw: a, hx: Math.tan(half) * (r + 2 * W.thick), hz: W.thick, y0: y - 2, top: y + W.height, owner: 'duel-ring' });
  }
  return out;
}
