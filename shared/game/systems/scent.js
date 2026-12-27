// The brood's scent (DESIGN §17.30). A nest's Broodmother killed late enough, or the last creature of a raid, leaves a gland. A soldier who carries it to an
// enemy building and smears it there points the next raid at that building; the raid is bigger and leaves the side that laid the scent alone, unless
// they shoot it. The owners can scrub it off once they notice. Raids themselves: systems/escalation.js. Numbers: scent-data.js.
//
// API (match.scent): glands() -> [{ id, x, z, held (soldier) | null, since }], marks() -> [{ by (team that laid it), sid, since, known }], carrying(p), masked(p),
//   near(p), smearable(p) / scrubbable(p) -> structure | null, take(p), smear(p), scrub(p), add(x, z), aims() -> [{ by, team, s }] (escalation), spend() (escalation),
//   pack(list, by) (escalation: the creatures of one raid), due(team) -> s until a raid that follows team's scent | Infinity, stats.
// Wire: `scent` { k: 'st', g: [[id, x, z, carrier id | null, team | null]], m: [[sid, by]] } on every change; an enemy's carrier and marks nobody has noticed are left
//   out; `scent` { k: 'raid', at, to: [0|1, 0|1] } `warn` s before a raid (whom it will hit) and { k: 'come' } as it comes; welcome.sys.scent { g, m, at, to }.

import { STRUCTURES, MATCH, structureName } from '../data.js';
import { SCENT as S, SCENT_TAKE, SCENT_SMEAR, SCENT_SCRUB, SCENT_TEXT as T, ACTION_LIST } from '../scent-data.js';

