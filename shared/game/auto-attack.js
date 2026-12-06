// Auto-attack modes (DESIGN §17.3): pure helpers. combat.js keeps the per-player flags { persist, auto } next to the
// target and attack state and calls these; numbers are in auto-attack-data.js.
//
//   persist  auto-attack stays on when the target changes or dies (it idles until something is targeted)
//   auto     with no valid target (or on a Tab with the option set) the nearest hostile in range and sight is chosen

import { AUTO_ATTACK } from './auto-attack-data.js';

/** The hostile things around soldier p as [{ id, kind, d }] (flat distance), within maxD metres. */
export function hostileCandidates(match, p, maxD) {
  const out = [];
  const add = (id, kind, x, z) => {
    const d = Math.hypot(x - p.pos.x, z - p.pos.z);
    if (d <= maxD) out.push({ id, kind, d });
  };
  for (const q of match.players.values()) {
    if (q === p || !q.alive || q.role !== 'soldier' || q.team === p.team) continue;
    add(`p${q.id}`, 'player', q.pos.x, q.pos.z);
  }
  for (const e of match.entities.values()) {
    if (!e.alive || e.targetable === false || e.team === p.team) continue;
    add(e.id, e.kind === 'alien' ? 'alien' : 'entity', e.pos.x, e.pos.z);
  }
  for (const s of match.structures.values()) {
    if (s.hp <= 0 || s.team === p.team) continue;
    add(`s${s.id}`, 'structure', s.x, s.z);
  }
  return out;
}

/**
 * The id to auto-target: nearest candidate of the first kind in `priority` for which ok(candidate) holds (range and line of
 * sight, decided by the caller), testing at most `maxChecks` per kind. `skip` (an id) is passed over if anything else
 * qualifies, so repeated Tabs walk outwards; null when nothing does.
 */
export function pickClosest(cands, ok, { priority = AUTO_ATTACK.priority, maxChecks = AUTO_ATTACK.maxChecks, skip = null } = {}) {
  let fallback = null;
  for (const kind of priority) {
    const list = cands.filter((c) => c.kind === kind).sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1));
    let checks = 0;
    for (const c of list) {
      if (checks++ >= maxChecks) break;
      if (!ok(c)) continue;
      if (c.id !== skip) return c.id;
      fallback = fallback ?? c.id;
    }
  }
  return fallback;
}
