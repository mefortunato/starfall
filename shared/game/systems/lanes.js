// The lanes match system (docs/DESIGN.md §8.7): the rules of a lane map that are not in the terrain itself.
//
// The lane network (map.lanes, shared/game/lanes.js) is drawn from the seed on both sides, and the terrain, physics (cliffStop)
// and nav already keep everyone to it. This system adds the server's check on people's movement reports: a report that climbs
// past the cliff foot is refused (the client gets `correct`), so a modified client cannot walk over the highland.
// API: match.lanes = { shape, gates(team) -> the team's gates [{ team, lane, x, z, dx, dz, w }], hub, stats } | absent on an open map.
// Nothing on the wire: the client draws the same lanes from the seed and the match's mapOpts.

import { LANES } from '../lanes-data.js';

export default function lanes(match) {
  const net = match.map.lanes;
  if (!net) return { id: 'lanes' };
  const shape = match.terrain.lanes;
  const stats = { refused: 0 };
  match.lanes = {
    shape, stats, hub: net.hub,
    gates: (team) => net.gates.filter((g) => g.team === team),
  };
  return {
    id: 'lanes',
    /** People: a report that ends up the cliffs (and deeper than where they were) is refused. */
    moveCheck(ok, p, msg) {
      if (!ok || p.bot || !Array.isArray(msg.p)) return ok;
      const [x, , z] = msg.p;
      const e1 = shape.edge(x, z);
      if (e1 <= LANES.block + LANES.serverSlack) return ok;
      if (e1 <= shape.edge(p.pos.x, p.pos.z)) return ok;
      stats.refused++;
      return false;
    },
  };
}
