// Soldiers set up Ore Depots (DESIGN §17.7). Near an ore seam that no drop-off covers, a living soldier gets the action
// `item.depot`: they pay their own credits and a construction site appears beside the seam (systems/construction.js: soldiers or
// workers build it, and it is a drop-off once finished). It counts toward the team's depot limit, so the commander can always
// demolish one: that pays the team no flux and gives the buyer part of the credits back. Numbers: ../economy-data.js SOLDIER_DEPOT.
//
// Messages: none of its own (the C.2 `action` and `cast`; the site and structure messages; `note` to the team's commander).
// API (match.soldierDepot): why(p) -> null | reason, place(p) -> null | reason, stats.

import { STRUCTURES } from '../data.js';
import { ECONOMY_TEXT as T, SOLDIER_DEPOT as D, DEPOT_ID, ACTION_LIST } from '../economy-data.js';
import { canPlace } from '../rules.js';
import { knows } from '../ai-vision.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default function soldierDepot(match) {
  const stats = { placed: 0, bots: 0, refunded: 0 };
  const def = STRUCTURES.depot;

  /** The seam p stands near enough to set up a depot at, or null. */
  function seamOf(p) {
    let best = null, bd = D.reach;
    for (const s of match.map.seams ?? []) {
      const d = flat(s, p.pos);
      if (d <= bd && knows(match, p.team, 'seam', s.id)) { bd = d; best = s; }
    }
    return best;
  }

  /** Everything but the spot and the credits: null, or why p gets no depot here. */
  function blocked(p, seam) {
    if (match.over || !p.alive || p.role !== 'soldier' || !p.pos || !seam) return T.depot.far;
    let depots = 0, own = 0;
    for (const s of match.structures.values()) {
      if (s.team !== p.team) continue;
      const depot = !!STRUCTURES[s.type].depot;
      if ((depot || s.type === 'stronghold') && flat(s, seam) < D.cover) return T.depot.covered;
      if (depot) { depots++; if (s.boughtBy === p.id) own++; }
    }
    if (depots >= (def.max ?? Infinity)) return T.depot.max;
    if (own >= D.perSoldier) return T.depot.own;
    return null;
  }

  const why = (p) => blocked(p, p?.pos ? seamOf(p) : null) ?? (p.credits < D.cost ? T.depot.poor : null);

  /** A spot beside the seam: nearest rings first, the soldier's side first, never on top of anyone. */
  function spot(p, seam) {
    const ctx = { ...match.placementContext(p.team), flux: 1e9 };
    const from = Math.atan2(p.pos.x - seam.x, p.pos.z - seam.z), step = Math.PI * 2 / D.angles;
    const crowd = [...match.players.values()].filter((q) => q.alive && q.role === 'soldier' && q.pos);
    for (const r of D.rings) {
      for (let i = 0; i < D.angles; i++) {
        const a = from + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * step;
        const res = canPlace(ctx, p.team, 'depot', seam.x + Math.sin(a) * r, seam.z + Math.cos(a) * r, a);
        if (res.ok && !crowd.some((q) => flat(q.pos, res) < def.radius + D.clear)) return res;
      }
    }
    return null;
  }

  function place(p) {
    const bad = why(p);
    if (bad) return bad;
    const at = spot(p, seamOf(p));
    if (!at) return T.depot.room;
    p.credits -= D.cost;
    const s = match.addStructure(p.team, 'depot', at.x, at.z, at.rot, 0);
    s.boughtBy = p.id;
    match.teams[p.team].built++;
    match.hook('onPlaced', s, 0); // a site like any other; nothing was paid from the team's flux
    stats.placed++;
    if (p.bot) stats.bots++;
    const cid = match.teams[p.team].commander;
    if (cid !== null && cid !== undefined) match.players.get(cid)?.client?.send({ t: 'note', m: T.depotPlaced(p.name) });
    p.client?.send({ t: 'note', m: T.depotStarted });
    return null;
  }

  if (match.actions?.register) {
    match.actions.register(ACTION_LIST.find((a) => a.id === DEPOT_ID), (p) => place(p) ?? undefined);
    // Listed whenever this seam could take one (also while short of credits, so the price can be read).
    match.actions.provide((p) => (p.pos && blocked(p, seamOf(p)) === null ? [DEPOT_ID] : null));
  }

  match.soldierDepot = { why, place, stats, price: D.cost };

  return {
    id: 'soldierDepot',

    demolishRefund(refund, s) { return s.boughtBy !== undefined ? 0 : refund; },

    // Removed by its own side (the commander's demolish or a cancelled site: no killer, still standing): the buyer gets some back.
    onStructureDestroyed(s, by) {
      if (s.boughtBy === undefined || by || s.hp <= 0) return;
      const p = match.players.get(s.boughtBy);
      if (!p) return;
      const back = Math.round(D.cost * D.refund);
      p.credits += back;
      stats.refunded += back;
    },

    onLeave(p) { for (const s of match.structures.values()) if (s.boughtBy === p.id) s.boughtBy = null; },
  };
}
