// Abandoned outposts (match half): turns map.outposts (shared/game/outposts.js) into real solids.
// Walls, buildings, tower, ramp, barricades, fences and crates join match.colliders, so they block movement, projectiles and line
// of sight like structure solids, and the blocking ones are marked on the nav grid so bots and the AI commander's parties route
// through the gaps. A building's walls steer the nav grid only when they keep the compound's open ground connected (see
// OUTPOSTS.nav): the doorways are 1.3 m, far below the 5 m cell, so people walk in but bots route round. No wire traffic: the
// client builds the same pieces from the map seed.
//
// Exposes match.outposts = { list, stats, near(x, z, extra) } for the AI and the sim report.

import { OUTPOSTS } from '../outposts-data.js';
import { outpostColliders, outpostGround, outpostNear } from '../outposts.js';

/** Does (x, z) lie within `margin` of a solid box? */
const inSolid = (solids, x, z, margin) => solids.some((c) => {
  const dx = x - c.x, dz = z - c.z;
  return Math.abs(dx * c.c - dz * c.s) < c.hx + margin && Math.abs(dx * c.s + dz * c.c) < c.hz + margin;
});

/** The nav cells of an outpost's open ground (clear of `solids`) that a bot can reach from outside the compound. */
function groundReach(nav, o, solids, start) {
  const N = OUTPOSTS.nav, R = N.checkRadius;
  return nav.reach(start, (i, j, x, z) => Math.hypot(x - o.x, z - o.z) <= R + N.startOut + 3 && !inSolid(solids, x, z, N.margin));
}

export default function outposts(match) {
  const list = match.map.outposts || [];
  const N = OUTPOSTS.nav;
  const stats = { steering: 0, passive: 0 };   // buildings whose walls steer the nav grid / stay solid without steering it
  for (const o of list) {
    const ground = outpostGround(match.terrain, o);
    const solids = outpostColliders(o, ground).map((src) => match.colliders.add(src));
    const fixed = solids.filter((c) => c.nav && c.piece !== 'bwall');
    match.nav.setBlockers(fixed, N.margin);
    const buildings = new Map();
    for (const c of solids) if (c.nav && c.piece === 'bwall') buildings.set(c.b, [...(buildings.get(c.b) || []), c]);
    if (!buildings.size) continue;
    // The flood starts on open ground just beyond the compound, on the side facing away from the map centre.
    let start = -1;
    for (let k = 0; k < 16 && start < 0; k++) {
      const a = Math.atan2(o.z, o.x) + k * 0.4 * (k % 2 ? 1 : -1), r = N.checkRadius + N.startOut;
      const idx = match.nav.cellOf(o.x + Math.cos(a) * r, o.z + Math.sin(a) * r);
      if (idx < 0) continue;
      const [cx, cz] = match.nav.center(idx % match.nav.n, Math.floor(idx / match.nav.n));
      if (!inSolid(fixed, cx, cz, N.margin)) start = idx;
    }
    if (start < 0) { match.nav.setBlockers([...buildings.values()].flat(), N.margin); stats.steering += buildings.size; continue; }
    let active = fixed;
    let reach = groundReach(match.nav, o, active, start);
    for (const walls of buildings.values()) {
      const snap = match.nav.snapshot();
      match.nav.setBlockers(walls, N.margin);
      const next = [...active, ...walls], after = groundReach(match.nav, o, next, start);
      // Every open cell that was reachable must still be (cells the building now covers do not count).
      const [bad] = [...reach].filter((k) => {
        const [x, z] = match.nav.center(k % match.nav.n, Math.floor(k / match.nav.n));
        return !after.has(k) && !inSolid(next, x, z, N.margin);
      });
      if (bad !== undefined) { match.nav.restore(snap); stats.passive++; continue; }   // it would seal ground: the walls stay solid but do not steer bots
      stats.steering++;
      active = next;
      reach = after;
    }
  }
  match.outposts = { list, stats, near: (x, z, extra = 0) => outpostNear(list, x, z, extra) };
  return { id: 'outposts' };
}
