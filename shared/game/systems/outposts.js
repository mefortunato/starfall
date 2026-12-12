// Abandoned outposts (match half): turns map.outposts (shared/game/outposts.js) into real solids.
// Walls, tower, ramp, barricades and crates join match.colliders, so they block movement, projectiles and line of
// sight like structure solids, and the blocking ones are marked on the nav grid so bots and the AI commander's
// parties route through the gaps. No wire traffic: the client builds the same pieces from the map seed.
//
// Exposes match.outposts = { list, near(x, z, extra) } for the AI and the sim report.

import { OUTPOSTS } from '../outposts-data.js';
import { outpostColliders, outpostGround, outpostNear } from '../outposts.js';

export default function outposts(match) {
  const list = match.map.outposts || [];
  const solids = [];
  for (const o of list) {
    const ground = outpostGround(match.terrain, o);
    for (const src of outpostColliders(o, ground)) solids.push(match.colliders.add(src));
  }
  match.nav.setBlockers(solids.filter((c) => c.nav), OUTPOSTS.nav.margin);
  match.outposts = { list, near: (x, z, extra = 0) => outpostNear(list, x, z, extra) };
  return { id: 'outposts' };
}
