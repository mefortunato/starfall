// Soldiers at work: tells every client which soldiers are mining a seam or building a structure right now, and where, so that their bodies can show it
// (client/src/systems/work.js). It only watches the casts of the action system; the rules of mining and building are in gathering.js and construction.js.
// Bots cast the same actions, so they are seen working too.
//
// No messages. snap.sys.work = [[soldier id, kind (work-data.js WORK), x, z], ...], absent while nobody works; x, z = the middle of the seam or the
// structure. An enemy is only listed while the receiver's team sees them. In the snapshot, and not as events, because a soldier can come into sight in the
// middle of the work.

import { WORK, WORK_OF } from '../work-data.js';

const r1 = (v) => Math.round(v * 10) / 10;

export default function work(match) {
  let at = -1, rows = [];   // the rows of this moment, shared by all receivers: [soldier, row]

  function collect() {
    if (at === match.time) return rows;
    at = match.time;
    rows = [];
    for (const p of match.players.values()) {
      if (!p.alive || p.role !== 'soldier') continue;
      const kind = WORK_OF[match.actions?.casting(p)?.id];
      const place = kind === WORK.mine ? match.gathering?.seamFor(p) : kind === WORK.build ? match.construction?.workFor(p)?.s : null;
      if (place) rows.push([p, [p.id, kind, r1(place.x), r1(place.z)]]);
    }
    return rows;
  }

  return {
    id: 'work',
    observe: true,
    snapshot(q) {
      const out = collect().filter(([p]) => q.team === null || !match.vision || match.vision.canSee(q.team, p)).map(([, row]) => row);
      return out.length ? out : undefined;
    },
  };
}