const r1 = (v) => Math.round(v * 10) / 10;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default function scent(match) {
  const glands = new Map(), marks = [null, null];   // id -> gland; per team that laid it: { by, sid, since, known }
  let num = 1, dirty = false, tellAt = 0, warnedFor = null, soon = null;
  const stats = { born: { nest: 0, raid: 0 }, taken: [0, 0], lost: [0, 0], smeared: [0, 0], found: [0, 0], scrubbed: [0, 0], raids: [0, 0], beaten: [0, 0], dried: 0 };

  const posOf = (g) => (g.held ? g.held.pos : g);
  const edge = (p, s) => flat(p.pos, s) - STRUCTURES[s.type].radius;
  const carrying = (p) => { for (const g of glands.values()) if (g.held === p) return g; return null; };
  function near(p) {
    let best = null, bd = S.take.range;
    for (const g of glands.values()) { if (g.held) continue; const d = flat(g, p.pos); if (d <= bd) { bd = d; best = g; } }
    return best;
  }
  const closest = (p, range, ok) => [...match.structures.values()].filter((s) => s.hp > 0 && edge(p, s) <= range && ok(s)).sort((a, b) => edge(p, a) - edge(p, b))[0] ?? null;
  const smearable = (p) => closest(p, S.smear.range, (s) => s.team !== p.team && s.progress >= 1);
  const scrubbable = (p) => closest(p, S.scrub.range, (s) => { const k = marks[1 - p.team]; return s.team === p.team && !!k?.known && k.sid === s.id; });
  const pay = (p, n) => { p.credits = Math.min(MATCH.maxCredits, p.credits + n); };
  const nameOf = (s) => structureName(s.type, s.team);

  function add(x, z) {
    while (glands.size >= S.max) {
      const old = [...glands.values()].find((g) => !g.held);
      if (!old) return null;
      glands.delete(old.id);
    }
    const g = { id: `b${num++}`, x: r1(x), z: r1(z), held: null, since: match.time };
    glands.set(g.id, g);
    dirty = true;
    return g;
  }
  function take(p) {
    if (carrying(p)) return T.held;
    const g = near(p);
    if (!g) return T.far;
    g.held = p; stats.taken[p.team]++; dirty = true;
    match.toTeam(p.team, { t: 'note', m: T.taken(p.name) });
    return null;
  }
  function lay(g) { g.x = r1(g.held.pos.x); g.z = r1(g.held.pos.z); g.held = null; g.since = match.time; dirty = true; }
  function smear(p) {
    const g = carrying(p);
    if (!g) return T.none;
    const s = smearable(p);
    if (!s) return T.nowhere;
    glands.delete(g.id);
    marks[p.team] = { by: p.team, sid: s.id, since: match.time, known: false };
    stats.smeared[p.team]++; dirty = true;
    pay(p, S.smear.credits);
    match.toTeam(p.team, { t: 'note', m: T.smeared(p.name, nameOf(s)) });
    return null;
  }
  function scrub(p) {
    const s = scrubbable(p);
    if (!s) return T.clean;
    marks[1 - p.team] = null; stats.scrubbed[p.team]++; dirty = true;
    pay(p, S.scrub.credits);
    match.toTeam(p.team, { t: 'note', m: T.scrubbed(p.name) });
    match.toTeam(1 - p.team, { t: 'note', m: T.lost });
    return null;
  }
  function notice(k) {
    const s = match.structures.get(k.sid);
    k.known = true; dirty = true; stats.found[s.team]++;
    match.toTeam(s.team, { t: 'alert', m: T.found(nameOf(s)), x: s.x, z: s.z });
  }

  // ---------------------------------------------------------------- raids (called by escalation.js)

  const aims = () => marks.filter((k) => k && match.structures.has(k.sid)).map((k) => { const s = match.structures.get(k.sid); return { by: k.by, team: s.team, s }; });
  /** The raid is on its way: the scents that drew it are used up. */
  function spend() {
    for (const k of marks) if (k) { stats.raids[k.by]++; match.toTeam(k.by, { t: 'alert', m: T.ride }); }
    marks[0] = marks[1] = null; dirty = true; soon = null;
    match.broadcast({ t: 'scent', k: 'come' });
  }
  /** The creatures of one raid; by: the team whose scent it follows, or null. */
  function pack(list, by) {
    const raid = { by, left: new Set(list) };
    for (const a of list) a.raid = raid;
  }
  function warn() {
    const E = match.escalation, left = E.raidAt - match.time;
    if (!(left <= S.warn) || warnedFor === E.raidAt) return;
    warnedFor = E.raidAt;
    for (const k of marks) if (k && !k.known) notice(k);
    soon = { at: r1(E.raidAt), to: null };
  }
  /** Whom the raid that was announced will hit: told again when a scent is laid or scrubbed off meanwhile. */
  function aimNow() {
    if (!soon) return;
    const a = aims(), to = [0, 0];
    if (a.length) for (const k of a) to[k.team] = 1; else to[match.escalation.nextTarget()] = 1;
    if (soon.to && soon.to[0] === to[0] && soon.to[1] === to[1]) return;
    soon.to = to;
    const s = Math.max(1, Math.round(soon.at - match.time));
    match.broadcast({ t: 'scent', k: 'raid', at: soon.at, to });
    for (const team of [0, 1]) match.toTeam(team, { t: 'alert', m: (to[0] && to[1] ? T.soonBoth : to[team] ? T.soonYou : T.soonFoe)(s) });
  }

  // ---------------------------------------------------------------- wire

  const watcher = (p) => p.role === 'spectator';
  const rowsFor = (p) => ({
    g: [...glands.values()].filter((g) => !g.held || watcher(p) || g.held.team === p.team).map((g) => { const q = posOf(g); return [g.id, r1(q.x), r1(q.z), g.held?.id ?? null, g.held?.team ?? null]; }),
    m: marks.filter((k) => k && (watcher(p) || k.by === p.team || k.known)).map((k) => [k.sid, k.by]),
  });

  match.scent = {
    glands: () => [...glands.values()], marks: () => marks.filter(Boolean), carrying, masked: (p) => !!carrying(p), near, smearable, scrubbable, take, smear, scrub, add, aims, spend, pack, stats,
    due: (team) => (marks[team] ? match.escalation.raidAt - match.time : Infinity),
  };

  if (match.actions?.register) {
    match.actions.register(ACTION_LIST[0], (p) => take(p));
    match.actions.register(ACTION_LIST[1], (p) => smear(p));
    match.actions.register(ACTION_LIST[2], (p) => scrub(p));
    match.actions.provide((p) => (scrubbable(p) ? [SCENT_SCRUB] : carrying(p) ? (smearable(p) ? [SCENT_SMEAR] : null) : near(p) ? [SCENT_TAKE] : null));
  }

  return {
    id: 'scent',
    tick() {
      if (!match.escalation) return;
      for (const g of [...glands.values()]) {
        if (g.held && (!g.held.alive || !match.players.has(g.held.id))) lay(g); // left the match
        if (!g.held && match.time - g.since > S.life) { glands.delete(g.id); stats.dried++; dirty = true; }
      }
      for (const k of marks) {
        if (!k) continue;
        const s = match.structures.get(k.sid);
        if (!s) { marks[k.by] = null; dirty = true; match.toTeam(k.by, { t: 'note', m: T.lost }); continue; }
        if (!k.known) for (const p of match.players.values()) if (p.team === s.team && p.role === 'soldier' && p.alive && edge(p, s) <= S.notice) { notice(k); break; }
      }
      warn();
      aimNow();
      if (dirty || (match.time >= tellAt && [...glands.values()].some((g) => g.held))) {
        match.broadcast({ t: 'scent', k: 'st' });
        dirty = false; tellAt = match.time + S.tell;
      }
    },
    onKill(v) { const g = carrying(v); if (g) { stats.lost[v.team]++; lay(g); } },
    onAlienKilled(a, killer, team) {
      let from = null;
      if (a.raid) {
        a.raid.left.delete(a);
        for (const o of a.raid.left) if (!o.alive) a.raid.left.delete(o);
        if (!a.raid.left.size && team !== null) { from = 'raid'; stats.beaten[team]++; }
      } else if (a.type === 'broodmother' && a.nest && team !== null && match.threat >= S.fromThreat) from = 'nest';
      if (!from || match.over || !add(a.pos.x, a.pos.z)) return;
      stats.born[from]++;
      match.broadcast({ t: 'note', m: T.born });
    },
    // A side's turrets leave a raid alone that its own scent brought, or they would end the truce.
    turretTargets: (cands, s) => (cands.some((c) => c.q.spare === s.team) ? cands.filter((c) => c.q.spare !== s.team) : cands),
    filterMessage: (msg, p) => (msg.t === 'scent' && msg.k === 'st' ? { ...msg, ...rowsFor(p) } : msg),
    observe: true, // spectators see it (index.js)
    welcome: (p) => ({ ...rowsFor(p), at: soon?.at ?? null, to: soon?.to ?? null }),
  };
}
