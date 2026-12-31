// The Blitz capstone's window half (DESIGN §7.3): while any field window is open (or extended), the unfinished Field Relays of a
// team holding the card are finished at once, whether they were placed during the window or before it. The other half (relays build
// in half the time) is the card's fx. The AI commander puts up one relay a window: on a free pad of a field it holds, nearest the
// open one, else forward from its base. Numbers: ../perks-data.js BLITZ.

import { BLITZ as B } from '../perks-data.js';
import { COMMANDER_CAPS } from '../commander-data.js';
import { padBuildBlocked, padBuilt } from '../commander-fields.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default function blitz(match) {
  const stats = { instant: [0, 0], aiBuilt: [0, 0] };
  const built = [null, null]; // the window (its seq) the AI commander last built a relay in, per team
  let thinkAt = 0;
  match.blitz = { stats };

  const openWindows = () => (match.fields?.windows() ?? []).filter((f) => f.win.state !== 'announced');

  /** The AI commander's relay for this window; true when one was placed. */
  function aiRelay(t, open) {
    const ai = match.teams[t].ai, fo = match.fieldOutposts;
    if (!ai?.base || match.teams[t].flux < match.structureCost(t, 'beacon') + B.ai.reserve) return false;
    const put = (x, z, rot) => typeof match.build(t, 'beacon', x, z, rot) !== 'string';
    const near = (f) => Math.min(...open.map((o) => flat(f, o)));
    for (const f of match.fields.list().filter((f) => f.owner === t).sort((a, b) => near(a) - near(b))) {
      const pad = fo?.rules ? fo.free(f.n)[0] : null;
      const have = pad ? fo.onPads(t).filter((o) => o.field.n === f.n).map((o) => o.s.type) : [];
      if (!pad || have.includes('beacon') || padBuildBlocked(ai, f, have)) continue;
      if (put(pad.x, pad.z, ai.facing)) { padBuilt(ai, f); return true; }
    }
    if (ai.own('beacon').length >= COMMANDER_CAPS.beacon) return false;
    const spot = ai.place('beacon');
    return !!spot && put(spot.x, spot.z, spot.rot);
  }

  return {
    id: 'blitz',
    tick() {
      if (match.over) return;
      const open = openWindows();
      if (!open.length) return;
      const think = match.time >= thinkAt;
      if (think) thinkAt = match.time + B.ai.think;
      for (const { id: t, commander } of match.teams) {
        if (!match.perks?.has(t, B.card)) continue;
        const seq = Math.max(...open.map((f) => f.win.seq));
        if (think && commander === null && built[t] !== seq && aiRelay(t, open)) {
          built[t] = seq;
          stats.aiBuilt[t]++;
        }
        for (const s of match.structures.values()) {
          if (s.team !== t || s.type !== 'beacon' || s.progress >= 1 || s.hp <= 0) continue;
          match.completeStructure(s);
          stats.instant[t]++;
        }
      }
    },
  };
}
