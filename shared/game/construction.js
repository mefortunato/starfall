// Pure rules of construction sites (N.6c): how fast builders work and where they stand. Numbers: construction-data.js.

import { STRUCTURES } from './data.js';
import { CONSTRUCTION as C } from './construction-data.js';

/**
 * The combined rate of builders with these individual rates: the best `full` count fully, each further one `extra`, at most `max`
 * count at all. [1] -> 1, [1,1,1] -> 3, [1,1,1,1] -> 3.55, [] -> 0.
 */
export function builderRate(rates) {
  const d = C.diminish, sorted = [...rates].filter((r) => r > 0).sort((a, b) => b - a).slice(0, d.max);
  let sum = 0;
  sorted.forEach((r, i) => { sum += i < d.full ? r : r * d.extra; });
  return sum;
}

/** Metres from point (x, z) to the edge of structure s. */
export function edgeDist(s, x, z) {
  return Math.hypot(s.x - x, s.z - z) - STRUCTURES[s.type].radius;
}

/** Is (x, z) close enough to work on structure s? `slack` widens the range a little (bodies drift). */
export function inReach(s, x, z, slack = 0) {
  return edgeDist(s, x, z) <= C.range + slack;
}

/** The point a builder walks to: C.standAt m beyond the edge on the side it comes from. */
export function standPoint(s, fromX, fromZ, standAt = C.standAt) {
  const dx = fromX - s.x, dz = fromZ - s.z, l = Math.hypot(dx, dz) || 1;
  const r = STRUCTURES[s.type].radius + standAt;
  return { x: s.x + dx / l * r, z: s.z + dz / l * r };
}
