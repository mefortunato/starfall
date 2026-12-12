// Building on Control Field pads (DESIGN §8.3, P3.3): the placement rule canPlace (rules.js) asks through ctx.pads, shared by the match
// and the commander's ghost so a green ghost is a placement the server accepts. Pure: no match state, only what the caller hands in.
//
//   const pads = padRules({ fields: () => [{ n, x, z, radius, owner, pads: [{ x, z, r }] }], structures: () => iterable of { type, x, z, team } });
//   pads.rule(team, type, x, z) → null (no field here: normal rules) | { ok: false, reason } | { ok: true, x, z } (snapped onto a pad)
//   pads.on(s) → { field, pad } | null: is structure s standing on a pad?
//   pads.padAt(x, z, snap) → { field, pad, i } | null: the nearest pad within snap m
//
// Numbers: fields-data.js OUTPOSTS.

import { OUTPOSTS as O } from './fields-data.js';

const SAME = 0.15; // m: a structure this close to a pad's centre stands on it

export function padRules({ fields, structures }) {
  function padAt(x, z, snap = O.snap, fs = fields()) {
    let best = null, bd = snap;
    for (const f of fs) {
      for (let i = 0; i < f.pads.length; i++) {
        const p = f.pads[i], d = Math.hypot(p.x - x, p.z - z);
        if (d <= bd) { bd = d; best = { field: f, pad: p, i }; }
      }
    }
    return best;
  }

  function on(s, fs = fields()) {
    for (const f of fs) {
      if (Math.hypot(f.x - s.x, f.z - s.z) > f.radius) continue;
      for (const p of f.pads) if (Math.abs(p.x - s.x) < SAME && Math.abs(p.z - s.z) < SAME) return { field: f, pad: p };
    }
    return null;
  }

  function rule(team, type, x, z) {
    const fs = fields();
    const hit = padAt(x, z, O.snap, fs);
    if (!hit) {
      for (const f of fs) if (Math.hypot(f.x - x, f.z - z) <= f.radius + O.keepOut) return { ok: false, reason: O.text.keepOut };
      return null;
    }
    const { field, pad } = hit;
    if (!O.types.includes(type)) return { ok: false, reason: O.text.type };
    if (field.owner !== team) return { ok: false, reason: O.text.notHeld };
    let sameType = 0;
    for (const s of structures()) {
      const at = on(s, fs);
      if (!at || at.field.n !== field.n) continue;
      if (at.pad === pad) return { ok: false, reason: O.text.taken };
      if (s.type === type) sameType++;
    }
    const cap = O.maxPerField[type];
    if (cap !== undefined && sameType >= cap) return { ok: false, reason: O.text.limit(cap) };
    return { ok: true, x: pad.x, z: pad.z };
  }

  return { rule, on, padAt };
}
