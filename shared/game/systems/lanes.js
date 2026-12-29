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
  // Lane layouts with posterns (the Braid): how often soldiers reach each team's rear gates, counted once per visit.
  const posterns = net.gates.filter((g) => g.kind === 'postern'), atPostern = new Set();
  const stats = { refused: 0, postern: [0, 0] };   // postern[t]: visits by team t's soldiers to the enemy's rear gates
  match.lanes = {
    shape, stats, hub: net.hub,
    gates: (team) => net.gates.filter((g) => g.team === team),
  };
  return {
    id: 'lanes',
    tick() {
      if (!posterns.length) return;
      for (const p of match.players.values()) {
        const near = p.alive && p.role === 'soldier' && posterns.some((g) => g.team !== p.team && Math.hypot(p.pos.x - g.x, p.pos.z - g.z) < LANES.defence.posternNear);
        if (near && !atPostern.has(p.id)) { atPostern.add(p.id); stats.postern[p.team]++; } else if (!near) atPostern.delete(p.id);
      }
    },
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
