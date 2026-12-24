// The nearest hostile things around a soldier: pure helpers for combat.js closestHostile. Numbers: combat-data.js FIGHT.

import { FIGHT } from './combat-data.js';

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
 * The nearest candidate of the first kind in `priority` for which ok(candidate) holds (range and line of
 * sight, decided by the caller), testing at most `maxChecks` per kind. `skip` (an id) is passed over if anything else
 * qualifies; null when nothing does.
 */
export function pickClosest(cands, ok, { priority = FIGHT.priority, maxChecks = FIGHT.maxChecks, skip = null } = {}) {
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
