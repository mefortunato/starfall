// Focus marks (N.10d, DESIGN §17.10 item 5): pure rules. Target ids, what may be marked, the team list (one mark per
// marker, one per target, a team cap that drops the oldest), the bots' target-score preference and the one auto-focus pair.
// Numbers: focus-data.js; state and messages: systems/focus-mark.js. No Math.random.

import { FOCUS } from './focus-data.js';

const KIND = { p: 'player', s: 'structure', player: 'player', structure: 'structure', entity: 'entity' };

/**
 * A target reference from a message: 'p3' (soldier), 's12' (structure), an entity's own string id ('a5'), or a number with
 * `kind` ('player' | 'structure' | 'entity'). Returns { id (the typed string id), idk } or null.
 */
export function parseMarkRef(id, kind) {
  if (typeof id === 'string') {
    const m = /^([ps])(\d+)$/.exec(id);
    if (m) return { id, idk: KIND[m[1]] };
    return id.length > 0 && id.length <= 24 ? { id, idk: 'entity' } : null;
  }
  if (typeof id === 'number' && Number.isInteger(id) && Object.hasOwn(KIND, kind)) {
    const k = KIND[kind];
    if (k === 'player') return { id: `p${id}`, idk: k };
    if (k === 'structure') return { id: `s${id}`, idk: k };
  }
  return null;
}

/**
 * What a typed id names in match m, if it is a valid mark for team: { kind: 'player' | 'alien' | 'structure', obj, x, z }
 * or null (gone, dead, friendly, or not markable).
 */
export function markTarget(m, ref, team) {
  if (!ref) return null;
  if (ref.idk === 'player') {
    const q = m.players.get(+ref.id.slice(1));
    return q && q.alive && q.role === 'soldier' && q.team !== team ? { kind: 'player', obj: q, x: q.pos.x, z: q.pos.z } : null;
  }
  if (ref.idk === 'structure') {
    const s = m.structures.get(+ref.id.slice(1));
    return s && s.hp > 0 && s.team !== team ? { kind: 'structure', obj: s, x: s.x, z: s.z } : null;
  }
  const e = m.entities.get(ref.id);
  return e && e.alive && e.targetable !== false && e.kind === 'alien' && e.team !== team ? { kind: 'alien', obj: e, x: e.pos.x, z: e.pos.z } : null;
}

/**
 * Adds mark rec to a team's list (oldest first) and returns { list, dropped: [{ mark, why }] }. A mark is for the team
 * (sq null) or for one squad (sq its index). The marker's earlier mark of either sort ('replaced'), another mark on the
 * same target for the same audience ('replaced') and the audience's oldest past its cap ('cap') go.
 */
export function admitMark(list, rec, cap = null, perMarker = FOCUS.perMarker) {
  const dropped = [];
  let next = [];
  const sq = rec.sq ?? null, same = (x) => (x.sq ?? null) === sq;
  const mine = list.filter((x) => x.by === rec.by);
  const keepMine = new Set(mine.slice(Math.max(0, mine.length - (perMarker - 1))));
  for (const x of list) {
    if ((x.id === rec.id && same(x)) || (x.by === rec.by && !keepMine.has(x))) dropped.push({ mark: x, why: 'replaced' });
    else next.push(x);
  }
  next.push(rec);
  const limit = cap ?? (sq === null ? FOCUS.teamCap : FOCUS.squadCap);
  while (next.filter(same).length > limit) {
    const old = next.find(same);
    next = next.filter((x) => x !== old);
    dropped.push({ mark: old, why: 'cap' });
  }
  return { list: next, dropped };
}

/** May a soldier of squad `squad` (null: the commander) see mark mk? */
export const markVisible = (mk, squad) => (mk.sq ?? null) === null || mk.sq === squad;

/**
 * The bots' preference: adds `weight(mark)` (a number, or null to skip) to the candidate of each mark in cands
 * ([score, id, kind] as bots.js builds them), or, when it is missing, pushes `extra(mark)` ([score, id, kind] or null).
 * Returns the number of candidates changed.
 */
export function preferMarks(cands, marks, weight, extra = () => null) {
  let n = 0;
  for (const mk of marks) {
    const w = weight(mk);
    if (w === null || w === undefined) continue;
    const c = cands.find((x) => x[1] === mk.id);
    if (c) { c[0] += w; n++; continue; }
    const e = extra(mk, w);
    if (e) { cands.push(e); n++; }
  }
  return n;
}

/** Does soldier p (race, prof) carry the auto-focus trick (synergies `tricks.followFocus`)? */
export const followsFocus = (p, F = FOCUS) => !!p && F.follow.pairs.includes(`${p.race}.${p.prof}`);

/** The wire form of a mark (the `mark` event and welcome.sys.focus.marks). */
export const markWire = (mk) => ({ id: mk.id, idk: mk.idk, by: mk.by, name: mk.name, role: mk.role, since: mk.since, until: mk.until, ...((mk.sq ?? null) === null ? {} : { sq: mk.sq }) });
